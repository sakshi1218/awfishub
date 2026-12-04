import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import type { EmployeeScope } from '@/server/common/access';
import { employeeScopeWhere, employeeSummarySelect, toEmployeeSummary, type EmployeeSummary } from '@/server/common/employee';
import { HR_DEPARTMENT_CODE } from '@/server/common/access';
import { dateFromDb, dateToDb, localDate } from '@/server/common/time';

export type LeaveRow = {
  id: string;
  leaveNumber: string;
  employee: EmployeeSummary;
  leaveType: string; // PAID | UNPAID | HALF_DAY | WEEKLY_OFF, or a legacy value (CASUAL, SICK, …)
  halfDayPortion: string | null;
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string;
  status: string;
  decidedBy: EmployeeSummary | null;
  decidedAt: Date | null;
  rejectionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type LeaveEmployee = EmployeeSummary & {
  role: string;
  status: string;
  joiningDate: string | null;
  reportingManagerId: string | null;
  reportingDirectorId: string | null;
};

export type NewLeave = Pick<LeaveRow, 'leaveType' | 'halfDayPortion' | 'startDate' | 'endDate' | 'totalDays' | 'reason'> & {
  employeeId: string;
};

export type LeaveDecision = {
  status: 'APPROVED' | 'REJECTED' | 'CANCELLED';
  decidedById?: string;
  decidedAt?: Date;
  rejectionReason?: string;
};

/** Written in the same transaction as the leave change (approval history + notifications). */
export type LeaveEffects = {
  audit: { actorId: string; action: 'CREATE' | 'CANCEL' | 'APPROVE' | 'REJECT'; details: Record<string, unknown> };
  notify: { recipientIds: string[]; title: string; message: string };
};

export type LeaveFilters = { employeeId?: string; status?: string; from?: string; to?: string; excludeEmployeeId?: string };

/**
 * Business check re-run INSIDE the write transaction, on the employee's requests
 * with the given statuses, so two simultaneous requests cannot both pass it
 * (e.g. a double-clicked "Apply" creating overlapping requests). Throw to abort.
 */
export type LeaveGuard = { statuses: string[]; check: (rows: LeaveRow[]) => void };

export type HistoryEntry = { action: string; actor: EmployeeSummary | null; at: Date; details: Record<string, unknown> | null };

export interface LeaveRepository {
  getEmployee(id: string): Promise<LeaveEmployee | null>;
  /** The employee's requests, optionally filtered by status and overlapping a date range. */
  listForEmployee(employeeId: string, statuses?: string[], range?: { from: string; to: string }): Promise<LeaveRow[]>;
  findById(id: string): Promise<LeaveRow | null>;
  create(data: NewLeave, effects: LeaveEffects, guard?: LeaveGuard): Promise<LeaveRow>;
  /** Moves a PENDING request to a final status; returns null if it was no longer PENDING. */
  decide(id: string, decision: LeaveDecision, effects: LeaveEffects, guard?: LeaveGuard): Promise<LeaveRow | null>;
  listInScope(
    scope: EmployeeScope,
    filters: LeaveFilters,
    page: { cursor?: string; limit: number },
  ): Promise<{ rows: LeaveRow[]; nextCursor: string | null }>;
  history(leaveId: string): Promise<HistoryEntry[]>;
  hrEmployeeIds(): Promise<string[]>;
}

// ---------------------------------------------------------------------------
// TEMPORARY STORAGE MAPPING (no schema change): LeaveRequest has no column for
// the half-day portion, so a half day is stored in the existing `leaveType`
// text column as HALF_DAY_FIRST_HALF / HALF_DAY_SECOND_HALF. Only this file
// knows about it. Replace with a `halfDayPortion` column when Member 1 adds it.
// ---------------------------------------------------------------------------
const encodeType = (leaveType: string, portion: string | null) =>
  leaveType === 'HALF_DAY' && portion ? `HALF_DAY_${portion}` : leaveType;

function decodeType(stored: string) {
  if (stored.startsWith('HALF_DAY_')) return { leaveType: 'HALF_DAY', halfDayPortion: stored.slice('HALF_DAY_'.length) };
  return { leaveType: stored, halfDayPortion: null };
}

const leaveSelect = {
  id: true,
  leaveNumber: true,
  leaveType: true,
  startDate: true,
  endDate: true,
  totalDays: true,
  reason: true,
  status: true,
  approvedAt: true,
  rejectionReason: true,
  createdAt: true,
  updatedAt: true,
  employee: { select: employeeSummarySelect },
  approvedBy: { select: employeeSummarySelect },
} satisfies Prisma.LeaveRequestSelect;

type LeaveRecord = Prisma.LeaveRequestGetPayload<{ select: typeof leaveSelect }>;

const toRow = (r: LeaveRecord): LeaveRow => ({
  id: r.id,
  leaveNumber: r.leaveNumber,
  employee: toEmployeeSummary(r.employee),
  ...decodeType(r.leaveType),
  startDate: dateFromDb(r.startDate),
  endDate: dateFromDb(r.endDate),
  totalDays: r.totalDays,
  reason: r.reason,
  status: r.status,
  decidedBy: r.approvedBy ? toEmployeeSummary(r.approvedBy) : null,
  decidedAt: r.approvedAt,
  rejectionReason: r.rejectionReason,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

async function writeEffects(tx: Prisma.TransactionClient, leaveId: string, effects: LeaveEffects) {
  await tx.auditLog.create({
    data: {
      userId: effects.audit.actorId,
      action: effects.audit.action,
      entity: 'LeaveRequest',
      entityId: leaveId,
      details: JSON.stringify(effects.audit.details),
      ipAddress: null,
    },
  });
  const recipients = Array.from(new Set(effects.notify.recipientIds));
  if (recipients.length) {
    await tx.notification.createMany({
      data: recipients.map((recipientId) => ({
        recipientId,
        title: effects.notify.title,
        message: effects.notify.message,
        type: 'LEAVE',
        linkUrl: '/leave',
      })),
    });
  }
}

/** Next "LV-YYYY-NNN" number. Collisions (two requests at once) are retried by the caller. */
async function nextLeaveNumber(tx: Prisma.TransactionClient, year: string) {
  const prefix = `LV-${year}-`;
  const existing = await tx.leaveRequest.findMany({ where: { leaveNumber: { startsWith: prefix } }, select: { leaveNumber: true } });
  const max = existing.reduce((m, r) => Math.max(m, Number(r.leaveNumber.slice(prefix.length)) || 0), 0);
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

/**
 * Runs a write as a SERIALIZABLE transaction (SQLite always is; PostgreSQL aborts one of two
 * conflicting transactions with P2034). Retries write conflicts and leave-number collisions (P2002).
 */
async function writeTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      const retryable = error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2002' || error.code === 'P2034');
      if (!retryable || attempt >= 4) throw error;
    }
  }
}

async function runGuard(tx: Prisma.TransactionClient, employeeId: string, guard?: LeaveGuard) {
  if (!guard) return;
  const rows = await tx.leaveRequest.findMany({ where: { employeeId, status: { in: guard.statuses } }, select: leaveSelect });
  guard.check(rows.map(toRow));
}

function filtersWhere(scope: EmployeeScope, f: LeaveFilters): Prisma.LeaveRequestWhereInput {
  return {
    employee: employeeScopeWhere(scope),
    ...(f.employeeId ? { employeeId: f.employeeId } : {}),
    ...(f.excludeEmployeeId ? { NOT: { employeeId: f.excludeEmployeeId } } : {}),
    ...(f.status ? { status: f.status } : {}),
    ...(f.to ? { startDate: { lte: dateToDb(f.to) } } : {}),
    ...(f.from ? { endDate: { gte: dateToDb(f.from) } } : {}),
  };
}

export const prismaLeaveRepository: LeaveRepository = {
  async getEmployee(id) {
    const e = await prisma.employee.findUnique({
      where: { id },
      select: { ...employeeSummarySelect, role: true, status: true, joiningDate: true, reportingManagerId: true, reportingDirectorId: true },
    });
    if (!e) return null;
    return {
      ...toEmployeeSummary(e),
      role: e.role,
      status: e.status,
      joiningDate: localDate(e.joiningDate),
      reportingManagerId: e.reportingManagerId,
      reportingDirectorId: e.reportingDirectorId,
    };
  },

  async listForEmployee(employeeId, statuses, range) {
    const rows = await prisma.leaveRequest.findMany({
      where: {
        employeeId,
        ...(statuses ? { status: { in: statuses } } : {}),
        ...(range ? { startDate: { lte: dateToDb(range.to) }, endDate: { gte: dateToDb(range.from) } } : {}),
      },
      select: leaveSelect,
      orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(toRow);
  },

  async findById(id) {
    const r = await prisma.leaveRequest.findUnique({ where: { id }, select: leaveSelect });
    return r ? toRow(r) : null;
  },

  async create(data, effects, guard) {
    const year = localDate(new Date()).slice(0, 4);
    return writeTransaction(async (tx) => {
      await runGuard(tx, data.employeeId, guard);
      const created = await tx.leaveRequest.create({
        data: {
          leaveNumber: await nextLeaveNumber(tx, year),
          employeeId: data.employeeId,
          leaveType: encodeType(data.leaveType, data.halfDayPortion),
          startDate: dateToDb(data.startDate),
          endDate: dateToDb(data.endDate),
          totalDays: data.totalDays,
          reason: data.reason,
          status: 'PENDING',
        },
        select: leaveSelect,
      });
      await writeEffects(tx, created.id, effects);
      return toRow(created);
    });
  },

  async decide(id, decision, effects, guard) {
    return writeTransaction(async (tx) => {
      if (guard) {
        const current = await tx.leaveRequest.findUnique({ where: { id }, select: { employeeId: true } });
        if (!current) return null;
        await runGuard(tx, current.employeeId, guard);
      }
      // Conditional update: only a still-PENDING request can change (race-safe).
      const { count } = await tx.leaveRequest.updateMany({
        where: { id, status: 'PENDING' },
        data: {
          status: decision.status,
          approvedById: decision.decidedById ?? null,
          approvedAt: decision.decidedAt ?? null,
          rejectionReason: decision.rejectionReason ?? null,
        },
      });
      if (count === 0) return null;
      await writeEffects(tx, id, effects);
      return toRow(await tx.leaveRequest.findUniqueOrThrow({ where: { id }, select: leaveSelect }));
    });
  },

  async listInScope(scope, filters, page) {
    const rows = await prisma.leaveRequest.findMany({
      where: filtersWhere(scope, filters),
      select: leaveSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      ...(page.cursor ? { cursor: { id: page.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > page.limit;
    const pageRows = rows.slice(0, page.limit);
    return { rows: pageRows.map(toRow), nextCursor: hasMore ? pageRows[pageRows.length - 1].id : null };
  },

  async history(leaveId) {
    const entries = await prisma.auditLog.findMany({
      where: { entity: 'LeaveRequest', entityId: leaveId },
      select: { action: true, details: true, createdAt: true, user: { select: employeeSummarySelect } },
      orderBy: { createdAt: 'asc' },
    });
    return entries.map((e) => {
      let details: Record<string, unknown> | null = null;
      try {
        details = e.details ? (JSON.parse(e.details) as Record<string, unknown>) : null;
      } catch {
        details = null;
      }
      return { action: e.action, actor: e.user ? toEmployeeSummary(e.user) : null, at: e.createdAt, details };
    });
  },

  async hrEmployeeIds() {
    const rows = await prisma.employee.findMany({
      where: { status: 'ACTIVE', department: { code: HR_DEPARTMENT_CODE } },
      select: { id: true },
      take: 20,
    });
    return rows.map((r) => r.id);
  },
};
