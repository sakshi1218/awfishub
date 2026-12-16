// Run: node --import tsx --test src/lib/counselor-inquiries-api.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { loadActorContext, type RawActorData } from './authz-core';
import { handleAssignInquiry, handleCreateInquiry, handleGetInquiry, handleListInquiries, handleTransitionInquiry } from './counselor-inquiries';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

function context(role: string, permissions: Array<[string, string]>) {
  const raw: RawActorData = {
    actor: { id: ACTOR, status: 'ACTIVE', isDemo: false, identityVerified: true },
    roles: [{ code: role, isProtected: role === 'FOUNDER' }], bundles: [], departmentGrants: [],
    holdings: permissions.map(([permission, scope]) => ({ source: 'role', sourceCode: role, permission, scope, isSensitive: false })),
    relations: { directReportIds: [], reportingTreeIds: [] },
  };
  const result = loadActorContext(ACTOR, raw);
  assert.ok(result.ok);
  return result.ctx;
}

function request(path: string) { return new Request(`http://localhost${path}`); }
const deps = (ctx: ReturnType<typeof context>, db: unknown) => ({ authorize: async () => ({ ok: true as const, ctx }), db: db as PrismaClient });

test('Counselor inquiry list applies assigned-owner scope before querying', async () => {
  let args: unknown;
  const db = { studentInquiry: { findMany: async (value: unknown) => { args = value; return []; }, count: async () => 0 } };
  const result = await handleListInquiries(request('/api/counselor/inquiries'), deps(context('COUNSELOR', [['counselor.inquiries.view', 'OWN']]), db));
  assert.equal(result.status, 200);
  const where = (args as { where: { AND: Array<{ assignedCounselorId?: string; archivedAt?: null }> } }).where;
  assert.equal(where.AND[0]?.assignedCounselorId, ACTOR);
  assert.equal(where.AND[1]?.archivedAt, null);
});

test('Counselor inquiry detail hides a record assigned to another Counselor', async () => {
  const db = { studentInquiry: { findUnique: async () => ({ id: OTHER, assignedCounselorId: OTHER, archivedAt: null }) } };
  const result = await handleGetInquiry(request(`/api/counselor/inquiries/${OTHER}`), OTHER, deps(context('COUNSELOR', [['counselor.inquiries.view', 'OWN']]), db));
  assert.equal(result.status, 404);
});

test('Counselor cannot call Founder inquiry assignment even when authenticated', async () => {
  let databaseTouched = false;
  const db = new Proxy({}, { get: () => { databaseTouched = true; throw new Error('database must not be touched'); } });
  const mutation = new Request(`http://localhost/api/counselor/inquiries/${OTHER}/assignment`, {
    method: 'POST', headers: { Origin: 'http://localhost', 'Content-Type': 'application/json' },
    body: JSON.stringify({ counselorId: ACTOR, reason: 'Assignment attempt' }),
  });
  const result = await handleAssignInquiry(mutation, OTHER, deps(context('COUNSELOR', [['counselor.inquiries.view', 'OWN']]), db));
  assert.equal(result.status, 403);
  assert.equal(databaseTouched, false);
});

test('Founder assignment is performed only after an eligible Counselor check and recorded reason input', async () => {
  const assigned = { id: OTHER, assignedCounselorId: ACTOR, status: 'NEW_INQUIRY', archivedAt: null };
  let rawCalls = 0; let assignment: unknown;
  const db = {
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run({
      $queryRaw: async () => { rawCalls += 1; return rawCalls === 1 ? [{ id: OTHER }] : rawCalls === 2 ? [{ eligible: true }] : []; },
      studentInquiry: {
        findUnique: async () => ({ id: OTHER, assignedCounselorId: null, status: 'NEW_INQUIRY', archivedAt: null }),
        update: async (args: unknown) => { assignment = args; return assigned; },
      },
    }),
  };
  const mutation = new Request(`http://localhost/api/counselor/inquiries/${OTHER}/assignment`, {
    method: 'POST', headers: { Origin: 'http://localhost', 'Content-Type': 'application/json' },
    body: JSON.stringify({ counselorId: ACTOR, reason: 'Founder assignment' }),
  });
  const result = await handleAssignInquiry(mutation, OTHER, deps(context('FOUNDER', [['counselor.inquiries.assign', 'ORG']]), db));
  assert.equal(result.status, 200);
  assert.equal((assignment as { data: { assignedCounselorId: string } }).data.assignedCounselorId, ACTOR);
});

test('anonymous inquiry requests fail before touching persistence', async () => {
  let databaseTouched = false;
  const db = new Proxy({}, { get: () => { databaseTouched = true; throw new Error('database must not be touched'); } });
  const result = await handleListInquiries(request('/api/counselor/inquiries'), {
    authorize: async () => ({ ok: false as const, status: 401 as const, error: 'Sign in required.' }),
    db: db as PrismaClient,
  });
  assert.equal(result.status, 401);
  assert.equal(databaseTouched, false);
});

test('possible duplicate inquiry requires explicit confirmation and does not merge or insert', async () => {
  let inserted = false;
  const db = {
    studentInquiry: { findFirst: async () => ({ id: OTHER }) },
    $transaction: async () => { inserted = true; throw new Error('insert should not run'); },
  };
  const mutation = new Request('http://localhost/api/counselor/inquiries', {
    method: 'POST', headers: { Origin: 'http://localhost', 'Content-Type': 'application/json' },
    body: JSON.stringify({ prospectiveStudentName: 'Ada Example', mobileNumber: '+91 98765 43210', email: 'ada@example.com', educationalQualification: 'Graduate', interestedCourse: 'Course A', inquirySource: 'Website' }),
  });
  const result = await handleCreateInquiry(mutation, deps(context('COUNSELOR', [['counselor.inquiries.create', 'OWN']]), db));
  assert.equal(result.status, 409);
  assert.equal((await result.json() as { potentialDuplicate: boolean }).potentialDuplicate, true);
  assert.equal(inserted, false);
});

test('Counselor API rejects ADMITTED before issuing a status update', async () => {
  let updates = 0; let lockRead = false;
  const db = {
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run({
      $queryRaw: async () => { if (!lockRead) { lockRead = true; return [{ id: OTHER }]; } return []; },
      studentInquiry: {
        findUnique: async () => ({ id: OTHER, reference: 'INQ-20261214-ABCDEF012345', assignedCounselorId: ACTOR, status: 'NEW_INQUIRY', archivedAt: null }),
        update: async () => { updates += 1; return {}; },
      },
    }),
  };
  const mutation = new Request(`http://localhost/api/counselor/inquiries/${OTHER}/transition`, {
    method: 'POST', headers: { Origin: 'http://localhost', 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'ADMITTED' }),
  });
  const result = await handleTransitionInquiry(mutation, OTHER, deps(context('COUNSELOR', [['counselor.inquiries.transition', 'OWN']]), db));
  assert.equal(result.status, 422);
  assert.equal(updates, 0);
});
