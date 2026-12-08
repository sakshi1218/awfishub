import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { EMPLOYEE_MANAGE_PERMISSION, handleReactivateEmployee, reactivateEmployee } from '@/lib/employee-mutations';

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Milestone 8.1h: reactivation (INACTIVE -> ACTIVE only). Restores nothing else.
export async function POST(request: Request, { params }: { params: { id: string } }) {
  return handleReactivateEmployee(request, params.id, {
    authorize: () => requirePermission(EMPLOYEE_MANAGE_PERMISSION),
    reactivate: (command) => reactivateEmployee(prisma, command),
  });
}
