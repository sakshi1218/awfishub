import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { DIRECTORY_SELECT, DIRECTORY_VIEW_PERMISSION, handleListEmployees } from '@/lib/employee-directory';

// Per-request identity and scope: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Milestone 8.1b: the directory is authorized by RBAC (employees.view) and scoped inside the database query.
export async function GET() {
  return handleListEmployees({
    authorize: () => requirePermission(DIRECTORY_VIEW_PERMISSION),
    list: (where) => prisma.employee.findMany({ where, select: DIRECTORY_SELECT, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
  });
}

// This application currently has no server-verified identity or session.
// Do not enable mutations based on client role state or request body values.
export async function POST() {
  return NextResponse.json({ error: 'Employee management requires an authenticated administrator session.' }, { status: 401 });
}

export async function PUT() {
  return NextResponse.json({ error: 'Employee management requires an authenticated administrator session.' }, { status: 401 });
}
