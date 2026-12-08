import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { EMPLOYEE_MANAGE_PERMISSION, handleTransferEmployee, transferEmployee } from '@/lib/employee-mutations';

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Milestone 8.1g: department transfer (employees.manage over the employee AND the destination department).
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  return handleTransferEmployee(request, params.id, {
    authorize: () => requirePermission(EMPLOYEE_MANAGE_PERMISSION),
    transfer: (command) => transferEmployee(prisma, command),
  });
}
