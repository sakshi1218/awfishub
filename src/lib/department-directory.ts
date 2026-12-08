// Milestone 8.1d: GET /api/departments on the 7C authorization core.
//
// Approved policy:
//   - departments.view at ORG shows every department's metadata; at OWN only the actor's own department. Any other scope
//     (not used by the catalogue for this permission) fails closed to OWN. An explicit department access grant for
//     departments.view adds exactly that department. Membership alone grants nothing else.
//   - The department filter is part of the Prisma query (never fetch-all-then-filter).
//   - Members are loaded through the actor's employees.view scope, applied INSIDE the relation, so a department does not
//     widen employee visibility. The department head is returned only when independently visible under employees.view.
//   - Member email only with record-level employees.manage. Explicit field allowlists; no unrestricted relation loading.
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { AUTH_ERRORS } from './auth-core';
import { accessScope, scopeWhere, type ActorContext, type ContextResult, type WhereFragment } from './authz-core';
import { canSeeEmail, visibleManager, type RelatedEmployee } from './employee-directory';

export const DEPARTMENT_VIEW_PERMISSION = 'departments.view';
export const MEMBER_VIEW_PERMISSION = 'employees.view';

/** Member columns read (departmentId is the department's own id; it is not returned per member). */
export const MEMBER_SELECT = {
  id: true,
  name: true,
  designation: true,
  role: true, // legacy display label only (never used for authorization)
  status: true,
  email: true,
} satisfies Prisma.EmployeeSelect;

/** Builds the department select. `memberWhere` is the actor's employees.view scope, applied inside the relation. */
export function departmentSelect(memberWhere: WhereFragment | null) {
  return {
    id: true,
    name: true,
    code: true,
    description: true,
    isActive: true,
    // The head is read only to decide independent visibility; the raw headOfDepartmentId is never returned.
    headOfDepartment: { select: { id: true, name: true, designation: true, departmentId: true } },
    ...(memberWhere
      ? { employees: { where: memberWhere as Prisma.EmployeeWhereInput, select: MEMBER_SELECT, orderBy: [{ name: 'asc' as const }, { id: 'asc' as const }] } }
      : {}),
  } satisfies Prisma.DepartmentSelect;
}

export type DepartmentRow = {
  id: string;
  name: string;
  code: string;
  description: string | null;
  isActive: boolean;
  headOfDepartment: RelatedEmployee | null;
  employees?: { id: string; name: string; designation: string; role: string; status: string; email: string }[];
};

export type DepartmentEntry = {
  id: string;
  name: string;
  code: string;
  description: string | null;
  isActive: boolean;
  headOfDepartment: { id: string; name: string; designation: string } | null;
  employees: { id: string; name: string; designation: string; role: string; status: string; email?: string }[];
};

export const DEPARTMENT_ERRORS = { unavailable: 'Departments are temporarily unavailable.' } as const;

export interface DepartmentDeps {
  /** 7C: the verified actor, who must hold departments.view (requirePermission). */
  authorize: () => Promise<ContextResult>;
  /** Runs the scoped query: `where` filters departments, `memberWhere` (null = load no members) filters members. */
  list: (where: WhereFragment, memberWhere: WhereFragment | null) => Promise<DepartmentRow[]>;
}

const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** Which departments the actor may see, as a database filter. Fails closed. */
export function departmentScope(ctx: ActorContext): { ok: true; where: WhereFragment } | { ok: false } {
  const scope = accessScope(ctx, DEPARTMENT_VIEW_PERMISSION);
  if (scope.kind === 'none') return { ok: false };
  if (scope.kind === 'org') return { ok: true, where: {} };
  // OWN (and, failing closed, any other non-ORG scope): the actor's own department, plus explicitly granted departments.
  const clauses: WhereFragment[] = [{ employees: { some: { id: ctx.actorId } } }];
  const granted = Array.from(scope.departmentIds).sort();
  if (granted.length) clauses.push({ id: { in: granted } });
  return { ok: true, where: clauses.length === 1 ? clauses[0] : { OR: clauses } };
}

export function toDepartmentEntry(ctx: ActorContext, row: DepartmentRow): DepartmentEntry {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    description: row.description,
    isActive: row.isActive,
    headOfDepartment: visibleManager(ctx, row.headOfDepartment),
    employees: (row.employees ?? []).map((m) => {
      const entry: DepartmentEntry['employees'][number] = { id: m.id, name: m.name, designation: m.designation, role: m.role, status: m.status };
      if (canSeeEmail(ctx, { id: m.id, departmentId: row.id })) entry.email = m.email;
      return entry;
    }),
  };
}

/** GET /api/departments */
export async function handleListDepartments(deps: DepartmentDeps): Promise<NextResponse> {
  let auth: ContextResult;
  try {
    auth = await deps.authorize();
  } catch {
    return json({ error: AUTH_ERRORS.unavailable }, 503);
  }
  if (!auth.ok) return json({ error: auth.error }, auth.status);
  const { ctx } = auth;

  const departments = departmentScope(ctx);
  if (!departments.ok) return json({ error: 'You do not have permission to perform this action.' }, 403);

  // Members follow the actor's own employees.view scope; without employees.view a department lists no members.
  const members = scopeWhere(ctx, MEMBER_VIEW_PERMISSION, { employee: ['id'], department: ['departmentId'] });
  const memberWhere = members.ok ? members.where : null;

  let rows: DepartmentRow[];
  try {
    rows = await deps.list(departments.where, memberWhere);
  } catch {
    return json({ error: DEPARTMENT_ERRORS.unavailable }, 503);
  }
  return json(rows.map((row) => toDepartmentEntry(ctx, row)), 200);
}
