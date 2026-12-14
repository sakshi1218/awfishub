// Milestone 8.1b: GET /api/employees (employee directory) on the 7C authorization core.
//
// - The actor and their RBAC scope come only from the verified session (requirePermission('employees.view')).
// - The record filter is built by scopeWhere and applied INSIDE the database query: ORG sees everyone; REPORTING_TREE,
//   DIRECT_REPORTS and OWN see explicit id lists; a department grant reaches exactly that department. Department
//   membership alone grants nothing. Nothing is fetched and then filtered in application code.
// - Explicit field allowlist: no password hash, Auth user id, demo/verification flags, tokens or nested records that
//   other permissions govern (tasks, reports, meetings). Email only where the actor holds employees.manage for that
//   record. Responses are never cached; errors are fixed messages.
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { AUTH_ERRORS } from './auth-core';
import { canAccessRecord, scopeWhere, type ActorContext, type ContextResult, type WhereFragment } from './authz-core';

export const DIRECTORY_VIEW_PERMISSION = 'employees.view';
export const DIRECTORY_EMAIL_PERMISSION = 'employees.manage';

/** Database columns read for the directory (departmentId is used only for the email decision and not returned). */
export const DIRECTORY_SELECT = {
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
  // departmentId is read only to decide whether the manager is independently visible; it is never returned.
  reportingManager: { select: { id: true, name: true, designation: true, departmentId: true } },
} satisfies Prisma.EmployeeSelect;

export type DirectoryRow = Prisma.EmployeeGetPayload<{ select: typeof DIRECTORY_SELECT }>;

/** Email and joining date are present only where the actor holds employees.manage for that record. */
export type DirectoryEntry = {
  id: string;
  employeeId: string;
  name: string;
  email?: string;
  avatarUrl: string | null;
  designation: string;
  role: string;
  status: string;
  joiningDate?: string;
  department: { id: string; name: string } | null;
  reportingManager: { id: string; name: string; designation: string } | null;
};

export const DIRECTORY_ERRORS = { unavailable: 'The employee directory is temporarily unavailable.' } as const;

export interface DirectoryDeps {
  /** 7C: the verified actor, who must hold employees.view (requirePermission). */
  authorize: () => Promise<ContextResult>;
  /** Runs the scoped query: `where` is the authorization filter and must be applied as given. */
  list: (where: WhereFragment) => Promise<DirectoryRow[]>;
}

const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** A related employee (manager) as the database returns it. */
export type RelatedEmployee = { id: string; name: string; designation: string; departmentId: string | null };

/** Email of a record: only where the actor holds employees.manage covering that specific record. */
export function canSeeEmail(ctx: ActorContext, record: { id: string; departmentId: string | null }): boolean {
  return (
    canAccessRecord(ctx, DIRECTORY_EMAIL_PERMISSION, { employeeIds: [record.id], departmentIds: record.departmentId ? [record.departmentId] : [] }) === 'allow'
  );
}

/**
 * The manager of a visible employee, returned ONLY when that manager is independently accessible under the actor's own
 * employees.view scope (never inferred from access to the employee). Otherwise null.
 */
export function visibleManager(ctx: ActorContext, manager: RelatedEmployee | null): { id: string; name: string; designation: string } | null {
  if (!manager) return null;
  const decision = canAccessRecord(ctx, DIRECTORY_VIEW_PERMISSION, { employeeIds: [manager.id], departmentIds: manager.departmentId ? [manager.departmentId] : [] });
  return decision === 'allow' ? { id: manager.id, name: manager.name, designation: manager.designation } : null;
}

export function toDirectoryEntry(row: DirectoryRow, includeEmail: boolean, manager: DirectoryEntry['reportingManager'] = null): DirectoryEntry {
  const entry: DirectoryEntry = {
    id: row.id,
    employeeId: row.employeeId,
    name: row.name,
    avatarUrl: row.avatarUrl,
    designation: row.designation,
    role: row.role,
    status: row.status,
    department: row.department ? { id: row.department.id, name: row.department.name } : null,
    reportingManager: manager,
  };
  if (includeEmail) {
    entry.email = row.email;
    entry.joiningDate = row.joiningDate.toISOString();
  }
  return entry;
}

/** GET /api/employees */
export async function handleListEmployees(deps: DirectoryDeps): Promise<NextResponse> {
  let auth: ContextResult;
  try {
    auth = await deps.authorize();
  } catch {
    return json({ error: AUTH_ERRORS.unavailable }, 503);
  }
  if (!auth.ok) return json({ error: auth.error }, auth.status);
  const { ctx } = auth;

  const scope = scopeWhere(ctx, DIRECTORY_VIEW_PERMISSION, { employee: ['id'], department: ['departmentId'] });
  if (!scope.ok) return json({ error: scope.error }, scope.status);

  let rows: DirectoryRow[];
  try {
    rows = await deps.list(scope.where);
  } catch {
    return json({ error: DIRECTORY_ERRORS.unavailable }, 503);
  }

  const entries = rows.map((row) => toDirectoryEntry(row, canSeeEmail(ctx, row), visibleManager(ctx, row.reportingManager)));
  return json(entries, 200);
}
