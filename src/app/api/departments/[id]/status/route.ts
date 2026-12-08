import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { DEPARTMENT_MANAGE_PERMISSION, handleSetDepartmentStatus, setDepartmentStatus } from '@/lib/department-mutations';

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Milestone 8.1f-4: deactivate (refused while ACTIVE employees remain) or reactivate. Only isActive changes.
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  return handleSetDepartmentStatus(request, params.id, {
    authorize: () => requirePermission(DEPARTMENT_MANAGE_PERMISSION),
    setStatus: (command) => setDepartmentStatus(prisma, command),
  });
}
