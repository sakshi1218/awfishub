/**
 * TEST-ONLY in-memory attendance repository and fixtures.
 * Not imported by application code. Not a database integration.
 */
import type { Actor } from '@/server/common/actor';
import { employeeInScope } from '@/server/common/access';
import { ATTENDANCE_POLICY, type AttendancePolicy } from './policy';
import { DuplicateAttendanceError, type AttendanceRepository, type AttendanceRow, type ScopedEmployee } from './repository';
import type { AttendanceDeps } from './service';

type Fixture = ScopedEmployee & { role: string; departmentCode: string | null };

const person = (
  id: string,
  role: string,
  departmentId: string | null,
  departmentCode: string | null,
  reportingManagerId: string | null = null,
): Fixture => ({
  id,
  employeeNumber: id.toUpperCase(),
  name: `Test ${id}`,
  designation: role,
  departmentId,
  status: 'ACTIVE',
  reportingManagerId,
  reportingDirectorId: null,
  role,
  departmentCode,
});

export const PEOPLE = {
  founder: person('founder', 'FOUNDER', null, null),
  hr: person('hr', 'EMPLOYEE', 'd-hr', 'HR_ADMIN'),
  manager: person('manager', 'MANAGER', 'd-sales', 'SALES_BD'),
  salesRep: person('sales-rep', 'EMPLOYEE', 'd-sales', 'SALES_BD', 'manager'),
  engineer: person('engineer', 'EMPLOYEE', 'd-tech', 'TECH_DEV'),
};

export function actorOf(p: Fixture): Actor {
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

export class FakeAttendanceRepository implements AttendanceRepository {
  employees: Fixture[] = Object.values(PEOPLE);
  rows: AttendanceRow[] = [];
  approvedLeave: { employeeId: string; from: string; to: string }[] = [];
  workHours = new Map<string, number>();
  private seq = 0;

  private summary(id: string) {
    const e = this.employees.find((x) => x.id === id);
    if (!e) throw new Error(`unknown employee ${id}`);
    return { id: e.id, employeeNumber: e.employeeNumber, name: e.name, designation: e.designation, departmentId: e.departmentId };
  }

  /** Test helper: insert an attendance row directly. */
  seed(employeeId: string, workDate: string, checkInAt: string | null, checkOutAt: string | null, status = 'PRESENT') {
    const row: AttendanceRow = {
      id: `att-${++this.seq}`,
      employeeId,
      workDate,
      checkInAt: checkInAt ? new Date(checkInAt) : null,
      checkOutAt: checkOutAt ? new Date(checkOutAt) : null,
      status,
      location: null,
      employee: this.summary(employeeId),
    };
    this.rows.push(row);
    return row;
  }

  async findForDay(employeeId: string, workDate: string) {
    return this.rows.find((r) => r.employeeId === employeeId && r.workDate === workDate) ?? null;
  }

  async createCheckIn(input: { employeeId: string; workDate: string; checkInAt: Date; status: string; location?: string }) {
    if (await this.findForDay(input.employeeId, input.workDate)) throw new DuplicateAttendanceError();
    const row = this.seed(input.employeeId, input.workDate, input.checkInAt.toISOString(), null, input.status);
    row.location = input.location ?? 'Headquarters / MindLyft Campus';
    return row;
  }

  async closeCheckOut(id: string, checkOutAt: Date, workHours: number) {
    const row = this.rows.find((r) => r.id === id);
    if (!row || row.checkOutAt) return null;
    row.checkOutAt = checkOutAt;
    this.workHours.set(id, workHours);
    return row;
  }

  async listForEmployee(employeeId: string, from: string, to: string) {
    return this.rows
      .filter((r) => r.employeeId === employeeId && r.workDate >= from && r.workDate <= to)
      .sort((a, b) => b.workDate.localeCompare(a.workDate));
  }

  async findEmployee(employeeId: string) {
    const e = this.employees.find((x) => x.id === employeeId);
    return e ? { ...e } : null;
  }

  async listActiveEmployees(scope: Parameters<AttendanceRepository['listActiveEmployees']>[0], departmentId?: string) {
    return this.employees
      .filter((e) => e.status === 'ACTIVE' && employeeInScope(scope, e) && (!departmentId || e.departmentId === departmentId))
      .map((e) => this.summary(e.id));
  }

  async listForDay(employeeIds: string[], workDate: string) {
    return this.rows.filter((r) => employeeIds.includes(r.employeeId) && r.workDate === workDate);
  }

  async employeesOnApprovedLeave(employeeIds: string[], workDate: string) {
    return new Set(
      this.approvedLeave
        .filter((l) => employeeIds.includes(l.employeeId) && l.from <= workDate && l.to >= workDate)
        .map((l) => l.employeeId),
    );
  }
}

/** Deps with a controllable clock. `clock.set('2026-12-04T03:30:00Z')` moves time. */
export function makeDeps(start = '2026-12-04T03:30:00.000Z', policy: Partial<AttendancePolicy> = {}) {
  let current = new Date(start);
  const repo = new FakeAttendanceRepository();
  const deps: AttendanceDeps = { repo, now: () => new Date(current), policy: { ...ATTENDANCE_POLICY, ...policy } };
  const clock = { set: (iso: string) => (current = new Date(iso)) };
  return { deps, repo, clock };
}
