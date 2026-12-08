// Milestone 8.1e: GET /api/hierarchy on the 7C authorization core.
//
// Approved policy: the reporting hierarchy is visible only through an effective hierarchy.view permission, at exactly the
// scope it grants. ORG shows the organization; REPORTING_TREE the actor's tree; DIRECT_REPORTS the actor's direct reports.
// OWN, DEPARTMENT and department grants (and everything else) FAIL CLOSED (403): they are never reinterpreted as ORG.
// Nothing here uses the legacy Employee.role, designation text or department membership to decide anything.
//
// Disclosure rules: only employees inside the scope become nodes. A node's parent is chosen among visible nodes only, so
// no hidden manager/director id, name or count appears; "children" lists only visible nodes. Email needs record-level
// employees.manage. The forest is cycle-safe and depth-bounded.
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { AUTH_ERRORS } from './auth-core';
import { scopeWhere, type ActorContext, type ContextResult, type WhereFragment } from './authz-core';
import { canSeeEmail } from './employee-directory';

export const HIERARCHY_PERMISSION = 'hierarchy.view';
/** Same bound as the 7C reporting-tree loader (MAX_REPORTING_DEPTH). */
export const MAX_HIERARCHY_DEPTH = 32;

/** Columns read. The reporting ids and departmentId are used to build the forest and decide email; they are not returned. */
export const HIERARCHY_SELECT = {
  id: true,
  employeeId: true,
  name: true,
  email: true,
  designation: true,
  status: true,
  departmentId: true,
  reportingManagerId: true,
  reportingDirectorId: true,
  department: { select: { id: true, name: true } },
} satisfies Prisma.EmployeeSelect;

export type HierarchyRow = Prisma.EmployeeGetPayload<{ select: typeof HIERARCHY_SELECT }>;

export type HierarchyNode = {
  id: string;
  employeeId: string;
  name: string;
  designation: string;
  status: string;
  department: { id: string; name: string } | null;
  email?: string;
  children: HierarchyNode[];
};

export const HIERARCHY_ERRORS = {
  forbidden: 'You do not have permission to perform this action.',
  unavailable: 'The hierarchy is temporarily unavailable.',
} as const;

export interface HierarchyDeps {
  /** 7C: the verified actor, who must hold hierarchy.view (requirePermission). */
  authorize: () => Promise<ContextResult>;
  /** Runs the scoped query: `where` already encodes the actor's scope and must be applied as given. */
  list: (where: WhereFragment) => Promise<HierarchyRow[]>;
}

const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** The widest SUPPORTED scope the actor holds for hierarchy.view, or null (fail closed). */
export function hierarchyScopeKind(ctx: ActorContext): 'org' | 'tree' | 'direct' | null {
  if (!ctx.eligible) return null;
  const held = ctx.holdings.get(HIERARCHY_PERMISSION);
  if (!held) return null; // department grants alone never grant hierarchy visibility
  if (held.has('ORG')) return 'org';
  if (held.has('REPORTING_TREE')) return 'tree';
  if (held.has('DIRECT_REPORTS')) return 'direct';
  return null; // OWN, DEPARTMENT or anything unsupported
}

/**
 * Builds the forest from the (already authorized) rows. The parent of a node is its reporting manager if that manager is
 * visible, otherwise its reporting director if visible, otherwise the node is a root. Cycles are broken at the smallest id
 * of the cycle; depth is capped; every id in the output belongs to a visible row.
 */
export function buildForest(rows: HierarchyRow[], toNode: (row: HierarchyRow) => HierarchyNode): HierarchyNode[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const parentOf = new Map<string, string | null>();
  for (const r of rows) {
    const candidate = [r.reportingManagerId, r.reportingDirectorId].find((id) => id && id !== r.id && byId.has(id)) ?? null;
    parentOf.set(r.id, candidate);
  }
  // Break cycles: walk each chain; if it returns to a node on the current path, cut at the smallest id of that cycle.
  const settled = new Set<string>();
  for (const start of Array.from(byId.keys()).sort()) {
    const path: string[] = [];
    const onPath = new Map<string, number>();
    let cur: string | null = start;
    while (cur && !settled.has(cur)) {
      if (onPath.has(cur)) {
        const cycle = path.slice(onPath.get(cur)!);
        parentOf.set(cycle.slice().sort()[0], null);
        break;
      }
      onPath.set(cur, path.length);
      path.push(cur);
      cur = parentOf.get(cur) ?? null;
    }
    path.forEach((id) => settled.add(id));
  }
  const nodes = new Map(rows.map((r) => [r.id, toNode(r)]));
  const roots: HierarchyNode[] = [];
  const sortByName = (a: HierarchyNode, b: HierarchyNode) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  for (const r of rows) {
    const parent = parentOf.get(r.id);
    if (parent) nodes.get(parent)!.children.push(nodes.get(r.id)!);
    else roots.push(nodes.get(r.id)!);
  }
  // Depth cap: nodes deeper than the bound are dropped (never reattached elsewhere).
  const prune = (node: HierarchyNode, depth: number) => {
    node.children.sort(sortByName);
    if (depth >= MAX_HIERARCHY_DEPTH) node.children = [];
    else node.children.forEach((c) => prune(c, depth + 1));
  };
  roots.sort(sortByName);
  roots.forEach((root) => prune(root, 1));
  return roots;
}

/** GET /api/hierarchy */
export async function handleHierarchy(deps: HierarchyDeps): Promise<NextResponse> {
  let auth: ContextResult;
  try {
    auth = await deps.authorize();
  } catch {
    return json({ error: AUTH_ERRORS.unavailable }, 503);
  }
  if (!auth.ok) return json({ error: auth.error }, auth.status);
  const { ctx } = auth;

  const kind = hierarchyScopeKind(ctx);
  if (!kind) return json({ error: HIERARCHY_ERRORS.forbidden }, 403);
  // Employee ids only: department grants are deliberately ignored (membership/grants never widen the hierarchy).
  const scope = scopeWhere(ctx, HIERARCHY_PERMISSION, { employee: ['id'] });
  if (!scope.ok) return json({ error: scope.error }, scope.status);

  let rows: HierarchyRow[];
  try {
    rows = await deps.list(scope.where);
  } catch {
    return json({ error: HIERARCHY_ERRORS.unavailable }, 503);
  }

  const toNode = (row: HierarchyRow): HierarchyNode => {
    const node: HierarchyNode = {
      id: row.id,
      employeeId: row.employeeId,
      name: row.name,
      designation: row.designation,
      status: row.status,
      department: row.department ? { id: row.department.id, name: row.department.name } : null,
      children: [],
    };
    if (canSeeEmail(ctx, row)) node.email = row.email;
    return node;
  };
  return json({ roots: buildForest(rows, toNode) }, 200);
}
