import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { DEPARTMENT_MANAGE_PERMISSION, handleSetDepartmentHead, setDepartmentHead } from '@/lib/department-mutations';

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Milestone 8.1f-3: assign (an ACTIVE member the actor may see) or clear (explicit null) the department head.
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  return handleSetDepartmentHead(request, params.id, {
    authorize: () => requirePermission(DEPARTMENT_MANAGE_PERMISSION),
    setHead: (command) => setDepartmentHead(prisma, command),
  });
}
