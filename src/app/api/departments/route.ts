import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { DEPARTMENT_VIEW_PERMISSION, departmentSelect, handleListDepartments } from '@/lib/department-directory';
import { createDepartment, DEPARTMENT_MANAGE_PERMISSION, handleCreateDepartment } from '@/lib/department-mutations';

// Per-request identity and scope: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Milestone 8.1d: department list authorized by RBAC (departments.view) and scoped inside the database query.
export async function GET() {
  return handleListDepartments({
    authorize: () => requirePermission(DEPARTMENT_VIEW_PERMISSION),
    list: (where, memberWhere) =>
      prisma.department.findMany({ where, select: departmentSelect(memberWhere), orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
  });
}

// Milestone 8.1f-1: creation (departments.manage at ORG). Editing, head assignment and activation are the separate
// PATCH routes under /api/departments/[id] (8.1f-2..4); PUT here stays locked below.
export async function POST(request: Request) {
  return handleCreateDepartment(request, {
    authorize: () => requirePermission(DEPARTMENT_MANAGE_PERMISSION),
    create: (command) => createDepartment(prisma, command),
  });
}

export async function PUT() {
  return NextResponse.json({ error: 'This action requires an authenticated session.' }, { status: 401 });
}
