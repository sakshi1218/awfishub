import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { NextResponse } from 'next/server';
import { hasPermission, holdsAtOrg, type ActorContext } from './authz-core';
import {
  fail, failure, gate, invalid, isUuid, json, oneOf, pageOf, readBody, text, type Errors, type OpsAuthDeps,
} from './ops/core';
import { COUNSELOR_INQUIRY_STATUSES, inquiryAccessDecision, normalizeInquiryEmail, normalizeInquiryMobile, validateInquiryTransition } from './counselor-inquiry-domain';

const VIEW = 'counselor.inquiries.view';
const CREATE = 'counselor.inquiries.create';
const EDIT = 'counselor.inquiries.edit';
const ASSIGN = 'counselor.inquiries.assign';
const TRANSITION = 'counselor.inquiries.transition';
const ARCHIVE = 'counselor.inquiries.archive';
const MAX_PAGE_SIZE = 100;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE = /^[0-9+()\-\s]{6,30}$/;

export type CounselorInquiryDeps = OpsAuthDeps & { db: PrismaClient };
export type InquiryHandlers = Promise<NextResponse>;

const INQUIRY_SELECT = {
  id: true, reference: true, prospectiveStudentName: true, mobileNumber: true, email: true,
  educationalQualification: true, interestedCourse: true, inquirySource: true, assignedCounselorId: true,
  assignedCounselor: { select: { id: true, employeeId: true, name: true } },
  status: true, notes: true, archivedAt: true, archiveReason: true, createdAt: true, updatedAt: true,
} satisfies Prisma.StudentInquirySelect;

function scopeWhere(ctx: ActorContext, permission: string): Prisma.StudentInquiryWhereInput | null {
  if (!hasPermission(ctx, permission)) return null;
  const scopes = ctx.holdings.get(permission);
  if (scopes?.has('ORG')) return {};
  if (scopes?.has('OWN')) return { assignedCounselorId: ctx.actorId };
  return null;
}

function searchWhere(q: string): Prisma.StudentInquiryWhereInput | undefined {
  if (!q) return undefined;
  return { OR: [
    { reference: { contains: q, mode: 'insensitive' } },
    { prospectiveStudentName: { contains: q, mode: 'insensitive' } },
    { mobileNumber: { contains: q, mode: 'insensitive' } },
    { email: { contains: q, mode: 'insensitive' } },
    { interestedCourse: { contains: q, mode: 'insensitive' } },
  ] };
}

function queryWhere(ctx: ActorContext, permission: string, q: string, status?: string): Prisma.StudentInquiryWhereInput | null {
  const scope = scopeWhere(ctx, permission);
  if (!scope) return null;
  return {
    AND: [
      scope,
      { archivedAt: null },
      ...(status ? [{ status }] : []),
      ...(searchWhere(q) ? [searchWhere(q)!] : []),
    ],
  };
}

function inputFields(errors: Errors, body: Record<string, unknown>, creating: boolean) {
  const result = {
    prospectiveStudentName: text(errors, body, 'prospectiveStudentName', { max: 200, required: creating, min: 1 }),
    mobileNumber: text(errors, body, 'mobileNumber', { max: 30, required: creating, min: 6 }),
    email: text(errors, body, 'email', { max: 254, required: creating, min: 3 }),
    educationalQualification: text(errors, body, 'educationalQualification', { max: 200, required: creating, min: 1 }),
    interestedCourse: text(errors, body, 'interestedCourse', { max: 200, required: creating, min: 1 }),
    inquirySource: text(errors, body, 'inquirySource', { max: 60, required: creating, min: 1 }),
    notes: text(errors, body, 'notes', { max: 5000 }),
  };
  if (result.mobileNumber && (!MOBILE.test(result.mobileNumber) || normalizeInquiryMobile(result.mobileNumber).length < 8 || normalizeInquiryMobile(result.mobileNumber).length > 15)) {
    errors.mobileNumber = 'mobileNumber must contain 8 to 15 digits.';
  }
  if (result.email && !EMAIL.test(result.email)) errors.email = 'email must be a valid email address.';
  return result;
}

async function setActorContext(tx: Prisma.TransactionClient, actorId: string, reason: string | null = null) {
  await tx.$queryRaw`SELECT set_config('awfishub.counselor_actor_id', ${actorId}, true), set_config('awfishub.counselor_reason', ${reason ?? ''}, true)`;
}

async function lockInquiry(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id"::text AS id FROM public."StudentInquiry" WHERE "id"=${id}::uuid FOR UPDATE`;
  if (!rows.length) return null;
  return tx.studentInquiry.findUnique({ where: { id }, select: { id: true, reference: true, assignedCounselorId: true, status: true, archivedAt: true } });
}

function canManageRecord(ctx: ActorContext, permission: string, assigneeId: string | null): boolean {
  return inquiryAccessDecision(ctx, permission, assigneeId) === 'allow';
}

function responseError(error: unknown) {
  return failure(error);
}

/** GET /api/counselor/inquiries?q&status&page&pageSize */
export async function handleListInquiries(request: Request, deps: CounselorInquiryDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, VIEW, false);
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const status = url.searchParams.get('status') ?? '';
  if (status && !COUNSELOR_INQUIRY_STATUSES.some((value) => value === status)) return invalid({ status: 'Invalid inquiry status.' });
  const q = (url.searchParams.get('q') ?? '').trim();
  if (q.length > 100) return invalid({ q: 'q must be at most 100 characters.' });
  const where = queryWhere(auth.ctx, VIEW, q, status || undefined);
  if (!where) return fail(403, 'You do not have permission to perform this action.');
  const { page, pageSize: requestedPageSize } = pageOf(url);
  const pageSize = Math.min(requestedPageSize, MAX_PAGE_SIZE);
  const skip = (page - 1) * pageSize;
  try {
    const [items, total] = await Promise.all([
      deps.db.studentInquiry.findMany({ where, select: INQUIRY_SELECT, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: pageSize, skip }),
      deps.db.studentInquiry.count({ where }),
    ]);
    return json({ items, total, page, pageSize });
  } catch (error) { return responseError(error); }
}

/** POST /api/counselor/inquiries. Duplicate matches are advisory and never merged. */
export async function handleCreateInquiry(request: Request, deps: CounselorInquiryDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, CREATE, true);
  if (!auth.ok) return auth.response;
  const parsed = await readBody(request, ['prospectiveStudentName','mobileNumber','email','educationalQualification','interestedCourse','inquirySource','notes','acknowledgePossibleDuplicate']);
  if (!parsed.ok) return parsed.response;
  const errors: Errors = {};
  const input = inputFields(errors, parsed.body, true);
  if (parsed.body.acknowledgePossibleDuplicate !== undefined && typeof parsed.body.acknowledgePossibleDuplicate !== 'boolean') errors.acknowledgePossibleDuplicate = 'acknowledgePossibleDuplicate must be true or false.';
  if (Object.keys(errors).length) return invalid(errors);
  const createScope = auth.ctx.holdings.get(CREATE);
  if (!createScope?.has('OWN') && !createScope?.has('ORG')) return fail(403, 'You do not have permission to perform this action.');
  const assignedCounselorId = createScope.has('ORG') ? null : auth.ctx.actorId;
  const email = input.email as string;
  const mobile = input.mobileNumber as string;
  const emailNormalized = normalizeInquiryEmail(email);
  const mobileNormalized = normalizeInquiryMobile(mobile);
  try {
    const possibleDuplicate = await deps.db.studentInquiry.findFirst({
      where: { archivedAt: null, OR: [{ emailNormalized }, { mobileNormalized }] }, select: { id: true },
    });
    if (possibleDuplicate && parsed.body.acknowledgePossibleDuplicate !== true) {
      return fail(409, 'A possible duplicate exists. Confirm this is a different person before continuing.', { potentialDuplicate: true });
    }
    const created = await deps.db.$transaction(async (tx) => {
      await setActorContext(tx, auth.ctx.actorId);
      const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const reference = `INQ-${day}-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
      return tx.studentInquiry.create({
        data: {
          reference,
          prospectiveStudentName: input.prospectiveStudentName as string,
          mobileNumber: mobile,
          mobileNormalized,
          email,
          emailNormalized,
          educationalQualification: input.educationalQualification as string,
          interestedCourse: input.interestedCourse as string,
          inquirySource: input.inquirySource as string,
          notes: (input.notes as string | null | undefined) ?? null,
          assignedCounselorId,
          createdById: auth.ctx.actorId,
        }, select: INQUIRY_SELECT,
      });
    }, { isolationLevel: 'Serializable' });
    return json({ item: created, potentialDuplicateAcknowledged: Boolean(possibleDuplicate) }, 201);
  } catch (error) { return responseError(error); }
}

/** GET /api/counselor/inquiries/[id] including immutable pipeline, assignment, and activity history. */
export async function handleGetInquiry(request: Request, id: string, deps: CounselorInquiryDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, VIEW, false);
  if (!auth.ok) return auth.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    const item = await deps.db.studentInquiry.findUnique({
      where: { id },
      select: {
        ...INQUIRY_SELECT,
        pipelineHistory: { select: { id: true, previousStatus: true, newStatus: true, reason: true, createdAt: true, actor: { select: { id: true, employeeId: true, name: true } } }, orderBy: { createdAt: 'desc' } },
        assignments: { select: { id: true, previousCounselorId: true, newCounselorId: true, reason: true, createdAt: true, previousCounselor: { select: { id: true, employeeId: true, name: true } }, newCounselor: { select: { id: true, employeeId: true, name: true } }, actor: { select: { id: true, employeeId: true, name: true } } }, orderBy: { createdAt: 'desc' } },
        activities: { select: { id: true, action: true, details: true, createdAt: true, actor: { select: { id: true, employeeId: true, name: true } } }, orderBy: { createdAt: 'desc' } },
        counselingSessions: { orderBy: { startsAt: 'desc' }, select: { id: true, startsAt: true, endsAt: true, interactionMethod: true, status: true, studentRequirements: true, careerInterests: true, notes: true, outcome: true, nextFollowUpAt: true, history: { orderBy: { createdAt: 'desc' }, select: { action: true, reason: true, createdAt: true, actor: { select: { name: true } } } } } },
        counselorFollowUps: { orderBy: { dueAt: 'desc' }, select: { id: true, dueAt: true, interactionMethod: true, purpose: true, priority: true, notes: true, status: true, outcome: true, nextFollowUpAt: true, cancellationReason: true, history: { orderBy: { createdAt: 'desc' }, select: { action: true, reason: true, createdAt: true, actor: { select: { name: true } } } } } },
        counselorAdmissions: { orderBy: { createdAt: 'desc' }, select: { id: true, admissionReference: true, status: true, reviewReason: true, decisionAt: true, conversionStatus: true, convertedAt: true, selectedCourse: { select: { title: true, code: true } }, proposedBatch: { select: { name: true, code: true } }, history: { orderBy: { createdAt: 'desc' }, select: { action: true, fromStatus: true, toStatus: true, reason: true, createdAt: true, actor: { select: { name: true } } } } } },
      },
    });
    if (!item || inquiryAccessDecision(auth.ctx, VIEW, item.assignedCounselorId) !== 'allow') return fail(404, 'Not found.');
    return json(item);
  } catch (error) { return responseError(error); }
}

/** PATCH /api/counselor/inquiries/[id] — permitted inquiry fields only. */
export async function handleUpdateInquiry(request: Request, id: string, deps: CounselorInquiryDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, EDIT, true);
  if (!auth.ok) return auth.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const parsed = await readBody(request, ['prospectiveStudentName','mobileNumber','email','educationalQualification','interestedCourse','inquirySource','notes']);
  if (!parsed.ok) return parsed.response;
  if (!Object.keys(parsed.body).length) return invalid({ body: 'Provide at least one field to update.' });
  const errors: Errors = {};
  const input = inputFields(errors, parsed.body, false);
  if (Object.keys(errors).length) return invalid(errors);
  try {
    const item = await deps.db.$transaction(async (tx) => {
      const current = await lockInquiry(tx, id);
      if (!current || !canManageRecord(auth.ctx, EDIT, current.assignedCounselorId)) throw Object.assign(new Error('not found'), { status: 404 });
      if (current.archivedAt) throw Object.assign(new Error('archived'), { status: 409 });
      const data: Prisma.StudentInquiryUpdateInput = {};
      if (input.prospectiveStudentName !== undefined) data.prospectiveStudentName = input.prospectiveStudentName as string;
      if (input.mobileNumber !== undefined) { const mobile = input.mobileNumber as string; data.mobileNumber = mobile; data.mobileNormalized = normalizeInquiryMobile(mobile); }
      if (input.email !== undefined) { const email = input.email as string; data.email = email; data.emailNormalized = normalizeInquiryEmail(email); }
      if (input.educationalQualification !== undefined) data.educationalQualification = input.educationalQualification as string;
      if (input.interestedCourse !== undefined) data.interestedCourse = input.interestedCourse as string;
      if (input.inquirySource !== undefined) data.inquirySource = input.inquirySource as string;
      if (input.notes !== undefined) data.notes = input.notes as string | null;
      await setActorContext(tx, auth.ctx.actorId);
      return tx.studentInquiry.update({ where: { id }, data, select: INQUIRY_SELECT });
    });
    return json({ item });
  } catch (error) {
    if (error instanceof Error && 'status' in error) return fail(Number((error as Error & { status: number }).status) as 404 | 409, error.message === 'archived' ? 'Archived inquiries cannot be changed.' : 'Not found.');
    return responseError(error);
  }
}

/** POST /api/counselor/inquiries/[id]/transition — status cannot be changed through PATCH. */
export async function handleTransitionInquiry(request: Request, id: string, deps: CounselorInquiryDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, TRANSITION, true);
  if (!auth.ok) return auth.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const parsed = await readBody(request, ['status','reason']);
  if (!parsed.ok) return parsed.response;
  const errors: Errors = {};
  const status = oneOf(errors, parsed.body, 'status', COUNSELOR_INQUIRY_STATUSES, true);
  const reason = text(errors, parsed.body, 'reason', { max: 1000 });
  if (Object.keys(errors).length) return invalid(errors);
  try {
    const item = await deps.db.$transaction(async (tx) => {
      const current = await lockInquiry(tx, id);
      if (!current || !canManageRecord(auth.ctx, TRANSITION, current.assignedCounselorId)) throw Object.assign(new Error('not found'), { status: 404 });
      if (current.archivedAt) throw Object.assign(new Error('archived'), { status: 409 });
      const transition = validateInquiryTransition(current.status as never, status as never, reason, auth.ctx.isFounder);
      if (!transition.ok) {
        if (transition.error === 'REASON_REQUIRED') throw Object.assign(new Error('reason'), { status: 400 });
        if (transition.error === 'FOUNDER_REOPEN_ONLY') throw Object.assign(new Error('founder'), { status: 403 });
        throw Object.assign(new Error('transition'), { status: 422 });
      }
      await setActorContext(tx, auth.ctx.actorId, transition.reason);
      return tx.studentInquiry.update({ where: { id }, data: { status: status! }, select: INQUIRY_SELECT });
    });
    return json({ item });
  } catch (error) {
    if (error instanceof Error && 'status' in error) {
      const statusCode = (error as Error & { status: number }).status;
      const message = error.message === 'reason' ? 'A reason of at least five characters is required.'
        : error.message === 'founder' ? 'Only a Founder may reopen a closed or not-interested inquiry.'
        : error.message === 'transition' ? 'That inquiry status transition is not allowed in Batch 1.'
        : error.message === 'archived' ? 'Archived inquiries cannot be changed.' : 'Not found.';
      return fail(statusCode, message);
    }
    return responseError(error);
  }
}

/** POST /api/counselor/inquiries/[id]/archive — soft archive only. */
export async function handleArchiveInquiry(request: Request, id: string, deps: CounselorInquiryDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, ARCHIVE, true);
  if (!auth.ok) return auth.response;
  if (!isUuid(id)) return fail(404, 'Not found.');
  const parsed = await readBody(request, ['reason']);
  if (!parsed.ok) return parsed.response;
  const errors: Errors = {};
  const reason = text(errors, parsed.body, 'reason', { max: 1000, required: true, min: 5 });
  if (Object.keys(errors).length) return invalid(errors);
  try {
    const item = await deps.db.$transaction(async (tx) => {
      const current = await lockInquiry(tx, id);
      if (!current || !canManageRecord(auth.ctx, ARCHIVE, current.assignedCounselorId)) throw Object.assign(new Error('not found'), { status: 404 });
      if (current.archivedAt) throw Object.assign(new Error('archived'), { status: 409 });
      await setActorContext(tx, auth.ctx.actorId, reason as string);
      return tx.studentInquiry.update({ where: { id }, data: { archivedAt: new Date(), archivedById: auth.ctx.actorId, archiveReason: reason as string }, select: INQUIRY_SELECT });
    });
    return json({ item });
  } catch (error) {
    if (error instanceof Error && 'status' in error) return fail(Number((error as Error & { status: number }).status) as 404 | 409, error.message === 'archived' ? 'Inquiry is already archived.' : 'Not found.');
    return responseError(error);
  }
}

/** Founder-only assignment mutation; target must be an active, verified Counselor role holder. */
export async function handleAssignInquiry(request: Request, id: string, deps: CounselorInquiryDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, ASSIGN, true);
  if (!auth.ok) return auth.response;
  if (!auth.ctx.isFounder || !holdsAtOrg(auth.ctx, ASSIGN)) return fail(403, 'Only a Founder can assign Counselor inquiries.');
  if (!isUuid(id)) return fail(404, 'Not found.');
  const parsed = await readBody(request, ['counselorId','reason']);
  if (!parsed.ok) return parsed.response;
  const errors: Errors = {};
  const counselorId = parsed.body.counselorId === null ? null : typeof parsed.body.counselorId === 'string' && isUuid(parsed.body.counselorId) ? parsed.body.counselorId : undefined;
  if (counselorId === undefined) errors.counselorId = 'counselorId must be a Counselor UUID or null to revoke assignment.';
  const reason = text(errors, parsed.body, 'reason', { max: 1000, required: true, min: 5 });
  if (Object.keys(errors).length) return invalid(errors);
  try {
    const item = await deps.db.$transaction(async (tx) => {
      const current = await lockInquiry(tx, id);
      if (!current || current.archivedAt) throw Object.assign(new Error('not found'), { status: 404 });
      const eligible = counselorId ? await tx.$queryRaw<{ eligible: boolean }[]>`
        SELECT EXISTS (
          SELECT 1 FROM public."Employee" e
          JOIN public."EmployeeRole" er ON er."employeeId"=e."id"
          JOIN public."Role" r ON r."id"=er."roleId"
          WHERE e."id"=${counselorId}::uuid AND e."status"='ACTIVE' AND NOT e."isDemo" AND e."identityVerifiedAt" IS NOT NULL
            AND r."code"='COUNSELOR' AND r."isActive" AND er."activeSlot" IS TRUE
            AND er."validFrom"<=now() AND (er."validTo" IS NULL OR er."validTo">now())
        ) AS eligible` : [{ eligible: true }];
      if (!eligible[0]?.eligible) throw Object.assign(new Error('ineligible'), { status: 422 });
      if (current.assignedCounselorId === counselorId) return tx.studentInquiry.findUniqueOrThrow({ where: { id }, select: INQUIRY_SELECT });
      await setActorContext(tx, auth.ctx.actorId, reason as string);
      return tx.studentInquiry.update({ where: { id }, data: { assignedCounselorId: counselorId }, select: INQUIRY_SELECT });
    });
    return json({ item });
  } catch (error) {
    if (error instanceof Error && 'status' in error) {
      const statusCode = (error as Error & { status: number }).status;
      return fail(statusCode as 404 | 422, error.message === 'ineligible' ? 'The selected employee is not an active verified Counselor.' : 'Not found.');
    }
    return responseError(error);
  }
}

/** GET /api/counselor/assignable-counselors — Founder-only minimum assignment support. */
export async function handleListAssignableCounselors(request: Request, deps: CounselorInquiryDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, ASSIGN, false);
  if (!auth.ok) return auth.response;
  if (!auth.ctx.isFounder || !holdsAtOrg(auth.ctx, ASSIGN)) return fail(403, 'Only a Founder can view eligible Counselor assignees.');
  try {
    const employees = await deps.db.employee.findMany({
      where: {
        status: 'ACTIVE', isDemo: false, identityVerifiedAt: { not: null },
        roleAssignments: { some: { activeSlot: true, validFrom: { lte: new Date() }, OR: [{ validTo: null }, { validTo: { gt: new Date() } }], role: { code: 'COUNSELOR', isActive: true } } },
      },
      select: { id: true, employeeId: true, name: true, departmentId: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return json({ items: employees });
  } catch (error) { return responseError(error); }
}

/** GET /api/counselor/pipeline?q — scoped counts and a bounded set of current inquiry cards. */
export async function handleGetPipeline(request: Request, deps: CounselorInquiryDeps): Promise<NextResponse> {
  const auth = await gate(request, deps, VIEW, false);
  if (!auth.ok) return auth.response;
  const q = new URL(request.url).searchParams.get('q')?.trim() ?? '';
  if (q.length > 100) return invalid({ q: 'q must be at most 100 characters.' });
  const where = queryWhere(auth.ctx, VIEW, q);
  if (!where) return fail(403, 'You do not have permission to perform this action.');
  try {
    const [groups, items, total] = await Promise.all([
      deps.db.studentInquiry.groupBy({ by: ['status'], where, _count: { _all: true } }),
      deps.db.studentInquiry.findMany({ where, select: INQUIRY_SELECT, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: 100 }),
      deps.db.studentInquiry.count({ where }),
    ]);
    const counts = Object.fromEntries(groups.map((group) => [group.status, group._count._all]));
    return json({ counts, items, total, truncated: total > items.length });
  } catch (error) { return responseError(error); }
}
