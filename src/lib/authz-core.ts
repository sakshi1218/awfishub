// Milestone 7C: authorization core. PURE: no Prisma, no database, no environment variables, no Next.js.
// Every input is passed in explicitly; every decision fails closed.
//
// Policy sources (nothing here is invented): docs/database/RBAC_DECISION_REGISTER.md sections 1 and 4,
// docs/database/RBAC.md sections 3-5 and 11 (approved hardening decisions), and the database rules in the
// *_rbac_schema migration, which this layer mirrors and tightens but never relaxes.
//
//   Identity:    the actor is ALWAYS the employee resolved from the verified session (auth-core.ts).
//                Nothing from a request (params, query, body, headers) can name or change the actor.
//   Permissions: union of active roles, individual grants and bundles (with scope), plus department grants
//                (permission x department). There are no deny rules. Department membership grants nothing.
//   Scopes:      OWN < DIRECT_REPORTS < REPORTING_TREE < ORG. DEPARTMENT on a role/grant/bundle row has no
//                approved meaning yet and grants OWN only (fail closed). Department grants are the only way
//                to reach a department's records.
//   Status codes (approved): 401 unauthenticated, 403 authenticated but not permitted, 404 out of scope,
//                400 forbidden fields; 500/503 when authorization data is missing or inconsistent.

import { isUuid } from './ids';

// ---------------------------------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------------------------------

export const SCOPES = ['OWN', 'DIRECT_REPORTS', 'REPORTING_TREE', 'DEPARTMENT', 'ORG', 'ASSIGNED_BATCHES'] as const;
export type Scope = (typeof SCOPES)[number];

export const FOUNDER_ROLE = 'FOUNDER';
export const ELEVATED_DIRECTOR_BUNDLE = 'ELEVATED_DIRECTOR';
export const RBAC_ROLES_ASSIGN = 'rbac.roles.assign';
export const RBAC_GRANTS_MANAGE = 'rbac.grants.manage';
export const RBAC_DEPARTMENT_GRANTS_MANAGE = 'rbac.department_grants.manage';
export const DEPARTMENT_CATALOGUE_VIEW = 'departments.catalogue.view';
const FINANCE_PREFIX = 'finance.';
const APPROVED_TRAINER_PERMISSIONS = [
  'academic.attendance.record:ASSIGNED_BATCHES',
  'academic.attendance.view:ASSIGNED_BATCHES',
  'academic.batches.view:ASSIGNED_BATCHES',
  'academic.sessions.schedule:ASSIGNED_BATCHES',
  'academic.sessions.view:ASSIGNED_BATCHES',
  'academic.students.view:ASSIGNED_BATCHES',
  'academic.progress.view:ASSIGNED_BATCHES',
  'academic.progress.update:ASSIGNED_BATCHES',
  'academic.assessments.view:ASSIGNED_BATCHES',
  'academic.assessments.manage:ASSIGNED_BATCHES',
  'academic.results.view:ASSIGNED_BATCHES',
  'academic.results.grade:ASSIGNED_BATCHES',
  'academic.results.release:ASSIGNED_BATCHES',
  'academic.reports.view:ASSIGNED_BATCHES',
] as const;

function isApprovedTrainerRoleDefinition(permissions: readonly ScopedPermissionRef[]): boolean {
  const actual = permissions.map((p) => `${p.code}:${p.scope}`).sort();
  return actual.length === APPROVED_TRAINER_PERMISSIONS.length
    && actual.every((entry, index) => entry === [...APPROVED_TRAINER_PERMISSIONS].sort()[index]);
}

/** Permission codes look like module.action (e.g. leave.approve.manager). */
const PERMISSION_CODE = /^[a-z][a-z_]*(\.[a-z][a-z_]*)+$/;
const ROLE_OR_BUNDLE_CODE = /^[A-Z][A-Z_]*$/;

export const isScope = (value: unknown): value is Scope => typeof value === 'string' && (SCOPES as readonly string[]).includes(value);
export const isPermissionCode = (value: unknown): value is string => typeof value === 'string' && PERMISSION_CODE.test(value);

export const AUTHZ_ERRORS = {
  forbidden: 'You do not have permission to perform this action.',
  notFound: 'Not found.',
  invalidContext: 'Authorization data is inconsistent; the request was refused.',
  unavailable: 'Authorization is temporarily unavailable.',
  ineligible: 'Your employee record is not verified for access.',
  forbiddenFields: 'The request contains fields that cannot be changed here.',
  invalidBody: 'The request body must be a JSON object.',
} as const;

export type AuthzFailureStatus = 400 | 401 | 403 | 404 | 500 | 503;
export type AuthzFailure = { ok: false; status: AuthzFailureStatus; error: string; fields?: string[] };
const deny = (status: AuthzFailureStatus, error: string, fields?: string[]): AuthzFailure =>
  fields ? { ok: false, status, error, fields } : { ok: false, status, error };

// ---------------------------------------------------------------------------------------------------
// Raw authorization data (produced by authz-data.ts from the database) and the validated actor context
// ---------------------------------------------------------------------------------------------------

export type HoldingSource = 'role' | 'grant' | 'bundle';

/** One organization-level holding: a permission at a scope, from a role, an individual grant or a bundle. */
export interface RawHolding {
  source: HoldingSource;
  /** Role or bundle code; null for an individual grant. */
  sourceCode: string | null;
  permission: string;
  scope: string;
  isSensitive: boolean;
}

export interface RawActorData {
  actor: {
    id: string; status: string; isDemo: boolean; identityVerified: boolean;
    /** DEMO-* code or @awfishub.test email, except the exact approved ML-F01 founder identity. */
    demoIdentity?: boolean;
    /** Phase 8.3 G5: public.awfishub_is_development(), loaded only for demo identities. Only true allows them. */
    developmentEnvironment?: boolean;
  };
  /** Active roles (assignment active and Role.isActive), with or without permissions (FINANCE has none). */
  roles: { code: string; isProtected: boolean }[];
  /** Active bundle grants. */
  bundles: { code: string; isProtected: boolean }[];
  holdings: RawHolding[];
  /** Active department grants: the permission applies only to records of that department. */
  departmentGrants: { permission: string; departmentId: string }[];
  relations: {
    /** Employees whose reportingManagerId is the actor. */
    directReportIds: string[];
    /** Direct and indirect reports (reporting-manager chain, loop-protected) plus reportingDirectorId assignees. */
    reportingTreeIds: string[];
  };
}

export interface ActorContext {
  readonly actorId: string;
  /** Verified, non-demo, not INACTIVE. An ineligible actor holds no permissions at all. */
  readonly eligible: boolean;
  readonly roles: ReadonlySet<string>;
  readonly bundles: ReadonlySet<string>;
  /** Active FOUNDER role (RBAC), never the legacy Employee.role field. */
  readonly isFounder: boolean;
  readonly hasElevatedDirector: boolean;
  /** permission -> scopes held at organization level (roles, grants, bundles). Delegable. */
  readonly holdings: ReadonlyMap<string, ReadonlySet<Scope>>;
  /** permission -> department ids (department grants). Not delegable. */
  readonly departmentGrants: ReadonlyMap<string, ReadonlySet<string>>;
  readonly directReportIds: ReadonlySet<string>;
  readonly reportingTreeIds: ReadonlySet<string>;
}

export type ContextResult = { ok: true; ctx: ActorContext } | AuthzFailure;

const freezeSet = <T>(values: Iterable<T>): ReadonlySet<T> => new Set(values);

/**
 * Builds the actor context from data loaded for the AUTHENTICATED employee. `authenticatedEmployeeId` must come
 * from the verified session; if the data describes anyone else, the request is refused (500, fail closed).
 * Every row is validated; any malformed or contradictory row refuses the whole context.
 */
export function loadActorContext(authenticatedEmployeeId: string, data: RawActorData | null | undefined): ContextResult {
  if (!isUuid(authenticatedEmployeeId)) return deny(401, 'This action requires an authenticated session.');
  if (!data || typeof data !== 'object' || !data.actor) return deny(500, AUTHZ_ERRORS.invalidContext);
  const { actor } = data;
  if (actor.id !== authenticatedEmployeeId) return deny(500, AUTHZ_ERRORS.invalidContext);
  if (typeof actor.status !== 'string' || typeof actor.isDemo !== 'boolean' || typeof actor.identityVerified !== 'boolean') {
    return deny(500, AUTHZ_ERRORS.invalidContext);
  }
  if (actor.status === 'INACTIVE') return deny(403, 'Your account is not linked to an active employee profile.');
  if (![data.roles, data.bundles, data.holdings, data.departmentGrants].every(Array.isArray) || !data.relations) {
    return deny(500, AUTHZ_ERRORS.invalidContext);
  }
  const { directReportIds, reportingTreeIds } = data.relations;
  if (!Array.isArray(directReportIds) || !Array.isArray(reportingTreeIds)) return deny(500, AUTHZ_ERRORS.invalidContext);

  // Shape checks: every identifier, code and scope must be well formed.
  const rolesOk = data.roles.every((r) => !!r && ROLE_OR_BUNDLE_CODE.test(r.code ?? '') && typeof r.isProtected === 'boolean');
  const bundlesOk = data.bundles.every((b) => !!b && ROLE_OR_BUNDLE_CODE.test(b.code ?? '') && typeof b.isProtected === 'boolean');
  const holdingsOk = data.holdings.every(
    (h) =>
      !!h &&
      (h.source === 'role' || h.source === 'grant' || h.source === 'bundle') &&
      (h.source === 'grant' ? h.sourceCode === null : ROLE_OR_BUNDLE_CODE.test(h.sourceCode ?? '')) &&
      isPermissionCode(h.permission) &&
      isScope(h.scope) &&
      typeof h.isSensitive === 'boolean',
  );
  const deptOk = data.departmentGrants.every((d) => !!d && isPermissionCode(d.permission) && isUuid(d.departmentId));
  const relationsOk = directReportIds.every(isUuid) && reportingTreeIds.every(isUuid);
  if (!rolesOk || !bundlesOk || !holdingsOk || !deptOk || !relationsOk) return deny(500, AUTHZ_ERRORS.invalidContext);

  // Consistency checks: a holding from a role or bundle must belong to an active role or bundle of this actor,
  // and every direct report is part of the reporting tree.
  const roleCodes = new Set(data.roles.map((r) => r.code));
  const bundleCodes = new Set(data.bundles.map((b) => b.code));
  for (const h of data.holdings) {
    if (h.source === 'role' && !roleCodes.has(h.sourceCode!)) return deny(500, AUTHZ_ERRORS.invalidContext);
    if (h.source === 'bundle' && !bundleCodes.has(h.sourceCode!)) return deny(500, AUTHZ_ERRORS.invalidContext);
  }
  const tree = new Set(reportingTreeIds);
  if (!directReportIds.every((id) => tree.has(id))) return deny(500, AUTHZ_ERRORS.invalidContext);

  // The database never lets an ineligible employee hold a role or grant. If it happens anyway, refuse.
  // Phase 8.3 G5: a demo identity is eligible only where the database is marked development (fail closed).
  // Refused outright (403), before the consistency check: a demo Founder keeps its roles when the marker is removed.
  const demoBlocked = actor.demoIdentity !== undefined && actor.demoIdentity !== false && actor.developmentEnvironment !== true;
  if (demoBlocked) return deny(403, AUTHZ_ERRORS.ineligible);
  const eligible = !actor.isDemo && actor.identityVerified;
  const holdsAnything = data.roles.length + data.bundles.length + data.holdings.length + data.departmentGrants.length > 0;
  if (!eligible && holdsAnything) return deny(500, AUTHZ_ERRORS.invalidContext);

  const holdings = new Map<string, Set<Scope>>();
  for (const h of data.holdings) {
    const set = holdings.get(h.permission) ?? new Set<Scope>();
    set.add(h.scope as Scope);
    holdings.set(h.permission, set);
  }
  const departmentGrants = new Map<string, Set<string>>();
  for (const d of data.departmentGrants) {
    const set = departmentGrants.get(d.permission) ?? new Set<string>();
    set.add(d.departmentId);
    departmentGrants.set(d.permission, set);
  }

  const ctx: ActorContext = {
    actorId: actor.id,
    eligible,
    roles: freezeSet(roleCodes),
    bundles: freezeSet(bundleCodes),
    isFounder: eligible && roleCodes.has(FOUNDER_ROLE),
    hasElevatedDirector: eligible && bundleCodes.has(ELEVATED_DIRECTOR_BUNDLE),
    holdings,
    departmentGrants,
    directReportIds: freezeSet(directReportIds.filter((id) => id !== actor.id)),
    reportingTreeIds: freezeSet(reportingTreeIds.filter((id) => id !== actor.id)),
  };
  return { ok: true, ctx: Object.freeze(ctx) };
}

// ---------------------------------------------------------------------------------------------------
// Permission evaluation
// ---------------------------------------------------------------------------------------------------

/** True when the actor holds `permission` at any scope or through any department grant. */
export function hasPermission(ctx: ActorContext, permission: string): boolean {
  if (!ctx.eligible || !isPermissionCode(permission)) return false;
  return (ctx.holdings.get(permission)?.size ?? 0) > 0 || (ctx.departmentGrants.get(permission)?.size ?? 0) > 0;
}

/** True when the actor holds `permission` organization-wide (from a role, grant or bundle). */
export function holdsAtOrg(ctx: ActorContext, permission: string): boolean {
  return ctx.eligible && isPermissionCode(permission) && (ctx.holdings.get(permission)?.has('ORG') ?? false);
}

/** 403 unless the actor holds the permission. Use canAccessRecord / scopeWhere for record-level checks. */
export function requirePermission(ctx: ActorContext, permission: string): { ok: true } | AuthzFailure {
  if (!ctx.eligible) return deny(403, AUTHZ_ERRORS.ineligible);
  const heldScopes = ctx.holdings.get(permission);
  if (heldScopes?.has('ASSIGNED_BATCHES') && !heldScopes.has('ORG')) return deny(403, AUTHZ_ERRORS.forbidden);
  return hasPermission(ctx, permission) ? { ok: true } : deny(403, AUTHZ_ERRORS.forbidden);
}

/** Which records a permission reaches. Never widened by anything from the request. */
export type AccessScope =
  | { kind: 'none' }
  | { kind: 'org' }
  | { kind: 'limited'; employeeIds: ReadonlySet<string>; departmentIds: ReadonlySet<string> };

export function accessScope(ctx: ActorContext, permission: string): AccessScope {
  if (!hasPermission(ctx, permission)) return { kind: 'none' };
  const scopes = ctx.holdings.get(permission) ?? new Set<Scope>();
  if (scopes.has('ORG')) return { kind: 'org' };
  // Academic assignment scopes are intentionally not interpreted as employee IDs. Academic services
  // must resolve active BatchAssignment rows through their dedicated authorization helper.
  if (scopes.has('ASSIGNED_BATCHES')) return { kind: 'none' };
  const employeeIds = new Set<string>();
  for (const scope of Array.from(scopes)) {
    employeeIds.add(ctx.actorId); // every scope includes the actor's own records
    if (scope === 'DIRECT_REPORTS') ctx.directReportIds.forEach((id) => employeeIds.add(id));
    if (scope === 'REPORTING_TREE') ctx.reportingTreeIds.forEach((id) => employeeIds.add(id));
    // DEPARTMENT without a department id: no approved meaning yet, so nothing beyond the actor's own records.
  }
  return { kind: 'limited', employeeIds, departmentIds: new Set(ctx.departmentGrants.get(permission) ?? []) };
}

// ---------------------------------------------------------------------------------------------------
// Record-level access
// ---------------------------------------------------------------------------------------------------

/**
 * The people and departments a record belongs to, as resolved by the server from the stored record
 * (never from the request): e.g. a leave request -> its employee; a task -> its assignee and creator.
 */
export interface RecordSubject {
  employeeIds: readonly string[];
  departmentIds?: readonly string[];
  /**
   * Required for 'write': true when the record is the Founder's own employee record (or the Founder's account
   * link), as resolved by the server with loadEmployeeTarget(). Reads never need it.
   */
  isFounderRecord?: boolean;
}

export type RecordDecision = 'allow' | 'forbidden' | 'not_found';
export type AccessMode = 'read' | 'write';

/**
 * forbidden (403) without the permission; not_found (404) when the record is outside the actor's scope.
 * 'write' additionally applies the Founder-record rule: only a Founder may change the Founder's record, so a
 * non-Founder (Admin, HR, the ELEVATED_DIRECTOR holder, anyone) gets 403 even with an ORG permission. Reading is
 * unaffected. A write without a resolved isFounderRecord flag is refused (fail closed).
 */
export function canAccessRecord(ctx: ActorContext, permission: string, subject: RecordSubject, mode: AccessMode = 'read'): RecordDecision {
  if (mode !== 'read' && mode !== 'write') return 'forbidden';
  const scope = accessScope(ctx, permission);
  if (scope.kind === 'none') return 'forbidden';
  if (mode === 'write') {
    if (typeof subject?.isFounderRecord !== 'boolean') return 'forbidden';
    if (subject.isFounderRecord && !ctx.isFounder) return 'forbidden';
  }
  if (scope.kind === 'org') return 'allow';
  const employees = Array.isArray(subject?.employeeIds) ? subject.employeeIds.filter(isUuid) : [];
  const departments = Array.isArray(subject?.departmentIds) ? subject.departmentIds.filter(isUuid) : [];
  if (employees.some((id) => scope.employeeIds.has(id))) return 'allow';
  if (departments.some((id) => scope.departmentIds.has(id))) return 'allow';
  return 'not_found';
}

// ---------------------------------------------------------------------------------------------------
// Query scope
// ---------------------------------------------------------------------------------------------------

/** Field paths of a model, e.g. employee: ['employeeId'] or ['assignedToId', 'assignedById']; department: ['employee.departmentId']. */
export interface ScopeFields {
  employee: readonly string[];
  department?: readonly string[];
}

/** A Prisma-compatible where fragment. Compose with andWhere() so request filters can only narrow it. */
export type WhereFragment = Record<string, unknown>;

const FIELD_SEGMENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype', 'AND', 'OR', 'NOT']);

function validFieldPath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0 || path.length > 128) return false;
  return path.split('.').every((s) => FIELD_SEGMENT.test(s) && !FORBIDDEN_SEGMENTS.has(s));
}

function nestedIn(path: string, ids: string[]): WhereFragment {
  const segments = path.split('.');
  let value: WhereFragment = { in: ids };
  for (let i = segments.length - 1; i >= 0; i--) value = { [segments[i]]: value };
  return value;
}

/**
 * Builds the record filter for `permission`. 403 without the permission. ORG holders get {} (no restriction);
 * everyone else gets an OR of explicit id lists, and a filter that matches nothing when no clause applies.
 * Invalid field configuration throws (a programming error, which fails the request closed).
 */
export function scopeWhere(ctx: ActorContext, permission: string, fields: ScopeFields): { ok: true; where: WhereFragment } | AuthzFailure {
  const employeeFields = Array.isArray(fields?.employee) ? fields.employee : [];
  const departmentFields = Array.isArray(fields?.department) ? fields.department : [];
  if (employeeFields.length + departmentFields.length === 0 || ![...employeeFields, ...departmentFields].every(validFieldPath)) {
    throw new Error('scopeWhere: invalid field configuration');
  }
  const scope = accessScope(ctx, permission);
  if (scope.kind === 'none') return deny(403, ctx.eligible ? AUTHZ_ERRORS.forbidden : AUTHZ_ERRORS.ineligible);
  if (scope.kind === 'org') return { ok: true, where: {} };

  const clauses: WhereFragment[] = [];
  const employeeIds = Array.from(scope.employeeIds).sort();
  const departmentIds = Array.from(scope.departmentIds).sort();
  if (employeeIds.length) for (const f of employeeFields) clauses.push(nestedIn(f, employeeIds));
  if (departmentIds.length) for (const f of departmentFields) clauses.push(nestedIn(f, departmentIds));
  // Nothing applicable (e.g. only department grants but no department field): match nothing, never everything.
  if (clauses.length === 0) return { ok: true, where: nestedIn([...employeeFields, ...departmentFields][0], []) };
  return { ok: true, where: clauses.length === 1 ? clauses[0] : { OR: clauses } };
}

/** Request filters can only narrow the authorization scope. */
export function andWhere(scope: WhereFragment, filter: WhereFragment = {}): WhereFragment {
  return { AND: [scope, filter] };
}

// ---------------------------------------------------------------------------------------------------
// Delegation
// ---------------------------------------------------------------------------------------------------

/** Which held scopes allow granting a requested scope (conservative: DEPARTMENT is covered only by ORG). */
const COVERED_BY: Record<Scope, readonly Scope[]> = {
  OWN: ['OWN', 'DIRECT_REPORTS', 'REPORTING_TREE', 'ORG'],
  DIRECT_REPORTS: ['DIRECT_REPORTS', 'REPORTING_TREE', 'ORG'],
  REPORTING_TREE: ['REPORTING_TREE', 'ORG'],
  DEPARTMENT: ['ORG'],
  ORG: ['ORG'],
  ASSIGNED_BATCHES: [],
};

/** The actor holds `permission` (organization-level) at a scope at least as wide as `requested`. */
export function coversScope(ctx: ActorContext, permission: string, requested: Scope): boolean {
  if (requested === 'ASSIGNED_BATCHES') return false;
  const held = ctx.holdings.get(permission);
  return ctx.eligible && !!held && COVERED_BY[requested].some((s) => held.has(s));
}

export interface GrantTarget {
  id: string;
  isDemo: boolean;
  identityVerified: boolean;
  status: string;
  /** Holds an active FOUNDER role (from the database, not the legacy Employee.role). */
  isFounder: boolean;
}

export interface PermissionRef {
  code: string;
  isSensitive: boolean;
}
export interface ScopedPermissionRef extends PermissionRef {
  scope: string;
}

export type GrantItem =
  | { kind: 'role'; role: { code: string; isProtected: boolean; isActive: boolean; permissions: ScopedPermissionRef[]; systemAssignOnly?: boolean } }
  | { kind: 'permission'; permission: PermissionRef; scope: string }
  | { kind: 'bundle'; bundle: { code: string; isProtected: boolean; permissions: ScopedPermissionRef[] } }
  | { kind: 'department'; permission: PermissionRef; departmentId: string }
  /** Setting identityVerifiedAt or changing isDemo (approved: Founder only). */
  | { kind: 'identity_verification' };

export type GrantAction = 'grant' | 'revoke';

/** Database-backed evidence supplied by the RBAC mutation service for an ADMIN delegation decision. */
export interface AdminDelegationPolicyEvidence {
  approvedRoleCode?: string | null;
  approvedFingerprint?: string | null;
  currentFingerprint?: string | null;
  approvedDepartmentPermission?: boolean;
}

const refuse = (error: string): AuthzFailure => deny(403, error);

/**
 * Wave A (A0-1): roles assigned and revoked only through the owner-run database procedure. The application refuses them
 * when the catalogue flags them (Role.systemAssignOnly) and, defensively, by code even if a caller forgot to load the flag.
 */
export const SYSTEM_ASSIGNED_ROLES: ReadonlySet<string> = new Set(['ADMIN', 'MEDIA']);
export const SYSTEM_ROLE_REFUSAL =
  'This role is assigned and revoked only through the owner-run system procedure with a recorded Founder approval, not through the application.';
const isFinance = (code: string) => code.startsWith(FINANCE_PREFIX);
const FINANCE_ROLE = 'FINANCE';

/** Protected mutations of an employee record or account (approved register 1.3 and the database Founder-target rule). */
export const EMPLOYEE_MUTATIONS = ['profile_update', 'transfer', 'deactivate', 'reactivate', 'link_account', 'unlink_account', 'change_reporting'] as const;
export type EmployeeMutation = (typeof EMPLOYEE_MUTATIONS)[number];

/**
 * Founder-record protection for every mutation of an employee record or account. Only a Founder may change the
 * Founder's profile, status, account link or reporting line. This blocks the ELEVATED_DIRECTOR holder (register 1.3:
 * "cannot unlink, deactivate, or edit the profile or roles of the Founder") and every other non-Founder, Admin
 * included. Roles and grants of a Founder are covered by assertCanGrant. The Founder may administer their own
 * record. Reading is never restricted here. The caller still needs the operation's own permission and scope.
 */
export function assertCanMutateEmployee(ctx: ActorContext, target: { id: string; isFounder: boolean }, operation: EmployeeMutation): { ok: true } | AuthzFailure {
  if (!ctx.eligible) return deny(403, AUTHZ_ERRORS.ineligible);
  if (!(EMPLOYEE_MUTATIONS as readonly string[]).includes(operation)) return deny(400, 'Unknown operation.');
  if (!target || !isUuid(target.id) || typeof target.isFounder !== 'boolean') return deny(400, 'A valid target employee is required.');
  if (target.isFounder && !ctx.isFounder) return refuse("Only the Founder can change the Founder's record or account.");
  return { ok: true };
}

/** Finance may be delegated only by the Founder or the holder of the protected ELEVATED_DIRECTOR bundle. */
function financeAllowed(ctx: ActorContext, codes: string[]): boolean {
  return !codes.some(isFinance) || ctx.isFounder || ctx.hasElevatedDirector;
}

/**
 * Decides whether the actor may grant or revoke `item` for `target`. Mirrors the database triggers and adds the
 * approved application rules the database cannot express:
 *   - scope ceiling: a grant can never be wider than the grantor's own scope (RBAC.md section 4, item 1);
 *   - rbac.roles.assign / rbac.grants.manage count only when held at ORG (approved hardening decision);
 *   - role assignment requires holding EVERY permission of the role at its scope (approved hardening decision);
 *   - identity verification is Founder-only; protected roles are never written by the application;
 *   - Finance is delegated only by the Founder or ELEVATED_DIRECTOR; Admin and HR never.
 */
export function assertCanGrant(
  ctx: ActorContext,
  target: GrantTarget,
  item: GrantItem,
  action: GrantAction = 'grant',
  adminPolicy?: AdminDelegationPolicyEvidence,
): { ok: true } | AuthzFailure {
  if (!ctx.eligible) return deny(403, AUTHZ_ERRORS.ineligible);
  if (!target || !isUuid(target.id)) return deny(400, 'A valid target employee is required.');
  if (target.id === ctx.actorId) return refuse('You cannot change your own roles, grants or verification.');
  if (action !== 'grant' && action !== 'revoke') return deny(400, 'Unknown action.');

  if (item?.kind === 'identity_verification') {
    return ctx.isFounder ? { ok: true } : refuse('Only the Founder can verify an employee identity or change demo status.');
  }

  if (target.isFounder && !ctx.isFounder) return refuse("Only a Founder can change a Founder's roles or grants.");
  if (action === 'grant' && (target.isDemo || !target.identityVerified || target.status === 'INACTIVE')) {
    return refuse('Roles and grants can be given only to verified, active, non-demo employees.');
  }

  switch (item?.kind) {
    case 'role': {
      const { role } = item;
      if (!ROLE_OR_BUNDLE_CODE.test(role?.code ?? '') || !Array.isArray(role.permissions)) return deny(400, 'Invalid role.');
      if (role.isProtected) return refuse('Protected roles are changed only by the reviewed system procedure.');
      // Wave A (A0-1): ADMIN and MEDIA are owner-controlled administrative roles. No application actor, the Founder
      // included, assigns or revokes them; the database owner runs awfishub_system_role_change with a Founder approval.
      if (role.systemAssignOnly === true || SYSTEM_ASSIGNED_ROLES.has(role.code)) return refuse(SYSTEM_ROLE_REFUSAL);
      // ADMIN actors always use the migration-managed policy path, including mixed-role identities. There is no
      // fallback to permission-coverage delegation. The service supplies evidence read inside the write transaction.
      if (ctx.roles.has('ADMIN')) {
        if (!holdsAtOrg(ctx, RBAC_ROLES_ASSIGN)) return refuse('Assigning roles requires rbac.roles.assign organization-wide.');
        if (role.code === FINANCE_ROLE) return refuse('Only the Founder or ELEVATED_DIRECTOR may assign or revoke the Finance role.');
        if (action === 'grant' && !role.isActive) return refuse('This role is not active.');
        const approved = adminPolicy?.approvedRoleCode === role.code
          && typeof adminPolicy.approvedFingerprint === 'string'
          && adminPolicy.approvedFingerprint.length > 0
          && adminPolicy.currentFingerprint === adminPolicy.approvedFingerprint;
        if (!approved) return refuse('This role is not approved for ADMIN delegation or its approved definition has changed.');
        return { ok: true };
      }
      // Approved: only the Founder or the ELEVATED_DIRECTOR holder may assign or revoke FINANCE (Admin and HR never).
      if (role.code === FINANCE_ROLE && !(ctx.isFounder || ctx.hasElevatedDirector)) {
        return refuse('Only the Founder can assign or revoke the Finance role.');
      }
      if (!holdsAtOrg(ctx, RBAC_ROLES_ASSIGN)) return refuse('Assigning roles requires rbac.roles.assign organization-wide.');
      if (action === 'revoke') return { ok: true };
      if (!role.isActive) return refuse('This role is not active.');
      if (!role.permissions.every((p) => isPermissionCode(p?.code) && isScope(p.scope))) return deny(400, 'Invalid role definition.');
      // Founder may delegate only this exact reviewed academic role catalogue. ASSIGNED_BATCHES is not
      // interpreted as a generally delegable scope; all other roles retain normal scope containment.
      if (ctx.isFounder && role.code === 'TRAINER' && holdsAtOrg(ctx, RBAC_ROLES_ASSIGN)) {
        return isApprovedTrainerRoleDefinition(role.permissions)
          ? { ok: true }
          : refuse('The TRAINER role definition is not the approved academic permission catalogue.');
      }
      if (!role.permissions.every((p) => coversScope(ctx, p.code, p.scope as Scope))) {
        return refuse('You can assign a role only if you hold every one of its permissions at its scope.');
      }
      if (!financeAllowed(ctx, role.permissions.map((p) => p.code))) return refuse('Finance access can be delegated only by the Founder.');
      return { ok: true };
    }
    case 'permission': {
      if (ctx.roles.has('ADMIN')) return refuse('ADMIN may not delegate or revoke individual permissions or bundles.');
      const { permission, scope } = item;
      if (!isPermissionCode(permission?.code) || !isScope(scope)) return deny(400, 'Invalid permission or scope.');
      if (!holdsAtOrg(ctx, RBAC_GRANTS_MANAGE)) return refuse('Granting permissions requires rbac.grants.manage organization-wide.');
      if (action === 'revoke') return { ok: true }; // revoking an existing DEPARTMENT-scoped grant stays possible
      // Approved: an individual grant never carries DEPARTMENT scope (it has no department and no approved meaning).
      // Access to a named department is a DepartmentAccessGrant.
      if (scope === 'DEPARTMENT') return deny(400, 'Use a department access grant to give access to a named department.');
      if (!coversScope(ctx, permission.code, scope)) return refuse('You cannot grant a permission beyond your own scope.');
      if (!financeAllowed(ctx, [permission.code])) return refuse('Finance access can be delegated only by the Founder.');
      return { ok: true };
    }
    case 'bundle': {
      if (ctx.roles.has('ADMIN')) return refuse('ADMIN may not delegate or revoke individual permissions or bundles.');
      const { bundle } = item;
      if (!ROLE_OR_BUNDLE_CODE.test(bundle?.code ?? '') || !Array.isArray(bundle.permissions)) return deny(400, 'Invalid bundle.');
      if (bundle.isProtected) return ctx.isFounder ? { ok: true } : refuse('Only the Founder can grant or revoke a protected bundle.');
      if (!holdsAtOrg(ctx, RBAC_GRANTS_MANAGE)) return refuse('Granting bundles requires rbac.grants.manage organization-wide.');
      if (action === 'revoke') return { ok: true };
      if (!bundle.permissions.every((p) => isPermissionCode(p?.code) && isScope(p.scope))) return deny(400, 'Invalid bundle definition.');
      if (!bundle.permissions.every((p) => coversScope(ctx, p.code, p.scope as Scope))) {
        return refuse('You can grant a bundle only if you hold every one of its permissions at its scope.');
      }
      if (!financeAllowed(ctx, bundle.permissions.map((p) => p.code))) return refuse('Finance access can be delegated only by the Founder.');
      return { ok: true };
    }
    case 'department': {
      const { permission, departmentId } = item;
      if (!isPermissionCode(permission?.code) || !isUuid(departmentId)) return deny(400, 'Invalid permission or department.');
      const capability = ctx.roles.has('ADMIN') ? RBAC_DEPARTMENT_GRANTS_MANAGE : RBAC_GRANTS_MANAGE;
      if (!holdsAtOrg(ctx, capability)) return refuse(`Department access requires ${capability} organization-wide.`);
      // The ADMIN department allowlist is deliberately empty at launch. Policy data must be supplied by the
      // transactional service; an ADMIN actor cannot fall through to ordinary permission-coverage rules.
      if (ctx.roles.has('ADMIN') && (permission.code.startsWith('rbac.') || permission.code.startsWith(FINANCE_PREFIX)
        || permission.code === 'accounts.link.manage' || permission.code === 'audit.view' || permission.isSensitive)) {
        return refuse('Sensitive permissions cannot be delegated by department.');
      }
      if (ctx.roles.has('ADMIN') && adminPolicy?.approvedDepartmentPermission !== true) {
        return refuse('This department permission is not approved for ADMIN delegation.');
      }
      if (action === 'revoke') return { ok: true };
      // Department grants are not delegable, and DEPARTMENT is covered only by ORG.
      if (!coversScope(ctx, permission.code, 'DEPARTMENT')) return refuse('You cannot grant a permission beyond your own scope.');
      if (!financeAllowed(ctx, [permission.code])) return refuse('Finance access can be delegated only by the Founder.');
      return { ok: true };
    }
    default:
      return deny(400, 'Unknown grant type.');
  }
}

// ---------------------------------------------------------------------------------------------------
// Writable fields
// ---------------------------------------------------------------------------------------------------

/**
 * Never writable through a generic request body. Sources: the approved rule "a body containing employeeId,
 * approvedById, role, authUserId, actor or status fields is rejected with 400", plus identity, verification and
 * reporting-line fields, which have their own audited operations (Founder-only verification; ReportingHistory).
 */
export const PROTECTED_FIELDS: ReadonlySet<string> = new Set([
  'id', 'employeeId', 'authUserId', 'role', 'status', 'approvedById', 'actor', 'actorId',
  'isDemo', 'identityVerifiedAt', 'identityVerifiedById', 'passwordHash',
  'reportingManagerId', 'reportingDirectorId', 'createdAt', 'updatedAt',
]);
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Self-service profile fields. DELIBERATELY EMPTY (approved decision, 7C): no self-profile allowlist has been
 * approved, so pickWritable(body, SELF_PROFILE_FIELDS) throws and a profile route cannot write anything. An explicit,
 * approved list is required before any profile-editing route is enabled. Prototype-only UI fields (e.g. "bio") are
 * not mapped to database columns.
 */
export const SELF_PROFILE_FIELDS: readonly string[] = Object.freeze([]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Returns only allow-listed fields of `body`. Any protected, unknown or dangerous key rejects the whole request
 * (400) instead of being silently dropped. A missing, empty or unsafe allowlist is a programming error and throws.
 * There is deliberately no built-in self-profile allowlist: that list is not yet approved.
 */
export function pickWritable(body: unknown, allowlist: readonly string[]): { ok: true; data: Record<string, unknown> } | AuthzFailure {
  if (!Array.isArray(allowlist) || allowlist.length === 0) throw new Error('pickWritable: an allowlist is required');
  const allowed = new Set<string>();
  for (const f of allowlist) {
    if (typeof f !== 'string' || !FIELD_SEGMENT.test(f) || DANGEROUS_KEYS.has(f) || PROTECTED_FIELDS.has(f)) {
      throw new Error('pickWritable: the allowlist contains a protected or invalid field');
    }
    allowed.add(f);
  }
  if (!isPlainObject(body)) return deny(400, AUTHZ_ERRORS.invalidBody);

  const rejected: string[] = [];
  const data: Record<string, unknown> = {};
  for (const key of Object.keys(body)) {
    if (DANGEROUS_KEYS.has(key) || PROTECTED_FIELDS.has(key) || !allowed.has(key)) {
      rejected.push(key);
      continue;
    }
    const value = body[key];
    if (value !== undefined) data[key] = value;
  }
  if (rejected.length) return deny(400, AUTHZ_ERRORS.forbiddenFields, rejected.sort());
  return { ok: true, data };
}

// ---------------------------------------------------------------------------------------------------
// Request-level orchestration (dependency-injected; authz.ts supplies the real dependencies)
// ---------------------------------------------------------------------------------------------------

export type AuthenticatedEmployee = { id: string };
export type IdentityResult = { ok: true; employee: AuthenticatedEmployee } | { ok: false; status: 401 | 403 | 503; error: string };

export type AuthzLogLabel = 'identity_failed' | 'loader_failed' | 'context_invalid';

export interface AuthorizeDeps {
  /** The verified-session identity (requireUser / resolveCurrentEmployee). Takes no request input. */
  resolveIdentity: () => Promise<IdentityResult>;
  /** Loads RBAC data for exactly this employee id. */
  loadActorData: (employeeId: string) => Promise<RawActorData>;
  /** Server-side diagnostics. Receives only a fixed label and a sanitized error class name, never data. */
  log?: (label: AuthzLogLabel, errorName: string) => void;
}

/** Sanitized error class and database error codes; never message, SQL, stack, params or row data. */
export function safeErrorName(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name)) return 'UnknownError';
  if (name !== 'PrismaClientKnownRequestError' || typeof error !== 'object' || error === null) return name;

  const prismaError = error as { code?: unknown; meta?: unknown };
  const prismaCode = typeof prismaError.code === 'string' && /^P\d{4}$/.test(prismaError.code) ? prismaError.code : null;
  const meta = typeof prismaError.meta === 'object' && prismaError.meta !== null
    ? prismaError.meta as { code?: unknown; error?: unknown }
    : null;
  const dbCode = meta?.code;
  const sqlState = typeof dbCode === 'string' && /^\d{5}$/.test(dbCode) ? dbCode : null;
  // P2028 commonly carries useful transaction timing in meta.error. Extract only fixed labels and
  // numeric durations; never log the database message, SQL, connection details or actor data.
  let transactionDetail: string | null = null;
  if (prismaCode === 'P2028' && typeof meta?.error === 'string') {
    const expired = meta.error.match(/timeout for this transaction was (\d+)\s*ms, however (\d+)\s*ms passed/i);
    if (expired) transactionDetail = `transaction_timeout_${expired[1]}ms_elapsed_${expired[2]}ms`;
    else if (/unable to start a transaction in the given time|timed out fetching a new connection from the connection pool/i.test(meta.error)) {
      transactionDetail = 'transaction_acquire_timeout';
    } else if (/transaction already closed/i.test(meta.error)) transactionDetail = 'transaction_closed';
    else transactionDetail = 'transaction_error';
  } else if (prismaCode === 'P2028') transactionDetail = 'transaction_metadata_missing';
  return [name, prismaCode, sqlState, transactionDetail].filter(Boolean).join('_');
}

function report(deps: AuthorizeDeps, label: AuthzLogLabel, errorName: string) {
  try {
    deps.log?.(label, errorName);
  } catch {
    // Logging must never change the authorization outcome.
  }
}

/** Resolves identity, loads RBAC data and builds the context. Any failure is a denial. */
export async function authorizeActor(deps: AuthorizeDeps): Promise<ContextResult> {
  let identity: IdentityResult;
  try {
    identity = await deps.resolveIdentity();
  } catch (error) {
    report(deps, 'identity_failed', safeErrorName(error));
    return deny(503, AUTHZ_ERRORS.unavailable);
  }
  if (!identity.ok) return deny(identity.status, identity.error);
  let data: RawActorData;
  try {
    data = await deps.loadActorData(identity.employee.id);
  } catch (error) {
    report(deps, 'loader_failed', safeErrorName(error));
    return deny(503, AUTHZ_ERRORS.unavailable);
  }
  const result = loadActorContext(identity.employee.id, data);
  if (!result.ok && result.status === 500) report(deps, 'context_invalid', 'InvalidContext');
  return result;
}

/** authorizeActor + requirePermission in one step. */
export async function authorizePermission(deps: AuthorizeDeps, permission: string): Promise<ContextResult> {
  const result = await authorizeActor(deps);
  if (!result.ok) return result;
  const check = requirePermission(result.ctx, permission);
  return check.ok ? result : check;
}
