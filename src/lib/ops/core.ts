// Phase 9.1: shared server-side helpers for the core operations modules (attendance, leave, tasks, daily reports,
// meetings). Deliberately small: request parsing, responses, error mapping, audit, pagination and India dates.
// Authorization decisions stay in authz-core.ts; the actor always comes from the verified session (authz.ts).
import { NextResponse } from 'next/server';
import type { Prisma, PrismaClient } from '@prisma/client';
import { AUTHZ_ERRORS, canAccessRecord, hasPermission, type ActorContext, type ContextResult } from '../authz-core';
import { isSameOriginRequest, NO_STORE_HEADERS } from '../request-security';
import { getClientIp } from '../account-link-handlers';
import { isUuid } from '../ids';

export { isUuid };

export type OpsDb = PrismaClient;
export type OpsTx = Prisma.TransactionClient;

export const OPS_ERRORS = {
  origin: 'Invalid request origin.',
  contentType: 'Content-Type must be application/json.',
  tooLarge: 'Request body too large.',
  invalidBody: 'The request body must be a JSON object.',
  invalid: 'The request is invalid.',
  notFound: 'Not found.',
  conflict: 'The request conflicted with a concurrent change. Please retry.',
  duplicate: 'This record already exists.',
  refused: 'The database refused this change.',
  unavailable: 'This service is temporarily unavailable.',
} as const;

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
export const fail = (status: number, error: string, extra?: Record<string, unknown>) => json(extra ? { error, ...extra } : { error }, status);
export const invalid = (fields: Record<string, string>) => fail(400, OPS_ERRORS.invalid, { fields });

/** Injected by every route: the verified actor and their RBAC context (requireActor in authz.ts). */
export interface OpsAuthDeps {
  authorize: () => Promise<ContextResult>;
}

type Gate = { ok: true; ctx: ActorContext } | { ok: false; response: NextResponse };

/**
 * Identity, eligibility and one permission. Mutations (mutation = true) also require a same-origin request (CSRF),
 * checked BEFORE identity so a cross-site request never reaches the database.
 */
export async function gate(request: Request, deps: OpsAuthDeps, permission: string | readonly string[], mutation: boolean): Promise<Gate> {
  if (mutation && !isSameOriginRequest(request)) return { ok: false, response: fail(403, OPS_ERRORS.origin) };
  let auth: ContextResult;
  try {
    auth = await deps.authorize();
  } catch {
    return { ok: false, response: fail(503, AUTHZ_ERRORS.unavailable) };
  }
  if (!auth.ok) return { ok: false, response: fail(auth.status, auth.error) };
  if (!auth.ctx.eligible) return { ok: false, response: fail(403, AUTHZ_ERRORS.ineligible) };
  const needed = typeof permission === 'string' ? [permission] : permission;
  if (!needed.some((p) => hasPermission(auth.ctx, p))) return { ok: false, response: fail(403, AUTHZ_ERRORS.forbidden) };
  return { ok: true, ctx: auth.ctx };
}

const DANGEROUS = new Set(['__proto__', 'constructor', 'prototype']);

/** A JSON object body: size limit, content type, plain object, only `allowed` keys (unknown keys are a 400). */
export async function readBody(
  request: Request,
  allowed: readonly string[],
  maxBytes = 16_384,
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  if (Number(request.headers.get('content-length') ?? '0') > maxBytes) return { ok: false, response: fail(413, OPS_ERRORS.tooLarge) };
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return { ok: false, response: fail(415, OPS_ERRORS.contentType) };
  }
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return { ok: false, response: fail(400, OPS_ERRORS.invalidBody) };
  }
  if (raw.length > maxBytes) return { ok: false, response: fail(413, OPS_ERRORS.tooLarge) };
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, response: fail(400, OPS_ERRORS.invalidBody) };
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body) || Object.getPrototypeOf(body) !== Object.prototype) {
    return { ok: false, response: fail(400, OPS_ERRORS.invalidBody) };
  }
  const allow = new Set(allowed);
  const rejected = Object.keys(body).filter((k) => DANGEROUS.has(k) || !allow.has(k)).sort();
  if (rejected.length) return { ok: false, response: fail(400, 'The request contains fields that cannot be set here.', { fields: rejected }) };
  return { ok: true, body: body as Record<string, unknown> };
}

// ---------- field validation ----------

export type Errors = Record<string, string>;

export function text(errors: Errors, body: Record<string, unknown>, key: string, opts: { max: number; required?: boolean; min?: number }): string | null | undefined {
  const v = body[key];
  if (v === undefined || v === null) {
    if (opts.required) errors[key] = `${key} is required.`;
    return v === null ? null : undefined;
  }
  if (typeof v !== 'string') {
    errors[key] = `${key} must be text.`;
    return undefined;
  }
  const t = v.trim();
  if (t.length < (opts.min ?? (opts.required ? 1 : 0))) errors[key] = `${key} is required.`;
  else if (t.length > opts.max) errors[key] = `${key} must be at most ${opts.max} characters.`;
  return t;
}

export function oneOf<T extends string>(errors: Errors, body: Record<string, unknown>, key: string, values: readonly T[], required = false): T | undefined {
  const v = body[key];
  if (v === undefined) {
    if (required) errors[key] = `${key} is required.`;
    return undefined;
  }
  if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) {
    errors[key] = `${key} must be one of: ${values.join(', ')}.`;
    return undefined;
  }
  return v as T;
}

export function uuidField(errors: Errors, body: Record<string, unknown>, key: string, required = false): string | undefined {
  const v = body[key];
  if (v === undefined) {
    if (required) errors[key] = `${key} is required.`;
    return undefined;
  }
  if (!isUuid(v)) {
    errors[key] = `${key} must be a UUID.`;
    return undefined;
  }
  return v;
}

/** An ISO 8601 timestamp with an explicit offset or Z (never a bare local time). */
export function timestamp(errors: Errors, body: Record<string, unknown>, key: string, required = false): Date | null | undefined {
  const v = body[key];
  if (v === undefined || v === null) {
    if (required) errors[key] = `${key} is required.`;
    return v === null ? null : undefined;
  }
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(v) || Number.isNaN(Date.parse(v))) {
    errors[key] = `${key} must be an ISO 8601 date-time with a time zone.`;
    return undefined;
  }
  return new Date(v);
}

export function dateKeyField(errors: Errors, body: Record<string, unknown>, key: string, required = false): string | undefined {
  const v = body[key];
  if (v === undefined) {
    if (required) errors[key] = `${key} is required.`;
    return undefined;
  }
  if (!isDateKey(v)) {
    errors[key] = `${key} must be a calendar date (YYYY-MM-DD).`;
    return undefined;
  }
  return v;
}

export function numberField(errors: Errors, body: Record<string, unknown>, key: string, min: number, max: number, opts: { integer?: boolean; required?: boolean } = {}): number | undefined {
  const v = body[key];
  if (v === undefined) {
    if (opts.required) errors[key] = `${key} is required.`;
    return undefined;
  }
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (opts.integer && !Number.isInteger(v))) {
    errors[key] = `${key} must be ${opts.integer ? 'a whole number' : 'a number'} from ${min} to ${max}.`;
    return undefined;
  }
  return v;
}

// ---------- dates (the organization's calendar is India, as in the database guards) ----------

export const ORG_TIME_ZONE = 'Asia/Kolkata';

export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Today's calendar date in India (YYYY-MM-DD). */
export function orgToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ORG_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Whole calendar days from `from` to `to` (both YYYY-MM-DD); negative when `to` is earlier. */
export function calendarDaysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Midnight of a calendar date in India, as a timestamp (how leave dates are stored). */
export const orgMidnight = (dateKey: string) => new Date(`${dateKey}T00:00:00+05:30`);
/** The India calendar date of a stored timestamp. */
export const orgDateOf = (d: Date) => orgToday(d);

// ---------- query parameters ----------

export function pageOf(url: URL): { take: number; skip: number; page: number; pageSize: number } {
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('pageSize') ?? '50', 10) || 50));
  const page = Math.max(1, Math.min(10_000, Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1));
  return { take: pageSize, skip: (page - 1) * pageSize, page, pageSize };
}

/** Optional query filters, validated; returns field errors instead of silently ignoring bad values. */
export function queryFilters(url: URL, spec: Record<string, 'uuid' | 'date' | readonly string[]>): { ok: true; values: Record<string, string> } | { ok: false; response: NextResponse } {
  const values: Record<string, string> = {};
  const errors: Errors = {};
  for (const [key, kind] of Object.entries(spec)) {
    const v = url.searchParams.get(key);
    if (v === null || v === '') continue;
    const good = kind === 'uuid' ? isUuid(v) : kind === 'date' ? isDateKey(v) : kind.includes(v);
    if (good) values[key] = v;
    else errors[key] = `Invalid ${key}.`;
  }
  return Object.keys(errors).length ? { ok: false, response: invalid(errors) } : { ok: true, values };
}

// ---------- record scope ----------

/** read access to a record that belongs to `employeeIds` (and their departments), for `permission`. */
export function canSee(ctx: ActorContext, permission: string, employeeIds: (string | null | undefined)[], departmentIds: (string | null | undefined)[] = []) {
  return canAccessRecord(ctx, permission, {
    employeeIds: employeeIds.filter((x): x is string => typeof x === 'string'),
    departmentIds: departmentIds.filter((x): x is string => typeof x === 'string'),
  }) === 'allow';
}

// ---------- persistence helpers ----------

export type AuditEntity = 'Attendance' | 'AttendanceCorrection' | 'Leave' | 'Task' | 'DailyReport' | 'Meeting' | 'MeetingActionItem'
  | 'Notification' | 'EmployeeRole' | 'DepartmentAccessGrant' | 'SalesLead' | 'College' | 'CollegeVisit'
  | 'Asset' | 'AssetCategory' | 'Project' | 'MediaItem' | 'Podcast' | 'Employee' | 'Holiday' | 'EmployeeDocument'
  | 'SalesAccount' | 'SalesContact' | 'SalesLeadStageHistory' | 'SalesCommercialTarget';
export async function audit(tx: OpsTx, actorId: string, action: string, entity: AuditEntity, entityId: string, details: Record<string, unknown>, ipAddress: string | null) {
  await tx.auditLog.create({ data: { userId: actorId, action, entity, entityId, details: JSON.stringify(details), ipAddress } });
}

export const clientIp = (request: Request) => getClientIp(request);

/** Business-rule outcome of a service call: mapped to an HTTP status by the handler. */
export class OpsError extends Error {
  constructor(readonly status: 400 | 403 | 404 | 409 | 422, message: string, readonly fields?: Record<string, string>) {
    super(message);
    this.name = 'OpsError';
  }
}

const codeOf = (e: unknown) => (typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined);
const metaCode = (e: unknown) => (typeof e === 'object' && e !== null ? (e as { meta?: { code?: unknown } }).meta?.code : undefined);

/** Maps an error to a safe response: no database message, SQL or data is ever returned. */
export function failure(error: unknown) {
  if (error instanceof OpsError) return fail(error.status, error.message, error.fields ? { fields: error.fields } : undefined);
  if (codeOf(error) === 'P2002') return fail(409, OPS_ERRORS.duplicate);
  if (codeOf(error) === 'P2034' || metaCode(error) === '40001' || metaCode(error) === '40P01') return fail(409, OPS_ERRORS.conflict);
  if (error instanceof Error && /\b(40001|40P01)\b/.test(error.message)) return fail(409, OPS_ERRORS.conflict);
  if (metaCode(error) === '23514' || metaCode(error) === '23505' || (error instanceof Error && /\b23514\b|check_violation|rbac: /.test(error.message))) {
    return fail(409, OPS_ERRORS.refused);
  }
  console.error(`[AWFIS HUB] operations failure: ${error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name) ? error.name : 'UnknownError'}`);
  return fail(503, OPS_ERRORS.unavailable);
}

/** Locks rows of `table` by id (FOR UPDATE) and returns the ids found. Table names are fixed by callers, never input. */
export async function lockRow(
  tx: OpsTx,
  table: 'LeaveRequest' | 'AttendanceCorrectionRequest' | 'Task' | 'DailyReport' | 'Meeting' | 'MeetingActionItem' | 'SalesLead' | 'College'
    | 'Asset' | 'AssetCategory' | 'Project' | 'MediaItem' | 'Podcast',
  id: string,
) {
  const rows = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT "id"::text AS id FROM public."${table}" WHERE "id" = $1::uuid FOR UPDATE`, id);
  return rows.length > 0;
}

/** A short random reference number such as LV-2026-3F9A0C1B (unique index; retried by the caller on a clash). */
export function referenceNumber(prefix: 'LV' | 'TSK', now: Date = new Date()): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${prefix}-${orgToday(now).slice(0, 4)}-${hex}`;
}

/** Employee facts needed by the workflow rules, read from the database (never from the request). */
export type EmployeeFacts = { id: string; status: string; departmentId: string | null; reportingManagerId: string | null; isFounder: boolean };
export async function employeeFacts(tx: OpsTx | OpsDb, ids: string[]): Promise<Map<string, EmployeeFacts>> {
  const unique = Array.from(new Set(ids.filter(isUuid)));
  if (!unique.length) return new Map();
  const rows = await tx.$queryRawUnsafe<EmployeeFacts[]>(
    `SELECT e."id"::text AS id, e."status" AS status, e."departmentId"::text AS "departmentId",
            e."reportingManagerId"::text AS "reportingManagerId", public.rbac_is_founder(e."id") AS "isFounder"
     FROM public."Employee" e WHERE e."id" = ANY($1::uuid[])`, unique);
  return new Map(rows.map((r) => [r.id, r]));
}

/** Does this employee currently hold `permission` (any scope), per the database's own rule (rbac_holds_code)? */
export async function holdsCode(tx: OpsTx | OpsDb, employeeId: string, permission: string): Promise<boolean> {
  const rows = await tx.$queryRawUnsafe<{ holds: boolean }[]>(`SELECT public.rbac_holds_code($1::uuid, $2) AS holds`, employeeId, permission);
  return rows[0]?.holds === true;
}

/** Public shape of an employee reference in responses. */
export const PERSON = { select: { id: true, employeeId: true, name: true, departmentId: true } } as const;
