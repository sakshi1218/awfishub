import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { HIERARCHY_PERMISSION, HIERARCHY_SELECT, handleHierarchy } from '@/lib/hierarchy-directory';

// Per-request identity and scope: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Milestone 8.1e: the reporting hierarchy is authorized by RBAC (hierarchy.view) at exactly the scope granted, and the
// scope is applied inside the database query. The legacy Employee.role is not used.
export async function GET() {
  return handleHierarchy({
    authorize: () => requirePermission(HIERARCHY_PERMISSION),
    list: (where) => prisma.employee.findMany({ where, select: HIERARCHY_SELECT, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
  });
}
