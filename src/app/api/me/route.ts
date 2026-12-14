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
    loadActorData: (employeeId) => loadActorData(prisma, employeeId),
    loadProfile: (employeeId) => prisma.employee.findUnique({
      where: { id: employeeId },
      select: {
        email: true,
        phone: true,
        joiningDate: true,
        identityVerifiedAt: true,
        reportingManager: { select: { name: true } },
      },
    }),
    log: (label, errorName) => console.error(`[AWFIS HUB] /api/me ${label}: ${errorName}`),
  });
}
