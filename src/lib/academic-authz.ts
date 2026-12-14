import { Prisma, type PrismaClient } from '@prisma/client';
import type { ActorContext } from './authz-core';

export type AcademicDb = PrismaClient | Prisma.TransactionClient;

export function academicScope(ctx: ActorContext, permission: string): 'ORG' | 'ASSIGNED_BATCHES' | null {
  if (!ctx.eligible) return null;
  if (ctx.isFounder && ctx.holdings.get(permission)?.has('ORG')) return 'ORG';
  if (ctx.roles.has('TRAINER') && ctx.holdings.get(permission)?.has('ASSIGNED_BATCHES')) return 'ASSIGNED_BATCHES';
  return null;
}

export async function assignedBatchIds(db: AcademicDb, employeeId: string): Promise<string[]> {
  const rows = await db.batchAssignment.findMany({
    where: {
      employeeId,
      assignmentType: 'TRAINER',
      activeSlot: true,
      revokedAt: null,
      batch: { status: { in: ['PLANNED', 'ACTIVE', 'COMPLETED'] } },
      employee: {
        status: 'ACTIVE', isDemo: false, identityVerifiedAt: { not: null },
        roleAssignments: { some: { activeSlot: true, revokedAt: null, validFrom: { lte: new Date() }, OR: [{ validTo: null }, { validTo: { gt: new Date() } }], role: { code: 'TRAINER', isActive: true } } },
      },
    },
    select: { batchId: true },
  });
  return rows.map((r) => r.batchId);
}

/** Request filters can only narrow a server-derived academic scope. */
export function narrowAcademicBatchIds(authorizedBatchIds: string[], requestedBatchId: string | null): string[] {
  const unique = Array.from(new Set(authorizedBatchIds));
  return requestedBatchId ? unique.includes(requestedBatchId) ? [requestedBatchId] : [] : unique;
}

/**
 * Resolve the target batch from stored assignment rows. Mutations lock both role and assignment rows
 * so a concurrent revocation waits or aborts before the academic write can commit.
 */
export async function assertAcademicBatch(
  db: AcademicDb,
  ctx: ActorContext,
  permission: string,
  batchId: string,
  lockForMutation = false,
): Promise<boolean> {
  const scope = academicScope(ctx, permission);
  if (!scope) return false;
  if (scope === 'ORG') return db.trainingBatch.findUnique({ where: { id: batchId }, select: { id: true } }).then(Boolean);
  if (!ctx.roles.has('TRAINER')) return false;

  const employeeRole = await db.employeeRole.findFirst({
    where: {
      employeeId: ctx.actorId, activeSlot: true, revokedAt: null,
      validFrom: { lte: new Date() }, OR: [{ validTo: null }, { validTo: { gt: new Date() } }],
      role: { code: 'TRAINER', isActive: true }, employee: { status: 'ACTIVE', isDemo: false, identityVerifiedAt: { not: null } },
    }, select: { id: true },
  });
  if (!employeeRole) return false;
  const assignment = await db.batchAssignment.findFirst({
    where: { batchId, employeeId: ctx.actorId, assignmentType: 'TRAINER', activeSlot: true, revokedAt: null },
    select: { id: true },
  });
  if (!assignment) return false;
  if (lockForMutation) {
    // Prisma tagged templates parameterize all values. The restricted runtime has UPDATE on EmployeeRole,
    // Employee and BatchAssignment but intentionally lacks UPDATE on Role. PostgreSQL requires UPDATE
    // privilege for FOR SHARE, so lock the revocable assignment and employee rows, not the read-only Role row.
    const roleLocks = await db.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT er."id" FROM public."EmployeeRole" er
      JOIN public."Role" r ON r."id"=er."roleId" JOIN public."Employee" e ON e."id"=er."employeeId"
      WHERE er."id"=${employeeRole.id}::uuid AND er."activeSlot" IS TRUE AND er."revokedAt" IS NULL
        AND er."validFrom"<=now() AND (er."validTo" IS NULL OR er."validTo">now())
        AND r."code"='TRAINER' AND r."isActive" AND e."status"='ACTIVE' AND NOT e."isDemo" AND e."identityVerifiedAt" IS NOT NULL
      FOR SHARE OF er, e`);
    const assignmentLocks = await db.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT "id" FROM public."BatchAssignment"
      WHERE "id"=${assignment.id}::uuid AND "activeSlot" IS TRUE AND "revokedAt" IS NULL FOR SHARE`);
    if (!roleLocks.length || !assignmentLocks.length) return false;
  }
  return true;
}

export function hasAcademicOrg(ctx: ActorContext, permission: string): boolean {
  return academicScope(ctx, permission) === 'ORG';
}

export function indiaDayBounds(now = new Date()): { start: Date; end: Date } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const value = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const start = new Date(`${value.year}-${value.month}-${value.day}T00:00:00+05:30`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}
