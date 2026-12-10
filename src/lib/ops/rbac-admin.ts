// Phase 9.2: RBAC administration over the existing catalogue (read-only; it changes only through migrations).
//   View: roles, permissions and per-role scopes; an employee's role assignments and department access grants (current
//   and revoked); the RBAC audit trail. Requires rbac.view at ORG (catalogue: ADMIN; Founder all).
//   Change: assign/revoke a role (rbac.roles.assign) and grant/revoke department access (rbac.grants.manage). Every
//   decision is assertCanGrant (authz-core), which already enforces the approved rules: never one's own roles or grants;
//   protected roles (FOUNDER) are never written by the application (owner-only system procedure); a Founder's roles and
//   grants only by a Founder; the Finance role and finance permissions only by the Founder or ELEVATED_DIRECTOR (never Admin/HR);
//   a role only if the grantor holds every one of its permissions at its scope; department grants only within the
//   grantor's ORG scope; only verified, active, non-demo employees receive anything. The database triggers enforce the
//   same rules again (assigner/grantor permission, Founder target, protected roles, append-only revocation).
//   Rows are never deleted or edited: a revocation sets the revocation fields; a new assignment is a new row.
//   Wave A (A0-1): system-assigned roles (ADMIN, MEDIA; Role.systemAssignOnly) are refused here for EVERY actor, the
//   Founder included. They change only through the owner-run database procedure awfishub_system_role_change with a
//   recorded Founder approval (docs/database/RBAC.md, Wave A). Existing assignments of them are untouched.
import { assertCanGrant, holdsAtOrg, RBAC_DEPARTMENT_GRANTS_MANAGE, DEPARTMENT_CATALOGUE_VIEW, type ActorContext, type AdminDelegationPolicyEvidence, type GrantItem, type ScopedPermissionRef } from '../authz-core';
import { loadEmployeeTarget } from '../authz-data';
import { audit, clientIp, fail, failure, gate, isUuid, json, OpsError, pageOf, queryFilters, readBody, text, type Errors, type OpsAuthDeps, type OpsDb, type OpsTx } from './core';
import { notify } from './notifications';

export const RBAC_VIEW = 'rbac.view';
export const RBAC_ASSIGN = 'rbac.roles.assign';
export const RBAC_GRANT = 'rbac.grants.manage';
export const REASON_MAX = 500;
const ROLE_CODE = /^[A-Z][A-Z0-9_]{1,63}$/;
const PERMISSION_CODE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

const activeNow = (now = new Date()) => ({ revokedAt: null, validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] });

/** rbac.view counts only at organization level (the whole catalogue and every employee's access is visible to it). */
function requireOrgView(ctx: ActorContext) {
  if (!holdsAtOrg(ctx, RBAC_VIEW)) throw new OpsError(403, 'You do not have permission to perform this action.');
}

async function target(tx: OpsTx, employeeId: string) {
  // Lock the employee so concurrent role/grant changes to the same person are serialized.
  const locked = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT "id"::text AS id FROM public."Employee" WHERE "id" = $1::uuid FOR UPDATE`, employeeId);
  if (!locked.length) throw new OpsError(404, 'Employee not found.');
  const t = await loadEmployeeTarget(tx, employeeId);
  if (!t) throw new OpsError(404, 'Employee not found.');
  return t;
}

async function roleItem(tx: OpsTx, roleId: string): Promise<{ item: GrantItem & { kind: 'role' }; code: string }> {
  const role = await tx.role.findUnique({
    where: { id: roleId },
    select: { code: true, isProtected: true, isActive: true, systemAssignOnly: true, permissions: { select: { scope: true, permission: { select: { code: true, isSensitive: true } } } } },
  });
  if (!role) throw new OpsError(404, 'Role not found.');
  const permissions: ScopedPermissionRef[] = role.permissions.map((p) => ({ code: p.permission.code, isSensitive: p.permission.isSensitive, scope: p.scope }));
  return { item: { kind: 'role', role: { code: role.code, isProtected: role.isProtected, isActive: role.isActive, systemAssignOnly: role.systemAssignOnly, permissions } }, code: role.code };
}

async function delegationPolicyEvidence(tx: OpsTx, ctx: ActorContext, item: GrantItem): Promise<AdminDelegationPolicyEvidence | undefined> {
  // `ctx.roles` contains only verified active effective RBAC assignments loaded by authz-data; never inspect
  // Employee.role or request fields. Mixed-role ADMIN identities still take the ADMIN policy branch.
  if (!ctx.roles.has('ADMIN')) return undefined;
  if (item.kind === 'role') {
    const [policy] = await tx.$queryRaw<{ approvedFingerprint: string | null; currentFingerprint: string | null }[]>`
      SELECT (SELECT p."definitionHash" FROM public."AdminRoleDelegationPolicy" p WHERE p."roleCode" = ${item.role.code}) AS "approvedFingerprint",
             public.awfishub_admin_role_permission_hash(${item.role.code}) AS "currentFingerprint"`;
    return {
      approvedRoleCode: policy?.approvedFingerprint ? item.role.code : null,
      approvedFingerprint: policy?.approvedFingerprint ?? null,
      currentFingerprint: policy?.currentFingerprint ?? null,
    };
  }
  if (item.kind === 'department') {
    const [policy] = await tx.$queryRaw<{ approved: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy" p WHERE p."permissionCode" = ${item.permission.code}) AS approved`;
    return { approvedDepartmentPermission: policy?.approved === true };
  }
  return undefined;
}

async function decide(tx: OpsTx, ctx: ActorContext, t: Awaited<ReturnType<typeof target>>, item: GrantItem, action: 'grant' | 'revoke') {
  const evidence = await delegationPolicyEvidence(tx, ctx, item);
  const d = assertCanGrant(ctx, t, item, action, evidence);
  if (!d.ok) throw new OpsError(d.status === 400 ? 400 : d.status === 404 ? 404 : 403, d.error);
}

export async function assignRole(db: OpsDb, ctx: ActorContext, employeeId: string, roleCode: string, reason: string, ip: string | null) {
  return db.$transaction(async (tx) => {
    const t = await target(tx, employeeId);
    const role = await tx.role.findUnique({ where: { code: roleCode }, select: { id: true } });
    if (!role) throw new OpsError(404, 'Role not found.');
    const { item, code } = await roleItem(tx, role.id);
    await decide(tx, ctx, t, item, 'grant');
    const existing = await tx.employeeRole.findFirst({ where: { employeeId, roleId: role.id, ...activeNow() }, select: { id: true } });
    if (existing) throw new OpsError(409, 'The employee already holds this role.');
    const row = await tx.employeeRole.create({
      data: { employeeId, roleId: role.id, assignedById: ctx.actorId, reason, validFrom: new Date() },
      select: { id: true, employeeId: true, validFrom: true, reason: true, role: { select: { code: true, name: true } } },
    });
    await audit(tx, ctx.actorId, 'RBAC_ROLE_ASSIGN', 'EmployeeRole', row.id, { employeeId, role: roleCode, reason }, ip);
    await notify(tx, ctx.actorId, [employeeId], { type: 'SYSTEM', title: 'A role was assigned to you', message: code, linkUrl: null });
    return row;
  });
}

export async function revokeRole(db: OpsDb, ctx: ActorContext, assignmentId: string, reason: string, ip: string | null) {
  return db.$transaction(async (tx) => {
    const a = await tx.employeeRole.findUnique({ where: { id: assignmentId }, select: { id: true, employeeId: true, roleId: true, revokedAt: true } });
    if (!a) throw new OpsError(404, 'Not found.');
    const t = await target(tx, a.employeeId);
    const { item, code } = await roleItem(tx, a.roleId);
    await decide(tx, ctx, t, item, 'revoke');
    const r = await tx.employeeRole.updateMany({ where: { id: assignmentId, revokedAt: null }, data: { revokedAt: new Date(), revokedById: ctx.actorId, revokeReason: reason } });
    if (r.count !== 1) throw new OpsError(409, 'This assignment is already revoked.');
    await audit(tx, ctx.actorId, 'RBAC_ROLE_REVOKE', 'EmployeeRole', assignmentId, { employeeId: a.employeeId, role: code, reason }, ip);
    await notify(tx, ctx.actorId, [a.employeeId], { type: 'SYSTEM', title: 'A role was revoked', message: code, linkUrl: null });
    return { id: assignmentId, revoked: true };
  });
}

export async function grantDepartment(db: OpsDb, ctx: ActorContext, employeeId: string, permissionCode: string, departmentId: string, reason: string, ip: string | null) {
  return db.$transaction(async (tx) => {
    const t = await target(tx, employeeId);
    const [permission, department] = await Promise.all([
      tx.permission.findUnique({ where: { code: permissionCode }, select: { id: true, code: true, isSensitive: true } }),
      tx.department.findUnique({ where: { id: departmentId }, select: { id: true } }),
    ]);
    if (!permission) throw new OpsError(404, 'Permission not found.');
    if (!department) throw new OpsError(404, 'Department not found.');
    await decide(tx, ctx, t, { kind: 'department', permission: { code: permission.code, isSensitive: permission.isSensitive }, departmentId }, 'grant');
    const existing = await tx.departmentAccessGrant.findFirst({ where: { employeeId, departmentId, permissionId: permission.id, ...activeNow() }, select: { id: true } });
    if (existing) throw new OpsError(409, 'The employee already holds this department access.');
    const row = await tx.departmentAccessGrant.create({
      data: { employeeId, departmentId, permissionId: permission.id, grantedById: ctx.actorId, reason, validFrom: new Date() },
      select: { id: true, employeeId: true, departmentId: true, validFrom: true, reason: true, permission: { select: { code: true } } },
    });
    await audit(tx, ctx.actorId, 'RBAC_DEPARTMENT_GRANT', 'DepartmentAccessGrant', row.id, { employeeId, departmentId, permission: permissionCode, reason }, ip);
    return row;
  });
}

export async function revokeDepartment(db: OpsDb, ctx: ActorContext, grantId: string, reason: string, ip: string | null) {
  return db.$transaction(async (tx) => {
    const gRow = await tx.departmentAccessGrant.findUnique({ where: { id: grantId }, select: { id: true, employeeId: true, departmentId: true, permission: { select: { code: true, isSensitive: true } } } });
    if (!gRow) throw new OpsError(404, 'Not found.');
    const t = await target(tx, gRow.employeeId);
    await decide(tx, ctx, t, { kind: 'department', permission: gRow.permission, departmentId: gRow.departmentId }, 'revoke');
    const r = await tx.departmentAccessGrant.updateMany({ where: { id: grantId, revokedAt: null }, data: { revokedAt: new Date(), revokedById: ctx.actorId, revokeReason: reason } });
    if (r.count !== 1) throw new OpsError(409, 'This grant is already revoked.');
    await audit(tx, ctx.actorId, 'RBAC_DEPARTMENT_REVOKE', 'DepartmentAccessGrant', grantId, { employeeId: gRow.employeeId, departmentId: gRow.departmentId, permission: gRow.permission.code, reason }, ip);
    return { id: grantId, revoked: true };
  });
}

// ===================================== HTTP =====================================

export interface RbacDeps extends OpsAuthDeps {
  db: OpsDb;
}

const asError = (e: unknown) => (e instanceof OpsError ? fail(e.status, e.message, e.fields ? { fields: e.fields } : undefined) : failure(e));

function reasonOf(body: Record<string, unknown>): { ok: true; reason: string } | { ok: false; fields: Errors } {
  const e: Errors = {};
  const reason = text(e, body, 'reason', { max: REASON_MAX, required: true, min: 3 });
  return Object.keys(e).length ? { ok: false, fields: e } : { ok: true, reason: reason! };
}

/** GET /api/rbac/roles — the catalogue: roles with their permissions and scopes, and every permission. */
export async function handleCatalogue(request: Request, deps: RbacDeps) {
  const g = await gate(request, deps, RBAC_VIEW, false);
  if (!g.ok) return g.response;
  try {
    requireOrgView(g.ctx);
    const [roles, permissions] = await Promise.all([
      deps.db.role.findMany({
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true, description: true, isProtected: true, isActive: true, systemAssignOnly: true,
          permissions: { select: { scope: true, permission: { select: { code: true } } }, orderBy: { permission: { code: 'asc' } } } },
      }),
      deps.db.permission.findMany({ orderBy: { code: 'asc' }, select: { id: true, code: true, module: true, action: true, description: true, isSensitive: true } }),
    ]);
    return json({ roles: roles.map((r) => ({ ...r, permissions: r.permissions.map((p) => ({ code: p.permission.code, scope: p.scope })) })), permissions });
  } catch (e) {
    return asError(e);
  }
}

/** GET /api/rbac/employees/[id] — the employee's role assignments and department grants (active and revoked). */
export async function handleEmployeeAccess(request: Request, employeeId: string, deps: RbacDeps) {
  const g = await gate(request, deps, RBAC_VIEW, false);
  if (!g.ok) return g.response;
  if (!isUuid(employeeId)) return fail(404, 'Not found.');
  try {
    requireOrgView(g.ctx);
    const who = { select: { id: true, employeeId: true, name: true } } as const;
    const [employee, roles, departmentGrants] = await Promise.all([
      deps.db.employee.findUnique({ where: { id: employeeId }, select: { id: true, employeeId: true, name: true, status: true } }),
      deps.db.employeeRole.findMany({ where: { employeeId }, orderBy: { createdAt: 'desc' },
        select: { id: true, validFrom: true, validTo: true, reason: true, revokedAt: true, revokeReason: true, createdAt: true,
          role: { select: { code: true, name: true, isProtected: true } }, assignedBy: who, revokedBy: who } }),
      deps.db.departmentAccessGrant.findMany({ where: { employeeId }, orderBy: { createdAt: 'desc' },
        select: { id: true, validFrom: true, validTo: true, reason: true, revokedAt: true, revokeReason: true, createdAt: true,
          department: { select: { id: true, name: true } }, permission: { select: { code: true } }, grantedBy: who, revokedBy: who } }),
    ]);
    if (!employee) return fail(404, 'Not found.');
    return json({ employee, roles, departmentGrants });
  } catch (e) {
    return asError(e);
  }
}

/** POST /api/rbac/employees/[id]/roles — { roleCode, reason } */
export async function handleAssignRole(request: Request, employeeId: string, deps: RbacDeps) {
  const g = await gate(request, deps, RBAC_ASSIGN, true);
  if (!g.ok) return g.response;
  if (!isUuid(employeeId)) return fail(404, 'Not found.');
  const b = await readBody(request, ['roleCode', 'reason']);
  if (!b.ok) return b.response;
  const r = reasonOf(b.body);
  const roleCode = b.body.roleCode;
  const fields: Errors = r.ok ? {} : { ...r.fields };
  if (typeof roleCode !== 'string' || !ROLE_CODE.test(roleCode)) fields.roleCode = 'roleCode must be a role code.';
  if (Object.keys(fields).length || !r.ok) return fail(400, 'The request is invalid.', { fields });
  try {
    return json(await assignRole(deps.db, g.ctx, employeeId, roleCode as string, r.reason, clientIp(request)), 201);
  } catch (e) {
    return asError(e);
  }
}

/** PATCH /api/rbac/assignments/[id] — { reason }: revokes the role assignment. */
export async function handleRevokeRole(request: Request, assignmentId: string, deps: RbacDeps) {
  const g = await gate(request, deps, RBAC_ASSIGN, true);
  if (!g.ok) return g.response;
  if (!isUuid(assignmentId)) return fail(404, 'Not found.');
  const b = await readBody(request, ['reason']);
  if (!b.ok) return b.response;
  const r = reasonOf(b.body);
  if (!r.ok) return fail(400, 'The request is invalid.', { fields: r.fields });
  try {
    return json(await revokeRole(deps.db, g.ctx, assignmentId, r.reason, clientIp(request)));
  } catch (e) {
    return asError(e);
  }
}

// Select the capability from verified identity, then use the existing mutation gate (including its origin checks).
async function gateDepartmentMutation(request: Request, deps: RbacDeps) {
  try {
    const actor = await deps.authorize();
    const capability = actor.ok && actor.ctx.roles.has('ADMIN') ? RBAC_DEPARTMENT_GRANTS_MANAGE : RBAC_GRANT;
    return await gate(request, { ...deps, authorize: async () => actor }, capability, true);
  } catch { return { ok: false as const, response: fail(503, 'Authorization is temporarily unavailable.') }; }
}

/** Read-only policy options for the verified ADMIN workspace; no legacy fallback on missing tables. */
export async function handleAdminDelegationPolicy(request: Request, deps: RbacDeps) {
  const g = await gate(request, deps, RBAC_VIEW, false);
  if (!g.ok) return g.response;
  try {
    requireOrgView(g.ctx);
    if (!g.ctx.roles.has('ADMIN') || !holdsAtOrg(g.ctx, RBAC_ASSIGN)) return fail(403, 'Administrator delegation is not available.');
    const roles = await deps.db.$queryRaw<{ code: string }[]>`
      SELECT r."code" FROM public."AdminRoleDelegationPolicy" p
      JOIN public."Role" r ON r."code" = p."roleCode"
      WHERE r."isActive" AND NOT r."isProtected" AND NOT r."systemAssignOnly"
        AND r."code" NOT IN ('FOUNDER','ADMIN','MEDIA','FINANCE')
        AND p."definitionHash" = public.awfishub_admin_role_permission_hash(r."code")
      ORDER BY r."code"`;
    return json({ approvedRoleCodes: roles.map(r => r.code) });
  } catch (e) { return asError(e); }
}

/** Organization-wide department metadata only; does not reuse the employee-related department directory. */
export async function handleDepartmentCatalogue(request: Request, deps: RbacDeps) {
  const g = await gate(request, deps, DEPARTMENT_CATALOGUE_VIEW, false);
  if (!g.ok) return g.response;
  try {
    if (!holdsAtOrg(g.ctx, DEPARTMENT_CATALOGUE_VIEW)) return fail(403, 'Department catalogue requires organization-wide authority.');
    return json(await deps.db.department.findMany({ select: { id: true, name: true, isActive: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }));
  } catch (e) { return asError(e); }
}

/** POST /api/rbac/employees/[id]/department-grants — { permissionCode, departmentId, reason } */
export async function handleGrantDepartment(request: Request, employeeId: string, deps: RbacDeps) {
  const g = await gateDepartmentMutation(request, deps);
  if (!g.ok) return g.response;
  if (!isUuid(employeeId)) return fail(404, 'Not found.');
  const b = await readBody(request, ['permissionCode', 'departmentId', 'reason']);
  if (!b.ok) return b.response;
  const r = reasonOf(b.body);
  const fields: Errors = r.ok ? {} : { ...r.fields };
  const { permissionCode, departmentId } = b.body;
  if (typeof permissionCode !== 'string' || !PERMISSION_CODE.test(permissionCode)) fields.permissionCode = 'permissionCode must be a permission code.';
  if (!isUuid(departmentId)) fields.departmentId = 'departmentId must be a UUID.';
  if (Object.keys(fields).length || !r.ok) return fail(400, 'The request is invalid.', { fields });
  try {
    return json(await grantDepartment(deps.db, g.ctx, employeeId, permissionCode as string, departmentId as string, r.reason, clientIp(request)), 201);
  } catch (e) {
    return asError(e);
  }
}

/** PATCH /api/rbac/department-grants/[id] — { reason }: revokes the department grant. */
export async function handleRevokeDepartment(request: Request, grantId: string, deps: RbacDeps) {
  const g = await gateDepartmentMutation(request, deps);
  if (!g.ok) return g.response;
  if (!isUuid(grantId)) return fail(404, 'Not found.');
  const b = await readBody(request, ['reason']);
  if (!b.ok) return b.response;
  const r = reasonOf(b.body);
  if (!r.ok) return fail(400, 'The request is invalid.', { fields: r.fields });
  try {
    return json(await revokeDepartment(deps.db, g.ctx, grantId, r.reason, clientIp(request)));
  } catch (e) {
    return asError(e);
  }
}

// RBAC_SYSTEM_*: written by the owner-run procedure (A0-1), shown here so system changes appear in the same trail.
export const RBAC_AUDIT_ACTIONS = ['RBAC_ROLE_ASSIGN', 'RBAC_ROLE_REVOKE', 'RBAC_DEPARTMENT_GRANT', 'RBAC_DEPARTMENT_REVOKE', 'RBAC_SYSTEM_ASSIGN', 'RBAC_SYSTEM_REVOKE', 'EMPLOYEE_IDENTITY_VERIFY'] as const;

/** GET /api/rbac/audit — ?action&page&pageSize: RBAC changes made through this API, newest first. */
export async function handleRbacAudit(request: Request, deps: RbacDeps) {
  const g = await gate(request, deps, RBAC_VIEW, false);
  if (!g.ok) return g.response;
  const url = new URL(request.url);
  const f = queryFilters(url, { action: RBAC_AUDIT_ACTIONS });
  if (!f.ok) return f.response;
  const { take, skip, page, pageSize } = pageOf(url);
  try {
    requireOrgView(g.ctx);
    const where = { entity: { in: ['EmployeeRole', 'DepartmentAccessGrant', 'Employee'] }, action: f.values.action ? f.values.action : { in: [...RBAC_AUDIT_ACTIONS] } };
    const [rows, total] = await Promise.all([
      deps.db.auditLog.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, skip,
        select: { id: true, action: true, entity: true, entityId: true, userId: true, details: true, createdAt: true } }),
      deps.db.auditLog.count({ where }),
    ]);
    return json({ entries: rows.map((r) => ({ ...r, details: safeJson(r.details) })), page, pageSize, total });
  } catch (e) {
    return asError(e);
  }
}

const safeJson = (s: string | null) => {
  try {
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
};
