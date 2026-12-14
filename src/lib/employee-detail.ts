// Milestone 8.1c: GET /api/employees/[id] (core employee detail) on the 7C authorization core.
//
// Order: verified actor holding employees.view (401/403/503) -> id shape -> ONE database query that combines the id with
// the actor's scope (AND, never overwriting the scope) -> field allowlist. An invalid id, an unknown employee and an
// out-of-scope employee all produce the same 404, so existence is never disclosed. Email needs employees.manage over THAT
// record; the manager is returned only when independently accessible under employees.view. Nested resources governed by
// other permissions (tasks, reports, meetings, reporting history, subordinates, director assignees) are NOT returned.
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { AUTH_ERRORS } from './auth-core';
import { andWhere, scopeWhere, type ContextResult, type WhereFragment } from './authz-core';
import { isUuid } from './ids';
import { canSeeEmail, DIRECTORY_VIEW_PERMISSION, visibleManager, type DirectoryEntry } from './employee-directory';

/** Columns read for the detail view. departmentId and the manager's departmentId are used for decisions, never returned. */
export const DETAIL_SELECT = {
  id: true,
  employeeId: true,
  name: true,
  email: true,
  avatarUrl: true,
  designation: true,
  role: true, // legacy display label only (never used for authorization)
  status: true,
  joiningDate: true,
  departmentId: true,
  department: { select: { id: true, name: true } },
  reportingManager: { select: { id: true, name: true, designation: true, departmentId: true } },
} satisfies Prisma.EmployeeSelect;

export type DetailRow = Prisma.EmployeeGetPayload<{ select: typeof DETAIL_SELECT }>;

/** The directory entry plus the joining date (the only additional field the detail view needs). */
export type DetailEntry = DirectoryEntry & { joiningDate: string };

export const DETAIL_ERRORS = {
  notFound: 'Employee not found.',
  unavailable: 'The employee record is temporarily unavailable.',
} as const;

export interface DetailDeps {
  /** 7C: the verified actor, who must hold employees.view (requirePermission). */
  authorize: () => Promise<ContextResult>;
  /** Runs the single scoped lookup: `where` already contains both the id and the authorization scope. */
  find: (where: WhereFragment) => Promise<DetailRow | null>;
  /** Optional lifecycle audit rows, queried only after the employee's scoped lookup succeeds. */
  findLifecycleHistory?: (employeeId: string) => Promise<Array<{ action: string; details: string | null; createdAt: Date }>>;
}

const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const notFound = () => json({ error: DETAIL_ERRORS.notFound }, 404);

export function toDetailEntry(row: DetailRow, includeEmail: boolean, manager: DetailEntry['reportingManager']): DetailEntry {
  const entry: DetailEntry = {
    id: row.id,
    employeeId: row.employeeId,
    name: row.name,
    avatarUrl: row.avatarUrl,
    designation: row.designation,
    role: row.role,
    status: row.status,
    joiningDate: row.joiningDate.toISOString(),
    department: row.department ? { id: row.department.id, name: row.department.name } : null,
    reportingManager: manager,
  };
  if (includeEmail) entry.email = row.email;
  return entry;
}

/** GET /api/employees/[id] */
export async function handleEmployeeDetail(employeeId: string, deps: DetailDeps): Promise<NextResponse> {
  let auth: ContextResult;
  try {
    auth = await deps.authorize();
  } catch {
    return json({ error: AUTH_ERRORS.unavailable }, 503);
  }
  if (!auth.ok) return json({ error: auth.error }, auth.status);
  const { ctx } = auth;

  // Malformed ids never reach the database (a uuid column would throw) and look exactly like an unknown employee.
  if (!isUuid(employeeId)) return notFound();

  const scope = scopeWhere(ctx, DIRECTORY_VIEW_PERMISSION, { employee: ['id'], department: ['departmentId'] });
  if (!scope.ok) return json({ error: scope.error }, scope.status);

  let row: DetailRow | null;
  try {
    row = await deps.find(andWhere(scope.where, { id: employeeId }));
  } catch {
    return json({ error: DETAIL_ERRORS.unavailable }, 503);
  }
  if (!row || row.id !== employeeId) return notFound();

  const entry = toDetailEntry(row, canSeeEmail(ctx, row), visibleManager(ctx, row.reportingManager));
  if (!deps.findLifecycleHistory) return json(entry, 200);
  try {
    const lifecycleHistory = await deps.findLifecycleHistory(row.id);
    return json({ ...entry, lifecycleHistory: lifecycleHistory.map((item) => ({ action: item.action, details: item.details, createdAt: item.createdAt.toISOString() })) }, 200);
  } catch {
    return json({ ...entry, lifecycleHistory: [] }, 200);
  }
}
