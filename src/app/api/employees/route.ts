import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { DIRECTORY_SELECT, DIRECTORY_VIEW_PERMISSION, handleListEmployees } from '@/lib/employee-directory';
import { createEmployee, handleCreateEmployee } from '@/lib/employee-creation';

// Per-request identity and scope: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Milestone 8.1b: the directory is authorized by RBAC (employees.view) and scoped inside the database query.
export async function GET() {
  return handleListEmployees({
    authorize: () => requirePermission(DIRECTORY_VIEW_PERMISSION),
    list: (where) => prisma.employee.findMany({ where, select: DIRECTORY_SELECT, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
  });
}

// Numbering is assigned within the transaction using the restricted runtime connection's sequence privilege.
export async function POST(request: Request) {
  return handleCreateEmployee(request, {
    authorize: () => requirePermission('employees.manage'),
    create: (command) => createEmployee(prisma, command),
  });
}

export async function PUT() {
  return NextResponse.json({ error: 'Employee management requires an authenticated administrator session.' }, { status: 401 });
}
