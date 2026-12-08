import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { deactivateEmployee, EMPLOYEE_MANAGE_PERMISSION, handleDeactivateEmployee } from '@/lib/employee-mutations';

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Milestone 8.1h: deactivation (status INACTIVE; never a delete). Clears any department-head assignment of the employee.
export async function POST(request: Request, { params }: { params: { id: string } }) {
  return handleDeactivateEmployee(request, params.id, {
    authorize: () => requirePermission(EMPLOYEE_MANAGE_PERMISSION),
    deactivate: (command) => deactivateEmployee(prisma, command),
  });
}
