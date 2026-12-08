import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { DEPARTMENT_MANAGE_PERMISSION, handleUpdateDepartment, updateDepartmentMetadata } from '@/lib/department-mutations';

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Milestone 8.1f-2: department metadata (name, description) — departments.manage at ORG. The id comes only from the route.
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  return handleUpdateDepartment(request, params.id, {
    authorize: () => requirePermission(DEPARTMENT_MANAGE_PERMISSION),
    update: (command) => updateDepartmentMetadata(prisma, command),
  });
}
