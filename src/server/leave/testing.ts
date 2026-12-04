/**
 * TEST-ONLY in-memory leave repository and fixtures.
 * Not imported by application code. Not a database integration.
 */
import type { Actor } from '@/server/common/actor';
import { employeeInScope, type EmployeeScope } from '@/server/common/access';
import { LEAVE_POLICY } from './policy';
import type { LeaveDecision, LeaveEffects, LeaveEmployee, LeaveFilters, LeaveGuard, LeaveRepository, LeaveRow, NewLeave } from './repository';
import type { LeaveDeps } from './service';

type Person = LeaveEmployee & { departmentCode: string | null };

const person = (
  id: string,
  role: string,
  departmentId: string | null,
  departmentCode: string | null,
  joiningDate: string | null,
  reportingManagerId: string | null = null,
): Person => ({
  id,
  employeeNumber: id.toUpperCase(),
  name: `Test ${id}`,
  designation: role,
  departmentId,
  status: 'ACTIVE',
  joiningDate,
  reportingManagerId,
  reportingDirectorId: null,
  role,
  departmentCode,
});

export const PEOPLE = {
  founder: person('founder', 'FOUNDER', null, null, '2020-01-01'),
  hr: person('hr', 'EMPLOYEE', 'd-hr', 'HR_ADMIN', '2022-01-01'),
  director: person('director', 'DIRECTOR', 'd-sales', 'SALES_BD', '2021-01-01'),
  manager: person('manager', 'MANAGER', 'd-sales', 'SALES_BD', '2023-01-01', 'director'),
  peer: person('peer', 'MANAGER', 'd-sales', 'SALES_BD', '2023-02-01', 'director'), // same department, same level as manager
  rep: person('rep', 'EMPLOYEE', 'd-sales', 'SALES_BD', '2024-01-15', 'manager'),
  newbie: person('newbie', 'EMPLOYEE', 'd-sales', 'SALES_BD', '2026-10-01', 'manager'), // probation until 2027-04-01
  engineer: person('engineer', 'EMPLOYEE', 'd-tech', 'TECH_DEV', '2023-03-01'), // no manager -> HR is notified
};

export function actorOf(p: Person): Actor {
  return {
    id: p.id,
    employeeNumber: p.employeeNumber,
    name: p.name,
    role: p.role,
    departmentId: p.departmentId,
    departmentCode: p.departmentCode,
    reportingManagerId: p.reportingManagerId,
    reportingDirectorId: p.reportingDirectorId,
  };
}

const summary = (p: Person) => ({ id: p.id, employeeNumber: p.employeeNumber, name: p.name, designation: p.designation, departmentId: p.departmentId });

export class FakeLeaveRepository implements LeaveRepository {
  people: Person[] = Object.values(PEOPLE);
  rows: LeaveRow[] = [];
  audit: (LeaveEffects['audit'] & { leaveId: string })[] = [];
  notifications: { recipientId: string; title: string; message: string }[] = [];
  private seq = 0;
  constructor(private now: () => Date) {}

  private find(id: string) {
    const p = this.people.find((x) => x.id === id);
    if (!p) throw new Error(`unknown employee ${id}`);
    return p;
  }

  private effects(leaveId: string, e: LeaveEffects) {
    this.audit.push({ ...e.audit, leaveId });
    for (const recipientId of Array.from(new Set(e.notify.recipientIds))) {
      this.notifications.push({ recipientId, title: e.notify.title, message: e.notify.message });
    }
  }

  /** Test helper: insert a request directly, bypassing business rules. */
  seed(employeeId: string, leaveType: string, startDate: string, endDate: string, status = 'PENDING', halfDayPortion: string | null = null) {
    const at = this.now();
    const row: LeaveRow = {
      id: `lv-${++this.seq}`,
      leaveNumber: `LV-2026-${String(this.seq).padStart(3, '0')}`,
      employee: summary(this.find(employeeId)),
      leaveType,
      halfDayPortion,
      startDate,
      endDate,
      totalDays: leaveType === 'HALF_DAY' ? 0.5 : Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86400000) + 1,
      reason: 'seeded',
      status,
      decidedBy: null,
      decidedAt: null,
      rejectionReason: null,
      createdAt: new Date(at.getTime() + this.seq),
      updatedAt: at,
    };
    this.rows.push(row);
    return row;
  }

  async getEmployee(id: string) {
    const p = this.people.find((x) => x.id === id);
    return p ? { ...p } : null;
  }

  async listForEmployee(employeeId: string, statuses?: string[], range?: { from: string; to: string }) {
    return this.rows.filter(
      (r) =>
        r.employee.id === employeeId &&
        (!statuses || statuses.includes(r.status)) &&
        (!range || (r.startDate <= range.to && r.endDate >= range.from)),
    );
  }

  async findById(id: string) {
    return this.rows.find((r) => r.id === id) ?? null;
  }

  private runGuard(employeeId: string, guard?: LeaveGuard) {
    guard?.check(this.rows.filter((r) => r.employee.id === employeeId && guard.statuses.includes(r.status)));
  }

  async create(data: NewLeave, effects: LeaveEffects, guard?: LeaveGuard) {
    this.runGuard(data.employeeId, guard);
    const row = this.seed(data.employeeId, data.leaveType, data.startDate, data.endDate, 'PENDING', data.halfDayPortion);
    row.totalDays = data.totalDays;
    row.reason = data.reason;
    this.effects(row.id, effects);
    return row;
  }

  async decide(id: string, decision: LeaveDecision, effects: LeaveEffects, guard?: LeaveGuard) {
    const row = this.rows.find((r) => r.id === id);
    if (!row || row.status !== 'PENDING') return null;
    this.runGuard(row.employee.id, guard);
    row.status = decision.status;
    row.decidedBy = decision.decidedById ? summary(this.find(decision.decidedById)) : null;
    row.decidedAt = decision.decidedAt ?? null;
    row.rejectionReason = decision.rejectionReason ?? null;
    row.updatedAt = this.now();
    this.effects(id, effects);
    return row;
  }

  async listInScope(scope: EmployeeScope, f: LeaveFilters, page: { cursor?: string; limit: number }) {
    const all = this.rows
      .filter((r) => employeeInScope(scope, this.find(r.employee.id)))
      .filter((r) => (!f.employeeId || r.employee.id === f.employeeId) && (!f.excludeEmployeeId || r.employee.id !== f.excludeEmployeeId))
      .filter((r) => (!f.status || r.status === f.status) && (!f.to || r.startDate <= f.to) && (!f.from || r.endDate >= f.from))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const start = page.cursor ? all.findIndex((r) => r.id === page.cursor) + 1 : 0;
    const rows = all.slice(start, start + page.limit);
    return { rows, nextCursor: start + page.limit < all.length ? rows[rows.length - 1].id : null };
  }

  async history(leaveId: string) {
    return this.audit
      .filter((a) => a.leaveId === leaveId)
      .map((a) => ({ action: a.action, actor: summary(this.find(a.actorId)), at: this.now(), details: a.details }));
  }

  async hrEmployeeIds() {
    return this.people.filter((p) => p.departmentCode === 'HR_ADMIN').map((p) => p.id);
  }
}

/** Deps with a controllable clock (default: 2026-12-04 10:30 IST). */
export function makeDeps(start = '2026-12-04T05:00:00.000Z') {
  let current = new Date(start);
  const now = () => new Date(current);
  const repo = new FakeLeaveRepository(now);
  const deps: LeaveDeps = { repo, now, policy: LEAVE_POLICY };
  return { deps, repo, clock: { set: (iso: string) => (current = new Date(iso)) } };
}
