import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  DOCUMENT_CATEGORIES, DOCUMENT_MAX_BYTES, DOCUMENT_MIME_TYPES, DOCUMENT_SIGNED_URL_TTL_SECONDS, DOCUMENT_STATUSES,
} from './hr-document-shared';
import type { DocumentCategory, DocumentStatus } from './hr-document-shared';
import {
  audit, clientIp, fail, failure, gate, invalid, pageOf, queryFilters,
  type OpsAuthDeps, type OpsDb,
} from './ops/core';
import { canAccessRecord, hasPermission, scopeWhere, type ActorContext } from './authz-core';

export {
  DOCUMENT_BUCKET, DOCUMENT_CATEGORIES, DOCUMENT_MAX_BYTES, DOCUMENT_MIME_TYPES,
  DOCUMENT_SIGNED_URL_TTL_SECONDS, DOCUMENT_STATUSES,
} from './hr-document-shared';
export type { DocumentCategory, DocumentStatus } from './hr-document-shared';
export interface DocumentUploadInput {
  name: unknown;
  category: unknown;
  mimeType: unknown;
  size: unknown;
  bytes: Uint8Array;
}
export interface ValidDocumentUpload {
  name: string;
  category: DocumentCategory;
  mimeType: (typeof DOCUMENT_MIME_TYPES)[number];
  size: number;
  bytes: Uint8Array;
}
export type DocumentValidation = { ok: true; value: ValidDocumentUpload } | { ok: false; fields: Record<string, string> };

export interface DocumentStorage {
  upload(objectKey: string, bytes: Uint8Array, mimeType: string): Promise<void>;
  remove(objectKey: string): Promise<void>;
  createSignedUrl(objectKey: string, expiresIn: number, download: false | string): Promise<string>;
}

export interface DocumentDeps extends OpsAuthDeps {
  db: OpsDb;
  storage?: DocumentStorage;
}

export function canManageHrDocuments(ctx: ActorContext): boolean {
  return ctx.eligible && ctx.holdings.get('documents.manage')?.has('ORG') === true;
}

export function canReadEmployeeDocuments(ctx: ActorContext, employeeId: string, departmentId: string | null = null): boolean {
  if (!ctx.eligible) return false;
  if (ctx.holdings.get('documents.view')?.has('ORG') || ctx.holdings.get('documents.manage')?.has('ORG')) return true;
  return canAccessRecord(ctx, 'documents.view', { employeeIds: [employeeId], departmentIds: departmentId ? [departmentId] : [] }) === 'allow';
}

export function canUploadEmployeeDocument(ctx: ActorContext, employeeId: string): boolean {
  if (!ctx.eligible) return false;
  if (canManageHrDocuments(ctx)) return true;
  return hasPermission(ctx, 'documents.upload_own')
    && canAccessRecord(ctx, 'documents.upload_own', { employeeIds: [employeeId] }) === 'allow';
}

const isCategory = (v: unknown): v is DocumentCategory => typeof v === 'string' && DOCUMENT_CATEGORIES.includes(v as DocumentCategory);
const isMime = (v: unknown): v is (typeof DOCUMENT_MIME_TYPES)[number] => typeof v === 'string' && DOCUMENT_MIME_TYPES.includes(v as (typeof DOCUMENT_MIME_TYPES)[number]);

function hasExpectedSignature(mimeType: string, bytes: Uint8Array): boolean {
  if (mimeType === 'application/pdf') return bytes.length >= 5 && new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
  if (mimeType === 'image/png') return bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((n, i) => bytes[i] === n);
  if (mimeType === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mimeType === 'text/plain') {
    if (bytes.some((b) => b === 0)) return false;
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return true;
    } catch { return false; }
  }
  return false;
}

export function validateDocumentUpload(input: DocumentUploadInput): DocumentValidation {
  const fields: Record<string, string> = {};
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length < 1 || name.length > 200) fields.name = 'Document name must contain 1 to 200 characters.';
  else if (/[\u0000-\u001f\u007f]/.test(name)) fields.name = 'Document name cannot contain control characters.';
  if (!isCategory(input.category)) fields.category = 'Choose a supported document category.';
  if (!isMime(input.mimeType)) fields.file = 'Only PDF, JPEG, PNG, and plain text documents are supported.';
  if (!Number.isInteger(input.size) || Number(input.size) < 1 || Number(input.size) > DOCUMENT_MAX_BYTES) fields.file = 'File size must be between 1 byte and 10 MB.';
  if (!(input.bytes instanceof Uint8Array) || input.bytes.length !== Number(input.size)) fields.file = 'The uploaded file could not be read.';
  if (isMime(input.mimeType) && input.bytes instanceof Uint8Array && !hasExpectedSignature(input.mimeType, input.bytes)) {
    fields.file = 'The file contents do not match the declared file type.';
  }
  if (Object.keys(fields).length) return { ok: false, fields };
  return { ok: true, value: { name, category: input.category as DocumentCategory, mimeType: input.mimeType as ValidDocumentUpload['mimeType'], size: Number(input.size), bytes: input.bytes } };
}

function documentScope(ctx: ActorContext): Prisma.EmployeeDocumentWhereInput {
  const clauses: Prisma.EmployeeDocumentWhereInput[] = [];
  for (const permission of ['documents.view', 'documents.manage']) {
    if (!hasPermission(ctx, permission)) continue;
    const result = scopeWhere(ctx, permission, { employee: ['employeeId'], department: ['employee.departmentId'] });
    if (result.ok) clauses.push(result.where as Prisma.EmployeeDocumentWhereInput);
  }
  return clauses.length === 0 ? { id: '00000000-0000-4000-8000-000000000000' } : clauses.length === 1 ? clauses[0] : { OR: clauses };
}

const documentSelect = {
  id: true, employeeId: true, name: true, category: true, mimeType: true, fileSize: true, uploadedAt: true,
  verificationStatus: true, reviewedAt: true, reviewReason: true,
  employee: { select: { id: true, employeeId: true, name: true, departmentId: true, department: { select: { id: true, name: true } } } },
  uploadedBy: { select: { id: true, name: true } },
  reviewedBy: { select: { id: true, name: true } },
} satisfies Prisma.EmployeeDocumentSelect;

function publicDocument(row: Prisma.EmployeeDocumentGetPayload<{ select: typeof documentSelect }>) {
  return {
    id: row.id,
    employee: row.employee,
    name: row.name,
    category: row.category,
    mimeType: row.mimeType,
    fileSize: Number(row.fileSize),
    uploadedAt: row.uploadedAt.toISOString(),
    uploadedBy: row.uploadedBy,
    verificationStatus: row.verificationStatus,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    reviewReason: row.reviewReason,
    reviewedBy: row.reviewedBy,
  };
}

const jsonNoStore = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function handleListEmployeeDocuments(request: Request, deps: DocumentDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, ['documents.view', 'documents.manage'], false);
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const filters = queryFilters(url, { departmentId: 'uuid', category: DOCUMENT_CATEGORIES, status: DOCUMENT_STATUSES });
  if (!filters.ok) return filters.response;
  const search = (url.searchParams.get('search') ?? '').trim();
  if (search.length > 100) return invalid({ search: 'Search must be at most 100 characters.' });
  const { take, skip, page, pageSize } = pageOf(url);
  const extraFilters: Prisma.EmployeeDocumentWhereInput[] = [];
  if (filters.values.departmentId) extraFilters.push({ employee: { departmentId: filters.values.departmentId } });
  if (filters.values.category) extraFilters.push({ category: filters.values.category });
  if (filters.values.status) extraFilters.push({ verificationStatus: filters.values.status });
  if (search) extraFilters.push({ OR: [
        { name: { contains: search, mode: 'insensitive' } },
        { employee: { name: { contains: search, mode: 'insensitive' } } },
        { employee: { employeeId: { contains: search, mode: 'insensitive' } } },
      ] });
  const where: Prisma.EmployeeDocumentWhereInput = { AND: [documentScope(auth.ctx), ...extraFilters] };
  try {
    const db = deps.db as PrismaClient;
    const [rows, total, groups] = await Promise.all([
      db.employeeDocument.findMany({ where, select: documentSelect, orderBy: [{ uploadedAt: 'desc' }, { id: 'asc' }], skip, take }),
      db.employeeDocument.count({ where }),
      db.employeeDocument.groupBy({ by: ['verificationStatus'], where: documentScope(auth.ctx), _count: { _all: true } }),
    ]);
    const summary = { total: groups.reduce((sum, row) => sum + row._count._all, 0), pending: 0, verified: 0, rejected: 0 };
    for (const group of groups) {
      if (group.verificationStatus === 'PENDING') summary.pending = group._count._all;
      if (group.verificationStatus === 'VERIFIED') summary.verified = group._count._all;
      if (group.verificationStatus === 'REJECTED') summary.rejected = group._count._all;
    }
    return jsonNoStore({ items: rows.map(publicDocument), total, page, pageSize, summary });
  } catch (error) { return failure(error); }
}

async function readMultipart(request: Request): Promise<Uint8Array | null> {
  const maximumEnvelope = DOCUMENT_MAX_BYTES + 128 * 1024;
  const statedLength = Number(request.headers.get('content-length') ?? 0);
  if (statedLength > maximumEnvelope) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maximumEnvelope) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length; }
  return body;
}

export async function handleUploadEmployeeDocument(request: Request, deps: DocumentDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, ['documents.manage', 'documents.upload_own'], true);
  if (!auth.ok) return auth.response;
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data;')) return fail(415, 'Use a multipart form to upload a document.');
  let bytes: Uint8Array | null;
  try { bytes = await readMultipart(request); } catch { return fail(400, 'The upload could not be read.'); }
  if (!bytes) return fail(413, 'The upload exceeds the 10 MB limit.');
  let form: FormData;
  try { form = await new Request(request.url, { method: 'POST', headers: { 'content-type': contentType }, body: Buffer.from(bytes) }).formData(); }
  catch { return fail(400, 'The multipart form is invalid.'); }
  const allowed = new Set(['employeeId', 'name', 'category', 'file']);
  const keys = Array.from(form.keys());
  if (keys.some((key) => !allowed.has(key)) || Array.from(allowed).some((key) => form.getAll(key).length > 1)) {
    return fail(400, 'The upload contains unsupported or duplicate fields.');
  }
  const employeeId = form.get('employeeId');
  const file = form.get('file');
  if (typeof employeeId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(employeeId)) return invalid({ employeeId: 'Choose a valid employee.' });
  if (!file || typeof file === 'string' || typeof (file as Blob).arrayBuffer !== 'function') return invalid({ file: 'Choose a document file.' });
  const fileBytes = new Uint8Array(await (file as Blob).arrayBuffer());
  const validation = validateDocumentUpload({ name: form.get('name'), category: form.get('category'), mimeType: (file as File).type, size: (file as File).size, bytes: fileBytes });
  if (!validation.ok) return invalid(validation.fields);
  if (!deps.storage) return fail(503, 'Private document storage is not configured.');
  if (!canUploadEmployeeDocument(auth.ctx, employeeId)) return fail(403, 'You may upload documents only for yourself unless you have documents.manage:ORG.');

  try {
    const target = await (deps.db as PrismaClient).employee.findUnique({ where: { id: employeeId }, select: { id: true, status: true } });
    if (!target || target.status !== 'ACTIVE') return fail(404, 'Active employee not found.');
  } catch (error) { return failure(error); }

  const id = randomUUID();
  const objectKey = `${employeeId}/${id}`;
  let storageAttempted = false;
  try {
    storageAttempted = true;
    await deps.storage.upload(objectKey, validation.value.bytes, validation.value.mimeType);
    const created = await (deps.db as PrismaClient).$transaction(async (tx) => {
      const row = await tx.employeeDocument.create({ data: {
        id, employeeId, name: validation.value.name, category: validation.value.category,
        storageObjectKey: objectKey, mimeType: validation.value.mimeType, fileSize: BigInt(validation.value.size),
        uploadedById: auth.ctx.actorId,
      }, select: documentSelect });
      await audit(tx, auth.ctx.actorId, 'DOCUMENT_UPLOAD', 'EmployeeDocument', id, {
        employeeId, name: row.name, category: row.category, mimeType: row.mimeType, fileSize: validation.value.size,
      }, clientIp(request));
      return row;
    });
    return jsonNoStore({ item: publicDocument(created) }, 201);
  } catch (error) {
    if (storageAttempted) {
      let committed: Prisma.EmployeeDocumentGetPayload<{ select: typeof documentSelect }> | null;
      try {
        committed = await (deps.db as PrismaClient).employeeDocument.findUnique({ where: { id }, select: documentSelect });
      } catch {
        console.error('[AWFIS HUB] document commit outcome unknown; private object retained for safety');
        return fail(503, 'The upload outcome could not be confirmed. Refresh the directory before retrying.');
      }
      if (committed) return jsonNoStore({ item: publicDocument(committed) }, 201);
      try { await deps.storage.remove(objectKey); }
      catch { console.error('[AWFIS HUB] document storage compensation failed'); }
    }
    return failure(error);
  }
}

async function findReadableDocument(ctx: ActorContext, id: string, db: PrismaClient) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return null;
  const scope = documentScope(ctx);
  return db.employeeDocument.findFirst({ where: { AND: [scope, { id }] }, select: { id: true, employeeId: true, name: true, storageObjectKey: true, employee: { select: { departmentId: true } } } });
}

export async function handleCreateDocumentAccessUrl(request: Request, id: string, deps: DocumentDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, ['documents.view', 'documents.manage'], false);
  if (!auth.ok) return auth.response;
  try {
    const row = await findReadableDocument(auth.ctx, id, deps.db as PrismaClient);
    if (!row || !canReadEmployeeDocuments(auth.ctx, row.employeeId, row.employee.departmentId)) return fail(404, 'Document not found.');
    if (!deps.storage) return fail(503, 'Private document storage is not configured.');
    const safeName = row.name.replace(/[^A-Za-z0-9 ._-]/g, '_').slice(0, 120) || 'employee-document';
    const download = new URL(request.url).searchParams.get('download') === '1' ? safeName : false;
    const url = await deps.storage.createSignedUrl(row.storageObjectKey, DOCUMENT_SIGNED_URL_TTL_SECONDS, download);
    return jsonNoStore({ url, expiresIn: DOCUMENT_SIGNED_URL_TTL_SECONDS });
  } catch (error) { return failure(error); }
}

export async function handleReviewEmployeeDocument(request: Request, id: string, deps: DocumentDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, 'documents.manage', true);
  if (!auth.ok) return auth.response;
  if (!canManageHrDocuments(auth.ctx)) return fail(403, 'Document verification requires documents.manage:ORG.');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return fail(404, 'Document not found.');
  let body: { status?: unknown; reason?: unknown };
  try {
    if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return fail(415, 'Content-Type must be application/json.');
    body = await request.json() as { status?: unknown; reason?: unknown };
  } catch { return fail(400, 'The review request is invalid.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => !['status', 'reason'].includes(key))) return fail(400, 'The review request contains unsupported fields.');
  if (body.status !== 'VERIFIED' && body.status !== 'REJECTED') return invalid({ status: 'Choose approve or reject.' });
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 3 || reason.length > 1000) return invalid({ reason: 'Decision reason must contain 3 to 1000 characters.' });
  try {
    const updated = await (deps.db as PrismaClient).$transaction(async (tx) => {
      const existing = await tx.employeeDocument.findUnique({ where: { id }, select: { id: true, employeeId: true, uploadedById: true, verificationStatus: true } });
      if (!existing) return null;
      if (existing.employeeId === auth.ctx.actorId || existing.uploadedById === auth.ctx.actorId) {
        return { forbiddenSelfReview: true as const };
      }
      if (existing.verificationStatus !== 'PENDING') return { duplicateDecision: true as const };
      const result = await tx.employeeDocument.updateMany({
        where: { id, verificationStatus: 'PENDING' },
        data: { verificationStatus: body.status as DocumentStatus, reviewedById: auth.ctx.actorId, reviewedAt: new Date(), reviewReason: reason },
      });
      if (result.count !== 1) return { duplicateDecision: true as const };
      await audit(tx, auth.ctx.actorId, body.status === 'VERIFIED' ? 'DOCUMENT_VERIFY' : 'DOCUMENT_REJECT', 'EmployeeDocument', id, { status: body.status, reason }, clientIp(request));
      return tx.employeeDocument.findUnique({ where: { id }, select: documentSelect });
    });
    if (updated === null) return fail(404, 'Document not found.');
    if ('forbiddenSelfReview' in updated) return fail(403, 'You cannot review your own employee record or uploaded document.');
    if ('duplicateDecision' in updated) return fail(409, 'This document has already been reviewed.');
    return jsonNoStore({ item: publicDocument(updated!) });
  } catch (error) { return failure(error); }
}
