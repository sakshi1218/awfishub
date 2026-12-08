// Phase 9.1: daily reports.
//
//   dailyreports.submit  the actor's own report, one per India calendar date (database unique), never for a future date.
//   dailyreports.view    reports of employees in scope (department grants: the employee's department).
//   dailyreports.review  within scope, never one's own: a SUBMITTED report becomes REVIEWED or CHANGES_REQUESTED.
//   Editing: only the author, only while SUBMITTED or CHANGES_REQUESTED; an edit re-submits the report (status SUBMITTED).
//   Not implemented (not approved): scoring, rankings, productivity metrics, automated evaluations, attachment uploads.
import type { NextResponse } from 'next/server';
import { andWhere, scopeWhere, type ActorContext } from '../authz-core';
import {
  audit, calendarDaysBetween, canSee, clientIp, dateKeyField, fail, failure, gate, invalid, isUuid, json, lockRow, numberField, oneOf,
  OpsError, orgToday, pageOf, queryFilters, readBody, text,
  type Errors, type OpsAuthDeps, type OpsDb,
} from './core';

export const REPORT_STATUSES = ['SUBMITTED', 'REVIEWED', 'CHANGES_REQUESTED'] as const;
export const REPORT_LIMITS = { item: 300, items: 50, text: 5000, comment: 2000 } as const;
const VIEW = 'dailyreports.view';
const SCOPE = { employee: ['employeeId'], department: ['employee.departmentId'] };
const LIST_FIELDS = ['tasksWorkedOn', 'tasksCompleted', 'tasksPending'] as const;
const EDITABLE = [...LIST_FIELDS, 'timeSpentHours', 'workDescription', 'challengesFaced', 'planForTomorrow'] as const;

// ===================================== pure validation =====================================

function stringList(e: Errors, body: Record<string, unknown>, key: string): string[] | undefined {
  const v = body[key];
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > REPORT_LIMITS.items || !v.every((x) => typeof x === 'string' && x.trim().length > 0 && x.trim().length <= REPORT_LIMITS.item)) {
    e[key] = `${key} must be a list of at most ${REPORT_LIMITS.items} non-empty texts of up to ${REPORT_LIMITS.item} characters.`;
    return undefined;
  }
  return v.map((x: string) => x.trim());
}

export type ReportFields = Partial<{ tasksWorkedOn: string; tasksCompleted: string; tasksPending: string; timeSpentHours: number; workDescription: string; challengesFaced: string | null; planForTomorrow: string | null }>;

/** Validates report content. `creating`: workDescription is required. Lists are stored as JSON arrays of text. */
export function validateReport(body: Record<string, unknown>, creating: boolean): { ok: true; data: ReportFields } | { ok: false; fields: Errors } {
  const e: Errors = {};
  const data: ReportFields = {};
  for (const k of LIST_FIELDS) {
    const list = stringList(e, body, k);
    if (list) data[k] = JSON.stringify(list);
    else if (creating && body[k] === undefined) data[k] = '[]';
  }
  const hours = numberField(e, body, 'timeSpentHours', 0, 24);
  if (hours !== undefined) data.timeSpentHours = hours;
  const desc = text(e, body, 'workDescription', { max: REPORT_LIMITS.text, required: creating, min: creating ? 1 : undefined });
  if (typeof desc === 'string') {
    if (!desc) e.workDescription = 'workDescription is required.';
    else data.workDescription = desc;
  }
  for (const k of ['challengesFaced', 'planForTomorrow'] as const) {
    const t = text(e, body, k, { max: REPORT_LIMITS.text });
    if (t !== undefined) data[k] = t || null;
  }
  return Object.keys(e).length ? { ok: false, fields: e } : { ok: true, data };
}

// ===================================== persistence =====================================

const SELECT = {
  id: true, employeeId: true, reportDate: true, tasksWorkedOn: true, tasksCompleted: true, tasksPending: true, timeSpentHours: true,
  workDescription: true, challengesFaced: true, planForTomorrow: true, status: true, reviewComments: true, reviewedById: true, reviewedAt: true,
  createdAt: true, updatedAt: true, employee: { select: { id: true, employeeId: true, name: true, departmentId: true } },
} as const;

/** Stored JSON lists are returned as arrays (malformed legacy text becomes an empty list, never an error). */
export function present<T extends Record<string, unknown>>(row: T) {
  const out: Record<string, unknown> = { ...row };
  for (const k of LIST_FIELDS) {
    try {
      const v = JSON.parse(String(row[k] ?? '[]'));
      out[k] = Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch {
      out[k] = [];
    }
  }
  return out;
}

export async function submitReport(db: OpsDb, actorId: string, reportDate: string, data: ReportFields, ip: string | null) {
  return db.$transaction(async (tx) => {
    const row = await tx.dailyReport.create({ data: { employeeId: actorId, reportDate, workDescription: '', tasksWorkedOn: '[]', tasksCompleted: '[]', tasksPending: '[]', ...data, status: 'SUBMITTED' }, select: SELECT });
    await audit(tx, actorId, 'DAILY_REPORT_SUBMIT', 'DailyReport', row.id, { reportDate }, ip);
    return row;
  });
}

export async function changeReport(db: OpsDb, ctx: ActorContext, id: string, change: { edit?: ReportFields; review?: { status: 'REVIEWED' | 'CHANGES_REQUESTED'; comment: string | null } }, ip: string | null) {
  return db.$transaction(async (tx) => {
    if (!(await lockRow(tx, 'DailyReport', id))) throw new OpsError(404, 'Not found.');
    const r = await tx.dailyReport.findUniqueOrThrow({ where: { id }, select: { id: true, employeeId: true, status: true, reportDate: true, employee: { select: { departmentId: true } } } });
    if (!canSee(ctx, VIEW, [r.employeeId], [r.employee.departmentId])) throw new OpsError(404, 'Not found.');
    if (change.edit) {
      if (r.employeeId !== ctx.actorId || !ctx.holdings.has('dailyreports.submit')) throw new OpsError(403, 'Only the author can edit a daily report.');
      if (r.status === 'REVIEWED') throw new OpsError(409, 'A reviewed report can no longer be edited.');
      const row = await tx.dailyReport.update({ where: { id }, data: { ...change.edit, status: 'SUBMITTED' }, select: SELECT });
      await audit(tx, ctx.actorId, 'DAILY_REPORT_EDIT', 'DailyReport', id, { reportDate: r.reportDate, fields: Object.keys(change.edit).sort(), before: { status: r.status } }, ip);
      return row;
    }
    const review = change.review!;
    if (r.employeeId === ctx.actorId) throw new OpsError(403, 'You cannot review your own report.');
    if (!canSee(ctx, 'dailyreports.review', [r.employeeId], [r.employee.departmentId])) throw new OpsError(403, 'You do not have permission to perform this action.');
    if (r.status !== 'SUBMITTED') throw new OpsError(409, 'Only a submitted report can be reviewed.');
    if (review.status === 'CHANGES_REQUESTED' && !review.comment) throw new OpsError(400, 'A comment is required to request changes.', { comment: 'Required.' });
    const row = await tx.dailyReport.update({ where: { id }, data: { status: review.status, reviewComments: review.comment, reviewedById: ctx.actorId, reviewedAt: new Date() }, select: SELECT });
    await audit(tx, ctx.actorId, `DAILY_REPORT_${review.status}`, 'DailyReport', id, { reportDate: r.reportDate, comment: review.comment }, ip);
    return row;
  });
}

// ===================================== HTTP =====================================

export interface ReportDeps extends OpsAuthDeps {
  db: OpsDb;
  now?: () => Date;
}

/** GET /api/daily-reports — ?employeeId&from&to&status&page&pageSize within dailyreports.view scope. */
export async function handleListReports(request: Request, deps: ReportDeps): Promise<NextResponse> {
  const g = await gate(request, deps, VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { employeeId: 'uuid', from: 'date', to: 'date', status: REPORT_STATUSES });
  if (!f.ok) return f.response;
  const scope = scopeWhere(g.ctx, VIEW, SCOPE);
  if (!scope.ok) return fail(scope.status, scope.error);
  const v = f.values;
  const filter: Record<string, unknown> = {};
  if (v.employeeId) filter.employeeId = v.employeeId;
  if (v.status) filter.status = v.status;
  if (v.from || v.to) filter.reportDate = { ...(v.from ? { gte: v.from } : {}), ...(v.to ? { lte: v.to } : {}) };
  const p = pageOf(url);
  try {
    const where = andWhere(scope.where, filter);
    const [rows, total] = await Promise.all([
      deps.db.dailyReport.findMany({ where, select: SELECT, orderBy: [{ reportDate: 'desc' }, { id: 'asc' }], take: p.take, skip: p.skip }),
      deps.db.dailyReport.count({ where }),
    ]);
    return json({ items: rows.map(present), page: p.page, pageSize: p.pageSize, total });
  } catch (error) {
    return failure(error);
  }
}

/** POST /api/daily-reports — the actor's own report: { reportDate?, workDescription, tasksWorkedOn?, ... }. */
export async function handleSubmitReport(request: Request, deps: ReportDeps): Promise<NextResponse> {
  const g = await gate(request, deps, 'dailyreports.submit', true);
  if (!g.ok) return g.response;
  const b = await readBody(request, ['reportDate', ...EDITABLE]);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const today = orgToday(deps.now?.() ?? new Date());
  const reportDate = dateKeyField(e, b.body, 'reportDate') ?? today;
  if (!e.reportDate && calendarDaysBetween(reportDate, today) < 0) e.reportDate = 'reportDate cannot be in the future.';
  const v = validateReport(b.body, true);
  if (!v.ok) Object.assign(e, v.fields);
  if (Object.keys(e).length) return invalid(e);
  try {
    return json(present(await submitReport(deps.db, g.ctx.actorId, reportDate, (v as { data: ReportFields }).data, clientIp(request))), 201);
  } catch (error) {
    if ((error as { code?: unknown })?.code === 'P2002') return fail(409, 'You have already submitted a report for this date. Edit it instead.');
    return failure(error);
  }
}

/** PATCH /api/daily-reports/[id] — author edit { ...content } or reviewer { reviewStatus: REVIEWED | CHANGES_REQUESTED, comment? }. */
export async function handleChangeReport(request: Request, id: string, deps: ReportDeps): Promise<NextResponse> {
  const g = await gate(request, deps, ['dailyreports.submit', 'dailyreports.review'], true);
  if (!g.ok) return g.response;
  const b = await readBody(request, [...EDITABLE, 'reviewStatus', 'comment']);
  if (!b.ok) return b.response;
  const e: Errors = {};
  const reviewStatus = oneOf(e, b.body, 'reviewStatus', ['REVIEWED', 'CHANGES_REQUESTED'] as const);
  const comment = text(e, b.body, 'comment', { max: REPORT_LIMITS.comment }) || null;
  const editKeys = Object.keys(b.body).filter((k) => (EDITABLE as readonly string[]).includes(k));
  if (reviewStatus && editKeys.length) e.reviewStatus = 'A review cannot be combined with content changes.';
  if (!reviewStatus && !editKeys.length) e.body = 'Provide content changes or a reviewStatus.';
  if (!reviewStatus && b.body.comment !== undefined) e.comment = 'comment is allowed only with reviewStatus.';
  const v = editKeys.length ? validateReport(b.body, false) : null;
  if (v && !v.ok) Object.assign(e, v.fields);
  if (Object.keys(e).length) return invalid(e);
  if (!isUuid(id)) return fail(404, 'Not found.');
  try {
    const change = reviewStatus ? { review: { status: reviewStatus, comment } } : { edit: (v as { data: ReportFields }).data };
    return json(present(await changeReport(deps.db, g.ctx, id, change, clientIp(request))));
  } catch (error) {
    return failure(error);
  }
}
