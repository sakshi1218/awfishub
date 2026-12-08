import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { resolveCurrentEmployee } from '@/lib/auth';
import { loadActorData } from '@/lib/authz-data';
import { handleCurrentIdentity } from '@/lib/current-identity';

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Phase 8.3: the signed-in user's real identity and RBAC capabilities (from the verified session only).
export async function GET() {
  return handleCurrentIdentity({
    resolve: resolveCurrentEmployee,
    loadActorData: (employeeId) =>
      prisma.$transaction((tx) => loadActorData(tx, employeeId), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }),
    log: (label, errorName) => console.error(`[AWFIS HUB] /api/me ${label}: ${errorName}`),
  });
}
