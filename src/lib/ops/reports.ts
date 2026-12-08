// Phase 9.2: operational reports (attendance, leave, tasks, daily reports, meetings and action items).
// Read-only aggregates under reports.operational.view (catalogue: ADMIN ORG, DIRECTOR REPORTING_TREE; Founder all). The
// authorization scope comes from scopeWhere and request filters (dates, department) can only narrow it (andWhere). Only
// counts and sums of operational fields are returned: no personal free text, and no finance or TDS data of any kind.
// Export: there is no approved export pattern in the codebase, so reports are retrieval-only (JSON).
import { andWhere, scopeWhere, type ScopeFields, type WhereFragment } from '../authz-core';
import { calendarDaysBetween, fail, failure, gate, json, orgMidnight, queryFilters, type OpsAuthDeps, type OpsDb } from './core';

export const REPORT_PERMISSION = 'reports.operational.view';
export const REPORT_TYPES = ['attendance', 'leave', 'tasks', 'dailyreports', 'meetings'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const REPORT_MAX_DAYS = 366;

/** Whose records each report covers (the scope fields), and how the department filter applies. */
export const REPORT_SCOPE: Record<ReportType, ScopeFields & { departmentPath: string }> = {
  attendance: { employee: ['employeeId'], department: ['employee.departmentId'], departmentPath: 'employee.departmentId' },
  leave: { employee: ['employeeId'], department: ['employee.departmentId'], departmentPath: 'employee.departmentId' },
  tasks: { employee: ['assignedToId'], department: ['departmentId'], departmentPath: 'departmentId' },
  dailyreports: { employee: ['employeeId'], department: ['employee.departmentId'], departmentPath: 'employee.departmentId' },
  meetings: { employee: ['hostId'], department: ['host.departmentId'], departmentPath: 'host.departmentId' },
};
const ACTION_ITEM_SCOPE: ScopeFields = { employee: ['assignedToId'], department: ['assignedTo.departmentId'] };

function byPath(path: string, value: unknown): WhereFragment {
  return path.split('.').reduceRight<unknown>((acc, seg) => ({ [seg]: acc }), value) as WhereFragment;
}

/** The date-range filter of each report (calendar dates in India). */
export function rangeWhere(type: ReportType, from: string, to: string): WhereFragment {
  const start = orgMidnight(from);
  const endExclusive = new Date(orgMidnight(to).getTime() + 86_400_000);
  switch (type) {
    case 'attendance': return { date: { gte: from, lte: to } };
    case 'dailyreports': return { reportDate: { gte: from, lte: to } };
    case 'leave': return { startDate: { lt: endExclusive }, endDate: { gte: start } }; // overlapping the range
    case 'tasks': return { createdAt: { gte: start, lt: endExclusive } };
    case 'meetings': return { scheduledAt: { gte: start, lt: endExclusive } };
  }
}

const counts = (rows: { status: string; _count: { _all: number } }[]) => Object.fromEntries(rows.map((r) => [r.status, r._count._all]));

export interface ReportDeps extends OpsAuthDeps {
  db: OpsDb;
}

/** GET /api/reports?type=attendance|leave|tasks|dailyreports|meetings&from=YYYY-MM-DD&to=YYYY-MM-DD[&departmentId] */
export async function handleReport(request: Request, deps: ReportDeps) {
  const g = await gate(request, deps, REPORT_PERMISSION, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { type: REPORT_TYPES, from: 'date', to: 'date', departmentId: 'uuid' });
  if (!f.ok) return f.response;
  const { type, from, to, departmentId } = f.values as { type?: ReportType; from?: string; to?: string; departmentId?: string };
  if (!type || !from || !to) return fail(400, 'The request is invalid.', { fields: { type: 'type, from and to are required.' } });
  const span = calendarDaysBetween(from, to);
  if (span < 0 || span >= REPORT_MAX_DAYS) return fail(400, 'The request is invalid.', { fields: { to: `to must be on or after from, within ${REPORT_MAX_DAYS} days.` } });

  const spec = REPORT_SCOPE[type];
  const scope = scopeWhere(g.ctx, REPORT_PERMISSION, spec);
  if (!scope.ok) return fail(scope.status, scope.error);
  const narrow = (extra: WhereFragment) => andWhere(scope.where, { AND: [rangeWhere(type, from, to), extra, departmentId ? byPath(spec.departmentPath, departmentId) : {}] });
  const where = narrow({});
  const db = deps.db;
  try {
    const meta = { type, from, to, departmentId: departmentId ?? null };
    switch (type) {
      case 'attendance': {
        const [byStatus, people, hours] = await Promise.all([
          db.attendance.groupBy({ by: ['status'], where, _count: { _all: true } }),
          db.attendance.findMany({ where, distinct: ['employeeId'], select: { employeeId: true } }),
          db.attendance.aggregate({ where, _sum: { workHours: true }, _count: { _all: true } }),
        ]);
        return json({ ...meta, records: hours._count._all, employees: people.length, byStatus: counts(byStatus), totalWorkHours: hours._sum.workHours ?? 0 });
      }
      case 'leave': {
        const [byStatus, byType] = await Promise.all([
          db.leaveRequest.groupBy({ by: ['status'], where, _count: { _all: true } }),
          db.leaveRequest.groupBy({ by: ['leaveType'], where: narrow({ status: 'APPROVED' }), _count: { _all: true }, _sum: { totalDays: true } }),
        ]);
        return json({ ...meta, byStatus: counts(byStatus),
          approvedByType: Object.fromEntries(byType.map((r) => [r.leaveType, { requests: r._count._all, days: r._sum.totalDays ?? 0 }])) });
      }
      case 'tasks': {
        const overdueWhere = narrow({ status: { notIn: ['COMPLETED', 'CANCELLED'] }, deadline: { lt: new Date() } });
        const [byStatus, byPriority, overdue] = await Promise.all([
          db.task.groupBy({ by: ['status'], where, _count: { _all: true } }),
          db.task.groupBy({ by: ['priority'], where, _count: { _all: true } }),
          db.task.count({ where: overdueWhere }),
        ]);
        return json({ ...meta, byStatus: counts(byStatus), byPriority: Object.fromEntries(byPriority.map((r) => [r.priority, r._count._all])), overdueOpen: overdue });
      }
      case 'dailyreports': {
        const [byStatus, people, hours] = await Promise.all([
          db.dailyReport.groupBy({ by: ['status'], where, _count: { _all: true } }),
          db.dailyReport.findMany({ where, distinct: ['employeeId'], select: { employeeId: true } }),
          db.dailyReport.aggregate({ where, _sum: { timeSpentHours: true }, _count: { _all: true } }),
        ]);
        return json({ ...meta, reports: hours._count._all, employees: people.length, byStatus: counts(byStatus), totalHoursReported: hours._sum.timeSpentHours ?? 0 });
      }
      case 'meetings': {
        const itemScope = scopeWhere(g.ctx, REPORT_PERMISSION, ACTION_ITEM_SCOPE);
        if (!itemScope.ok) return fail(itemScope.status, itemScope.error);
        const start = orgMidnight(from);
        const endExclusive = new Date(orgMidnight(to).getTime() + 86_400_000);
        const itemWhere = andWhere(itemScope.where, { AND: [{ deadline: { gte: start, lt: endExclusive } }, departmentId ? { assignedTo: { departmentId } } : {}] });
        const [byStatus, byType, items] = await Promise.all([
          db.meeting.groupBy({ by: ['status'], where, _count: { _all: true } }),
          db.meeting.groupBy({ by: ['meetingType'], where, _count: { _all: true } }),
          db.meetingActionItem.groupBy({ by: ['status'], where: itemWhere, _count: { _all: true } }),
        ]);
        return json({ ...meta, meetingsByStatus: counts(byStatus), meetingsByType: Object.fromEntries(byType.map((r) => [r.meetingType, r._count._all])), actionItemsByStatus: counts(items) });
      }
    }
  } catch (e) {
    return failure(e);
  }
}
