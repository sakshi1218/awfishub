import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { handleListHrOnboarding, hrOnboardingSelect, HR_ONBOARDING_VIEW_PERMISSION, type HrOnboardingRow } from '@/lib/hr-onboarding';
import type { Prisma } from '@prisma/client';
import { cleanupExpiredInvitationPayloads, isHrInvitationDeliveryReady } from '@/lib/hr-invitation-delivery';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handleListHrOnboarding(request, {
    authorize: () => requirePermission(HR_ONBOARDING_VIEW_PERMISSION),
    list: (where, skip, take) => prisma.employee.findMany({
      where: where as Prisma.EmployeeWhereInput,
      select: hrOnboardingSelect(),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    }) as unknown as Promise<HrOnboardingRow[]>,
    count: (where) => prisma.employee.count({ where: where as Prisma.EmployeeWhereInput }),
    deliveryReady: isHrInvitationDeliveryReady,
    cleanupExpired: () => cleanupExpiredInvitationPayloads(prisma),
  });
}
