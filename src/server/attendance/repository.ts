import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import type { EmployeeScope } from '@/server/common/access';

/** Safe employee projection. Never return full Employee rows (they contain a password column). */
export type EmployeeSummary = {
  id: string;
  employeeNumber: string;
  name: string;
  designation: string;
  departmentId: string | null;
};

export type ScopedEmployee = EmployeeSummary & {
  status: string;
  reportingManagerId: string | null;
  reportingDirectorId: string | null;
};

export type AttendanceRow = {
  id: string;
  employeeId: string;
  workDate: string;
  checkInAt: Date | null;
  checkOutAt: Date | null;
  status: string;
  location: string | null;
  employee: EmployeeSummary;
};

/** Thrown by createCheckIn when the employee already has a record for that day. */
export class DuplicateAttendanceError extends Error {}

export interface AttendanceRepository {
  findForDay(employeeId: string, workDate: string): Promise<AttendanceRow | null>;
  createCheckIn(input: { employeeId: string; workDate: string; checkInAt: Date; status: string; location?: string }): Promise<AttendanceRow>;
  /** Sets check-out only if it is still empty; returns null if it was already set. */
  closeCheckOut(id: string, checkOutAt: Date, workHours: number): Promise<AttendanceRow | null>;
  listForEmployee(employeeId: string, from: string, to: string): Promise<AttendanceRow[]>;
  findEmployee(employeeId: string): Promise<ScopedEmployee | null>;
  listActiveEmployees(scope: EmployeeScope, departmentId?: string): Promise<EmployeeSummary[]>;
  listForDay(employeeIds: string[], workDate: string): Promise<AttendanceRow[]>;
  employeesOnApprovedLeave(employeeIds: string[], workDate: string): Promise<Set<string>>;
}

const employeeSelect = {
  id: true,
  employeeId: true,
  name: true,
  designation: true,
  departmentId: true,
} satisfies Prisma.EmployeeSelect;

const attendanceSelect = {
  id: true,
  employeeId: true,
  date: true,
  checkInTime: true,
  checkOutTime: true,
  status: true,
  location: true,
  employee: { select: employeeSelect },
} satisfies Prisma.AttendanceSelect;

type EmployeeRecord = Prisma.EmployeeGetPayload<{ select: typeof employeeSelect }>;
type AttendanceRecord = Prisma.AttendanceGetPayload<{ select: typeof attendanceSelect }>;

const toSummary = (e: EmployeeRecord): EmployeeSummary => ({
  id: e.id,
  employeeNumber: e.employeeId,
  name: e.name,
  designation: e.designation,
  departmentId: e.departmentId,
});

const toRow = (r: AttendanceRecord): AttendanceRow => ({
  id: r.id,
  employeeId: r.employeeId,
  workDate: r.date,
  checkInAt: r.checkInTime,
  checkOutAt: r.checkOutTime,
  status: r.status,
  location: r.location,
  employee: toSummary(r.employee),
});

function scopeWhere(scope: EmployeeScope): Prisma.EmployeeWhereInput {
  if (scope.kind === 'ALL') return {};
  const or: Prisma.EmployeeWhereInput[] = [{ id: scope.actorId }];
  if (scope.departmentIds.length) or.push({ departmentId: { in: scope.departmentIds } });
  if (scope.reportsToId) {
    or.push({ reportingManagerId: scope.reportsToId }, { reportingDirectorId: scope.reportsToId });
  }
  return { OR: or };
}

export const prismaAttendanceRepository: AttendanceRepository = {
  async findForDay(employeeId, workDate) {
    const r = await prisma.attendance.findUnique({
      where: { employeeId_date: { employeeId, date: workDate } },
      select: attendanceSelect,
    });
    return r ? toRow(r) : null;
  },

  async createCheckIn({ employeeId, workDate, checkInAt, status, location }) {
    try {
      const r = await prisma.attendance.create({
        data: {
          employeeId,
          date: workDate,
          checkInTime: checkInAt,
          status,
          workHours: null, // the column defaults to 8.5; hours are only known at check-out
          ...(location ? { location } : {}),
        },
        select: attendanceSelect,
      });
      return toRow(r);
    } catch (error) {
      // Unique (employeeId, date) violation: two check-ins raced, or one already exists.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new DuplicateAttendanceError();
      }
      throw error;
    }
  },

  async closeCheckOut(id, checkOutAt, workHours) {
    // Conditional update: only succeeds while checkOutTime is still empty (race-safe).
    const { count } = await prisma.attendance.updateMany({
      where: { id, checkOutTime: null },
      data: { checkOutTime: checkOutAt, workHours },
    });
    if (count === 0) return null;
    const r = await prisma.attendance.findUniqueOrThrow({ where: { id }, select: attendanceSelect });
    return toRow(r);
  },

  async listForEmployee(employeeId, from, to) {
    const rows = await prisma.attendance.findMany({
      where: { employeeId, date: { gte: from, lte: to } },
      select: attendanceSelect,
      orderBy: { date: 'desc' },
    });
    return rows.map(toRow);
  },

  async findEmployee(employeeId) {
    const e = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: { ...employeeSelect, status: true, reportingManagerId: true, reportingDirectorId: true },
    });
    if (!e) return null;
    return { ...toSummary(e), status: e.status, reportingManagerId: e.reportingManagerId, reportingDirectorId: e.reportingDirectorId };
  },

  async listActiveEmployees(scope, departmentId) {
    const rows = await prisma.employee.findMany({
      where: { AND: [scopeWhere(scope), { status: 'ACTIVE' }, departmentId ? { departmentId } : {}] },
      select: employeeSelect,
      orderBy: { name: 'asc' },
      take: 500,
    });
    return rows.map(toSummary);
  },

  async listForDay(employeeIds, workDate) {
    if (!employeeIds.length) return [];
    const rows = await prisma.attendance.findMany({
      where: { employeeId: { in: employeeIds }, date: workDate },
      select: attendanceSelect,
    });
    return rows.map(toRow);
  },

  async employeesOnApprovedLeave(employeeIds, workDate) {
    if (!employeeIds.length) return new Set();
    // Leave dates are stored as UTC midnight of the calendar date (existing convention).
    const dayStart = new Date(`${workDate}T00:00:00.000Z`);
    const dayEnd = new Date(`${workDate}T23:59:59.999Z`);
    const rows = await prisma.leaveRequest.findMany({
      where: { employeeId: { in: employeeIds }, status: 'APPROVED', startDate: { lte: dayEnd }, endDate: { gte: dayStart } },
      select: { employeeId: true },
    });
    return new Set(rows.map((r) => r.employeeId));
  },
};
