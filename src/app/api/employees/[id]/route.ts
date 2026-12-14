import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { DETAIL_SELECT, handleEmployeeDetail } from '@/lib/employee-detail';
import { DIRECTORY_VIEW_PERMISSION } from '@/lib/employee-directory';
import { EMPLOYEE_MANAGE_PERMISSION, handleUpdateEmployeeProfile, updateEmployeeProfile } from '@/lib/employee-mutations';

// Per-request identity and scope: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Milestone 8.1c: core employee detail only, authorized by RBAC (employees.view) and scoped inside the query.
// Tasks, daily reports, meetings, reporting history and subordinate lists are NOT returned: their own permissions apply.
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  return handleEmployeeDetail(params.id, {
    authorize: () => requirePermission(DIRECTORY_VIEW_PERMISSION),
    find: (where) => prisma.employee.findFirst({ where, select: DETAIL_SELECT }),
    findLifecycleHistory: (employeeId) => prisma.auditLog.findMany({
      where: { entity: 'Employee', entityId: employeeId, action: { in: ['EMPLOYEE_TRANSFER', 'EMPLOYEE_DEACTIVATE', 'EMPLOYEE_REACTIVATE'] } },
      select: { action: true, details: true, createdAt: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 25,
    }),
  });
}

// Deletion stays locked: employees are deactivated, never deleted.
export async function DELETE() {
  return NextResponse.json({ error: 'Employee management requires an authenticated administrator session.' }, { status: 401 });
}

// Milestone 8.1i: administrative profile update (name, designation, phone, avatarUrl, joiningDate only).
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  return handleUpdateEmployeeProfile(request, params.id, {
    authorize: () => requirePermission(EMPLOYEE_MANAGE_PERMISSION),
    update: (command) => updateEmployeeProfile(prisma, command),
  });
}
