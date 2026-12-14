import test from 'node:test';
import assert from 'node:assert/strict';
import { canManageHrDocuments, canReadEmployeeDocuments, canUploadEmployeeDocument, handleCreateDocumentAccessUrl, handleListEmployeeDocuments, handleReviewEmployeeDocument, handleUploadEmployeeDocument, validateDocumentUpload } from './hr-documents';

const actor = (holdings: Record<string, string[]>, actorId = '00000000-0000-4000-8000-000000000001', isFounder = false) => ({
  actorId, eligible: true,
  holdings: new Map(Object.entries(holdings).map(([permission, scopes]) => [permission, new Set(scopes)])),
  departmentGrants: new Map(), roles: new Set(), bundles: new Set(), isFounder, hasElevatedDirector: false,
  directReportIds: new Set(), reportingTreeIds: new Set(),
}) as never;

test('organization document reads and management require their exact effective ORG permissions', () => {
  assert.equal(canManageHrDocuments(actor({ 'documents.manage': ['ORG'] })), true);
  assert.equal(canManageHrDocuments(actor({ 'documents.manage': ['ORG'] }, '00000000-0000-4000-8000-000000000002', true)), true);
  assert.equal(canManageHrDocuments(actor({ 'documents.manage': ['OWN'] })), false);
  assert.equal(canManageHrDocuments(actor({ 'documents.view': ['ORG'] })), false);
  assert.equal(canReadEmployeeDocuments(actor({ 'documents.view': ['ORG'] }), 'employee-2'), true);
  assert.equal(canReadEmployeeDocuments(actor({ 'documents.view_own': ['OWN'] }), '00000000-0000-4000-8000-000000000001'), false, 'self-service viewing is not in the deployed document permission catalogue');
  assert.equal(canReadEmployeeDocuments(actor({ 'documents.view_own': ['OWN'] }), 'employee-2'), false);
  assert.equal(canUploadEmployeeDocument(actor({ 'documents.upload_own': ['OWN'] }), '00000000-0000-4000-8000-000000000001'), true);
  assert.equal(canUploadEmployeeDocument(actor({ 'documents.upload_own': ['OWN'] }), 'employee-2'), false);
  assert.equal(canUploadEmployeeDocument(actor({ 'documents.manage': ['ORG'] }), 'employee-2'), true);
});

test('unauthorized organization document list is denied before database access', async () => {
  let queried = false;
  const response = await handleListEmployeeDocuments(new Request('https://awfishub.test/api/documents'), {
    authorize: async () => ({ ok: true, ctx: actor({}) }),
    db: { employeeDocument: { findMany: async () => { queried = true; return []; } } } as never,
  });
  assert.equal(response.status, 403);
  assert.equal(queried, false);
});

test('employee self-service document viewing remains denied until its permission is deployed', async () => {
  let signed = false;
  let queried = false;
  const response = await handleCreateDocumentAccessUrl(new Request('https://awfishub.test/api/documents/00000000-0000-4000-8000-000000000003/access'), '00000000-0000-4000-8000-000000000003', {
    authorize: async () => ({ ok: true, ctx: actor({ 'documents.view_own': ['OWN'] }) }),
    db: { employeeDocument: { findFirst: async () => { queried = true; return null; } } } as never,
    storage: { upload: async () => undefined, remove: async () => undefined, createSignedUrl: async () => { signed = true; return 'https://storage.invalid/signed'; } },
  });
  assert.equal(response.status, 403);
  assert.equal(queried, false);
  assert.equal(signed, false);
});

test('document review requires ORG management, mandatory reason and blocks self review', async () => {
  let writes = 0;
  const response = await handleReviewEmployeeDocument(new Request('https://awfishub.test/api/documents/00000000-0000-4000-8000-000000000003/verification', {
    method: 'PATCH', headers: { origin: 'https://awfishub.test', host: 'awfishub.test', 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'VERIFIED', reason: 'Verified against the original.' }),
  }), '00000000-0000-4000-8000-000000000003', {
    authorize: async () => ({ ok: true, ctx: actor({ 'documents.manage': ['ORG'] }) }),
    db: { $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback({ employeeDocument: { findUnique: async () => ({ id: '00000000-0000-4000-8000-000000000003', employeeId: '00000000-0000-4000-8000-000000000001', uploadedById: '00000000-0000-4000-8000-000000000002', verificationStatus: 'PENDING' }), updateMany: async () => { writes++; return { count: 1 }; } } }) } as never,
  });
  assert.equal(response.status, 403);
  assert.equal(writes, 0);
});

test('database audit failure rolls back document metadata and compensates the private upload', async () => {
  let uploadedKey = '';
  let removedKey = '';
  const employeeId = '00000000-0000-4000-8000-000000000001';
  const form = new FormData();
  form.set('employeeId', employeeId); form.set('name', 'Synthetic fixture'); form.set('category', 'OTHER');
  form.set('file', new File([Buffer.from('synthetic employee test document')], 'fixture.txt', { type: 'text/plain' }));
  const request = new Request('https://awfishub.test/api/documents', {
    method: 'POST', headers: { origin: 'https://awfishub.test' }, body: form,
  });
  const response = await handleUploadEmployeeDocument(request, {
    authorize: async () => ({ ok: true, ctx: actor({ 'documents.manage': ['ORG'] }) }),
    db: {
      employee: { findUnique: async () => ({ id: employeeId, status: 'ACTIVE' }) },
      employeeDocument: { findUnique: async () => null },
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback({
        employeeDocument: { create: async () => { throw new Error('insert failed'); } },
        auditLog: { create: async () => ({}) },
      }),
    } as never,
    storage: {
      upload: async (key) => { uploadedKey = key; },
      remove: async (key) => { removedKey = key; },
      createSignedUrl: async () => 'https://storage.invalid/signed',
    },
  });
  assert.equal(response.status, 503);
  assert.match(uploadedKey, new RegExp(`^${employeeId}/[0-9a-f-]{36}$`));
  assert.equal(removedKey, uploadedKey);
  assert.doesNotMatch(await response.text(), /storage\.invalid|signed|employeeId/);
});

test('upload metadata rejects unsupported types, mismatched file signatures, oversize files and invalid names', () => {
  const bytes = Buffer.from('synthetic test document');
  const valid = { name: 'Synthetic test file', category: 'OTHER', mimeType: 'text/plain', size: bytes.byteLength, bytes };
  assert.equal(validateDocumentUpload(valid).ok, true);
  assert.equal(validateDocumentUpload({ ...valid, mimeType: 'application/pdf' }).ok, false);
  assert.equal(validateDocumentUpload({ ...valid, mimeType: 'text/html' }).ok, false);
  assert.equal(validateDocumentUpload({ ...valid, size: 10 * 1024 * 1024 + 1 }).ok, false);
  assert.equal(validateDocumentUpload({ ...valid, name: ' ' }).ok, false);
  assert.equal(validateDocumentUpload({ ...valid, bytes: Buffer.from([0, 1, 2, 0]) }).ok, false);
});
