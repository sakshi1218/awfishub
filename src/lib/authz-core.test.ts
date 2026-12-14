// Run: node --import tsx --test src/lib/authz-core.test.ts
// Milestone 7C authorization core. Fully offline: no database, no network, no environment variables.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  andWhere,
  assertCanGrant,
  assertCanMutateEmployee,
  authorizeActor,
  authorizePermission,
  canAccessRecord,
  hasPermission,
  loadActorContext,
  pickWritable,
  PROTECTED_FIELDS,
  requirePermission,
  safeErrorName,
  scopeWhere,
  SELF_PROFILE_FIELDS,
  type ActorContext,
  type AuthorizeDeps,
  type GrantTarget,
  type RawActorData,
  type RawHolding,
} from './authz-core';

// ---------- fixtures ----------

const ACTOR = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const REPORT = '33333333-3333-4333-8333-333333333333';
const INDIRECT = '44444444-4444-4444-8444-444444444444';
const STRANGER = '55555555-5555-4555-8555-555555555555';
const SAME_DEPT_PEER = '66666666-6666-4666-8666-666666666666';
const DEPT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DEPT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const h = (permission: string, scope: string, source: RawHolding['source'] = 'role', sourceCode: string | null = 'EMPLOYEE', isSensitive = false): RawHolding => ({
  source, sourceCode: source === 'grant' ? null : sourceCode, permission, scope, isSensitive,
});

function data(over: Partial<RawActorData> = {}): RawActorData {
  return {
    actor: { id: ACTOR, status: 'ACTIVE', isDemo: false, identityVerified: true },
    roles: [{ code: 'EMPLOYEE', isProtected: false }],
    bundles: [],
    holdings: [h('employees.view', 'OWN'), h('tasks.view', 'OWN'), h('leave.view', 'OWN')],
    departmentGrants: [],
    relations: { directReportIds: [], reportingTreeIds: [] },
    ...over,
  };
}

function ctxOf(d: RawActorData): ActorContext {
  const r = loadActorContext(d.actor.id, d);
  assert.ok(r.ok, `context should build: ${JSON.stringify(r)}`);
  return r.ctx;
}

// Role catalogue rows exactly as in migration 20261205160100_rbac_catalog (subset used here).
const FOUNDER_PERMS = ['rbac.roles.assign', 'rbac.grants.manage', 'employees.view', 'tasks.view', 'finance.view', 'finance.tds.view', 'leave.view'];
const founderCtx = () =>
  ctxOf(data({
    roles: [{ code: 'FOUNDER', isProtected: true }],
    holdings: FOUNDER_PERMS.map((p) => h(p, 'ORG', 'role', 'FOUNDER', p.startsWith('finance.') || p.startsWith('rbac.'))),
  }));
const adminCtx = () =>
  ctxOf(data({
    roles: [{ code: 'ADMIN', isProtected: false }],
    holdings: [
      h('rbac.roles.assign', 'ORG', 'role', 'ADMIN', true), h('rbac.department_grants.manage', 'ORG', 'role', 'ADMIN', true),
      h('employees.view', 'ORG', 'role', 'ADMIN'), h('tasks.view', 'ORG', 'role', 'ADMIN'), h('leave.view', 'ORG', 'role', 'ADMIN'),
    ],
  }));
const target = (over: Partial<GrantTarget> = {}): GrantTarget => ({ id: OTHER, isDemo: false, identityVerified: true, status: 'ACTIVE', isFounder: false, ...over });

// ---------- purity ----------

test('authz-core.ts is pure: no Prisma, database, environment, Next.js or request access', () => {
  const src = readFileSync(path.join(process.cwd(), 'src', 'lib', 'authz-core.ts'), 'utf8');
  const imports = Array.from(src.matchAll(/^import .* from '([^']+)';/gm)).map((m) => m[1]);
  assert.deepEqual(imports, ['./ids']);
  for (const banned of ['process.env', '@prisma/client', 'next/', 'headers(', 'x-dev-employee-id', 'cookies(']) {
    assert.ok(!src.includes(banned), `authz-core.ts must not reference ${banned}`);
  }
});

test('authz.ts never reads identity from the request (no headers, params, body or dev header)', () => {
  const src = readFileSync(path.join(process.cwd(), 'src', 'lib', 'authz.ts'), 'utf8');
  for (const banned of ['x-dev-employee-id', 'headers(', 'searchParams', '.json()', 'process.env', 'Employee.role', "role === 'FOUNDER'"]) {
    assert.ok(!src.includes(banned), `authz.ts must not reference ${banned}`);
  }
  assert.match(src, /resolveCurrentEmployee/);
});

// ---------- 1-3, 11, 17, 18: actor context ----------

test('1. unauthenticated actor is denied (401) and nothing is loaded', async () => {
  let loaded = 0;
  const deps: AuthorizeDeps = {
    resolveIdentity: async () => ({ ok: false, status: 401, error: 'This action requires an authenticated session.' }),
    loadActorData: async () => { loaded++; return data(); },
  };
  const r = await authorizeActor(deps);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 401);
  assert.equal(loaded, 0);
  assert.equal(loadActorContext('not-a-uuid', data()).ok, false);
});

test('2. invalid or missing employee identity is denied', async () => {
  assert.deepEqual(loadActorContext(ACTOR, null), { ok: false, status: 500, error: 'Authorization data is inconsistent; the request was refused.' });
  const missing = await authorizeActor({
    resolveIdentity: async () => ({ ok: true, employee: { id: ACTOR } }),
    loadActorData: async () => { throw new Error('authz: employee not found'); },
  });
  assert.equal(!missing.ok && missing.status, 503);
  const r = loadActorContext(ACTOR, data({ actor: { id: 'garbage', status: 'ACTIVE', isDemo: false, identityVerified: true } }));
  assert.equal(!r.ok && r.status, 500);
});

test('3. disabled or unlinked employee is denied; demo and unverified actors hold nothing', async () => {
  const inactive = loadActorContext(ACTOR, data({ actor: { id: ACTOR, status: 'INACTIVE', isDemo: false, identityVerified: true } }));
  assert.equal(!inactive.ok && inactive.status, 403);
  const unlinked = await authorizeActor({
    resolveIdentity: async () => ({ ok: false, status: 403, error: 'Your account is not linked to an active employee profile.' }),
    loadActorData: async () => data(),
  });
  assert.equal(!unlinked.ok && unlinked.status, 403);
  for (const actor of [
    { id: ACTOR, status: 'ACTIVE', isDemo: true, identityVerified: false },
    { id: ACTOR, status: 'ACTIVE', isDemo: false, identityVerified: false },
  ]) {
    const ctx = ctxOf(data({ actor, roles: [], holdings: [] }));
    assert.equal(ctx.eligible, false);
    assert.equal(requirePermission(ctx, 'employees.view').ok, false);
    assert.equal(canAccessRecord(ctx, 'employees.view', { employeeIds: [ACTOR] }), 'forbidden');
  }
});

test('11. client-supplied identity cannot override the trusted identity', async () => {
  // The loader returns data for someone else (e.g. an id taken from the request): refused.
  const r = await authorizeActor({
    resolveIdentity: async () => ({ ok: true, employee: { id: ACTOR } }),
    loadActorData: async () => data({ actor: { id: OTHER, status: 'ACTIVE', isDemo: false, identityVerified: true } }),
  });
  assert.equal(!r.ok && r.status, 500);
  // The loader is always called with the session's id, whatever the request says.
  const asked: string[] = [];
  await authorizeActor({ resolveIdentity: async () => ({ ok: true, employee: { id: ACTOR } }), loadActorData: async (id) => { asked.push(id); return data(); } });
  assert.deepEqual(asked, [ACTOR]);
  // A body naming another employee is rejected outright by pickWritable.
  assert.equal(pickWritable({ employeeId: OTHER, notes: 'x' }, ['notes']).ok, false);
});

test('17. missing permission data fails closed', () => {
  const ctx = ctxOf(data({ holdings: [] }));
  assert.equal(requirePermission(ctx, 'tasks.view').ok, false);
  assert.equal(canAccessRecord(ctx, 'tasks.view', { employeeIds: [ACTOR] }), 'forbidden');
  const s = scopeWhere(ctx, 'tasks.view', { employee: ['assignedToId'] });
  assert.equal(!s.ok && s.status, 403);
  assert.equal(requirePermission(ctx, 'not a code').ok, false);
  const noRelations = { ...data(), relations: undefined } as unknown as RawActorData;
  assert.equal(loadActorContext(ACTOR, noRelations).ok, false);
});

test('18. malformed or contradictory authorization context fails closed (500)', () => {
  const bad: RawActorData[] = [
    data({ holdings: [h('tasks.view', 'EVERYTHING')] }),
    data({ holdings: [h('DROP TABLE', 'ORG')] }),
    data({ holdings: [h('tasks.view', 'ORG', 'role', 'ADMIN')] }), // ADMIN role not held
    data({ holdings: [h('tasks.view', 'ORG', 'bundle', 'ELEVATED_DIRECTOR')] }), // bundle not held
    data({ departmentGrants: [{ permission: 'tasks.view', departmentId: 'x' }] }),
    data({ relations: { directReportIds: [REPORT], reportingTreeIds: [] } }), // direct report outside the tree
    data({ actor: { id: ACTOR, status: 'ACTIVE', isDemo: true, identityVerified: false } }), // demo with roles
    data({ roles: [{ code: 'founder', isProtected: true }] }),
    { ...data(), holdings: [null] } as unknown as RawActorData,
  ];
  for (const d of bad) {
    const r = loadActorContext(ACTOR, d);
    assert.equal(r.ok, false, JSON.stringify(d));
    assert.equal(!r.ok && r.status, 500);
  }
});

// ---------- 4, 5, 12: roles ----------

test('4. multiple roles: permissions are the union, the widest scope applies', () => {
  const ctx = ctxOf(data({
    roles: [{ code: 'MANAGER', isProtected: false }, { code: 'SALES_EMPLOYEE', isProtected: false }],
    holdings: [h('tasks.view', 'DIRECT_REPORTS', 'role', 'MANAGER'), h('tasks.view', 'OWN', 'role', 'SALES_EMPLOYEE'), h('sales.view', 'OWN', 'role', 'SALES_EMPLOYEE')],
    relations: { directReportIds: [REPORT], reportingTreeIds: [REPORT] },
  }));
  assert.ok(ctx.roles.has('MANAGER') && ctx.roles.has('SALES_EMPLOYEE'));
  assert.equal(canAccessRecord(ctx, 'tasks.view', { employeeIds: [REPORT] }), 'allow');
  assert.equal(canAccessRecord(ctx, 'sales.view', { employeeIds: [ACTOR] }), 'allow');
  assert.equal(canAccessRecord(ctx, 'sales.view', { employeeIds: [REPORT] }), 'not_found', 'sales is OWN only');
});

test('5. Founder and Admin are distinct: Admin is not Founder and lacks Founder-only authority', () => {
  const admin = adminCtx();
  const founder = founderCtx();
  assert.equal(admin.isFounder, false);
  assert.equal(founder.isFounder, true);
  assert.equal(assertCanGrant(admin, target(), { kind: 'identity_verification' }).ok, false);
  assert.equal(assertCanGrant(founder, target(), { kind: 'identity_verification' }).ok, true);
  // A legacy-role-looking label never makes someone Founder: only the active FOUNDER role does.
  const legacy = ctxOf(data({ roles: [{ code: 'DIRECTOR', isProtected: false }], holdings: [] }));
  assert.equal(legacy.isFounder, false);
});

test('12. Finance access stays restricted', () => {
  const admin = adminCtx();
  assert.equal(hasPermission(admin, 'finance.view'), false);
  assert.equal(requirePermission(admin, 'finance.tds.view').ok, false);
  assert.equal(canAccessRecord(admin, 'finance.view', { employeeIds: [ACTOR] }), 'forbidden');
  const founder = founderCtx();
  assert.equal(requirePermission(founder, 'finance.view').ok, true);
  // A Finance grant reaches exactly the granted permission.
  const finance = ctxOf(data({ roles: [{ code: 'FINANCE', isProtected: false }], holdings: [h('finance.tds.view', 'ORG', 'grant', null, true)] }));
  assert.equal(requirePermission(finance, 'finance.tds.view').ok, true);
  assert.equal(requirePermission(finance, 'finance.manage').ok, false);
});

// ---------- 6-10: record access and scope ----------

test('6. department membership alone grants no record access', () => {
  // The actor and SAME_DEPT_PEER share DEPT_A, but the actor holds tasks.view at OWN only.
  const ctx = ctxOf(data());
  assert.equal(canAccessRecord(ctx, 'tasks.view', { employeeIds: [SAME_DEPT_PEER], departmentIds: [DEPT_A] }), 'not_found');
  // DEPARTMENT scope on a role or grant row (no department attached) grants nothing beyond the actor's own records.
  const deptScoped = ctxOf(data({ holdings: [h('tasks.view', 'DEPARTMENT', 'grant')] }));
  assert.equal(canAccessRecord(deptScoped, 'tasks.view', { employeeIds: [SAME_DEPT_PEER], departmentIds: [DEPT_A] }), 'not_found');
  // An explicit department grant reaches exactly that department.
  const granted = ctxOf(data({ departmentGrants: [{ permission: 'tasks.view', departmentId: DEPT_A }] }));
  assert.equal(canAccessRecord(granted, 'tasks.view', { employeeIds: [SAME_DEPT_PEER], departmentIds: [DEPT_A] }), 'allow');
  assert.equal(canAccessRecord(granted, 'tasks.view', { employeeIds: [STRANGER], departmentIds: [DEPT_B] }), 'not_found');
});

test('7. own-record access works only with the required permission', () => {
  const ctx = ctxOf(data());
  assert.equal(canAccessRecord(ctx, 'tasks.view', { employeeIds: [ACTOR] }), 'allow');
  assert.equal(canAccessRecord(ctx, 'dailyreports.review', { employeeIds: [ACTOR] }), 'forbidden');
  assert.equal(canAccessRecord(ctx, 'tasks.view', { employeeIds: [OTHER] }), 'not_found');
});

test('8. assigned-record access respects the assignment scope (direct reports, reporting tree)', () => {
  const manager = ctxOf(data({
    roles: [{ code: 'MANAGER', isProtected: false }],
    holdings: [h('tasks.view', 'DIRECT_REPORTS', 'role', 'MANAGER')],
    relations: { directReportIds: [REPORT], reportingTreeIds: [REPORT, INDIRECT] },
  }));
  assert.equal(canAccessRecord(manager, 'tasks.view', { employeeIds: [REPORT] }), 'allow');
  assert.equal(canAccessRecord(manager, 'tasks.view', { employeeIds: [INDIRECT] }), 'not_found', 'DIRECT_REPORTS excludes indirect reports');
  // A task assigned to the actor by a stranger is reachable through the assignee field.
  assert.equal(canAccessRecord(manager, 'tasks.view', { employeeIds: [ACTOR, STRANGER] }), 'allow');
  const director = ctxOf(data({
    roles: [{ code: 'DIRECTOR', isProtected: false }],
    holdings: [h('tasks.view', 'REPORTING_TREE', 'role', 'DIRECTOR')],
    relations: { directReportIds: [REPORT], reportingTreeIds: [REPORT, INDIRECT] },
  }));
  assert.equal(canAccessRecord(director, 'tasks.view', { employeeIds: [INDIRECT] }), 'allow');
  assert.equal(canAccessRecord(director, 'tasks.view', { employeeIds: [STRANGER] }), 'not_found');
});

test('9. unauthorized record access is denied: 403 without the permission, 404 out of scope, malformed subjects never match', () => {
  const ctx = ctxOf(data());
  assert.equal(canAccessRecord(ctx, 'meetings.manage', { employeeIds: [ACTOR] }), 'forbidden');
  assert.equal(canAccessRecord(ctx, 'tasks.view', { employeeIds: [STRANGER] }), 'not_found');
  assert.equal(canAccessRecord(ctx, 'tasks.view', { employeeIds: [] }), 'not_found');
  assert.equal(canAccessRecord(ctx, 'tasks.view', { employeeIds: ['*'] }), 'not_found');
  assert.equal(canAccessRecord(ctx, 'tasks.view', null as unknown as { employeeIds: string[] }), 'not_found');
});

test('10. missing scope fails closed; scopeWhere never widens and never returns an unrestricted filter by accident', () => {
  const ctx = ctxOf(data({ relations: { directReportIds: [REPORT], reportingTreeIds: [REPORT] }, holdings: [h('tasks.view', 'DIRECT_REPORTS')] }));
  const s = scopeWhere(ctx, 'tasks.view', { employee: ['assignedToId', 'assignedById'] });
  assert.ok(s.ok);
  assert.deepEqual(s.where, { OR: [{ assignedToId: { in: [ACTOR, REPORT].sort() } }, { assignedById: { in: [ACTOR, REPORT].sort() } }] });
  // Request filters can only narrow.
  assert.deepEqual(andWhere(s.where, { status: 'OPEN' }), { AND: [s.where, { status: 'OPEN' }] });
  // Only ORG yields {}.
  const admin = adminCtx();
  const org = scopeWhere(admin, 'tasks.view', { employee: ['assignedToId'] });
  assert.ok(org.ok && Object.keys(org.where).length === 0);
  // Department grants with no department field: match nothing (never everything).
  const deptOnly = ctxOf(data({ holdings: [], departmentGrants: [{ permission: 'leave.view', departmentId: DEPT_A }] }));
  const d1 = scopeWhere(deptOnly, 'leave.view', { employee: ['employeeId'] });
  assert.ok(d1.ok);
  assert.deepEqual(d1.where, { employeeId: { in: [] } });
  const d2 = scopeWhere(deptOnly, 'leave.view', { employee: ['employeeId'], department: ['employee.departmentId'] });
  assert.ok(d2.ok);
  assert.deepEqual(d2.where, { employee: { departmentId: { in: [DEPT_A] } } });
  // Invalid or missing field configuration is a programming error.
  assert.throws(() => scopeWhere(ctx, 'tasks.view', { employee: [] }));
  assert.throws(() => scopeWhere(ctx, 'tasks.view', { employee: ['__proto__'] }));
  assert.throws(() => scopeWhere(ctx, 'tasks.view', { employee: ['OR'] }));
  assert.throws(() => scopeWhere(ctx, 'tasks.view', { employee: ['a; DROP'] }));
});

test('ASSIGNED_BATCHES is rejected by generic employee authorization and must use academic assignment checks', () => {
  const trainer = ctxOf(data({
    roles: [{ code: 'TRAINER', isProtected: false }],
    holdings: [h('academic.batches.view', 'ASSIGNED_BATCHES', 'role', 'TRAINER')],
  }));
  assert.equal(hasPermission(trainer, 'academic.batches.view'), true);
  assert.equal(requirePermission(trainer, 'academic.batches.view').ok, false);
  assert.equal(scopeWhere(trainer, 'academic.batches.view', { employee: ['employeeId'] }).ok, false);
  assert.equal(canAccessRecord(trainer, 'academic.batches.view', { employeeIds: [ACTOR] }), 'forbidden');
  assert.equal(requirePermission(founderCtx(), 'academic.batches.view').ok, false);
});

// ---------- 13-15: delegation ----------

test('13. delegation cannot exceed the actor\'s authority (permission held, scope ceiling, ORG-only management)', () => {
  const admin = adminCtx();
  assert.equal(assertCanGrant(admin, target(), { kind: 'permission', permission: { code: 'tasks.view', isSensitive: false }, scope: 'ORG' }).ok, false);
  assert.equal(assertCanGrant(admin, target(), { kind: 'permission', permission: { code: 'meetings.manage', isSensitive: false }, scope: 'OWN' }).ok, false, 'not held');
  // Scope ceiling: a REPORTING_TREE holder cannot grant ORG, and DEPARTMENT is covered only by ORG.
  const director = ctxOf(data({
    roles: [{ code: 'DIRECTOR', isProtected: false }],
    holdings: [h('rbac.grants.manage', 'ORG', 'role', 'DIRECTOR', true), h('tasks.manage', 'REPORTING_TREE', 'role', 'DIRECTOR')],
  }));
  const grant = (scope: string) => assertCanGrant(director, target(), { kind: 'permission', permission: { code: 'tasks.manage', isSensitive: false }, scope });
  assert.equal(grant('REPORTING_TREE').ok, true);
  assert.equal(grant('DIRECT_REPORTS').ok, true);
  assert.equal(grant('ORG').ok, false);
  assert.equal(grant('DEPARTMENT').ok, false);
  assert.equal(assertCanGrant(director, target(), { kind: 'department', permission: { code: 'tasks.manage', isSensitive: false }, departmentId: DEPT_A }).ok, false);
  // rbac.grants.manage held below ORG does not count.
  const narrow = ctxOf(data({ holdings: [h('rbac.grants.manage', 'REPORTING_TREE', 'grant', null, true), h('tasks.view', 'ORG', 'grant')] }));
  assert.equal(assertCanGrant(narrow, target(), { kind: 'permission', permission: { code: 'tasks.view', isSensitive: false }, scope: 'OWN' }).ok, false);
  // A department grant does not make its holder able to delegate.
  const deptHolder = ctxOf(data({ holdings: [h('rbac.grants.manage', 'ORG', 'grant', null, true)], departmentGrants: [{ permission: 'leave.view', departmentId: DEPT_A }] }));
  assert.equal(assertCanGrant(deptHolder, target(), { kind: 'permission', permission: { code: 'leave.view', isSensitive: false }, scope: 'OWN' }).ok, false);
  // Non-ADMIN role assignment retains permission-coverage delegation.
  const role = (perms: [string, string][]) => ({ kind: 'role' as const, role: { code: 'MANAGER', isProtected: false, isActive: true, permissions: perms.map(([code, scope]) => ({ code, scope, isSensitive: false })) } });
  assert.equal(assertCanGrant(admin, target(), role([['tasks.view', 'DIRECT_REPORTS']])).ok, false, 'ADMIN needs explicit policy evidence');
  assert.equal(assertCanGrant(admin, target(), role([['tasks.view', 'DIRECT_REPORTS'], ['leave.approve.manager', 'DIRECT_REPORTS']])).ok, false);
  // Finance: Admin can never delegate it; the Founder can.
  const fin = { kind: 'permission' as const, permission: { code: 'finance.view', isSensitive: true }, scope: 'ORG' };
  assert.equal(assertCanGrant(admin, target(), fin).ok, false);
  assert.equal(assertCanGrant(founderCtx(), target(), fin).ok, true);
  // Grantees must be verified, active and non-demo; Founder targets only by a Founder; protected items.
  assert.equal(assertCanGrant(admin, target({ isDemo: true, identityVerified: false }), { kind: 'permission', permission: { code: 'tasks.view', isSensitive: false }, scope: 'OWN' }).ok, false);
  assert.equal(assertCanGrant(admin, target({ status: 'INACTIVE' }), { kind: 'permission', permission: { code: 'tasks.view', isSensitive: false }, scope: 'OWN' }).ok, false);
  assert.equal(assertCanGrant(admin, target({ isFounder: true }), { kind: 'permission', permission: { code: 'tasks.view', isSensitive: false }, scope: 'OWN' }, 'revoke').ok, false);
  assert.equal(assertCanGrant(admin, target(), { kind: 'role', role: { code: 'FOUNDER', isProtected: true, isActive: true, permissions: [] } }).ok, false);
  assert.equal(assertCanGrant(founderCtx(), target(), { kind: 'role', role: { code: 'FOUNDER', isProtected: true, isActive: true, permissions: [] } }).ok, false, 'protected roles: system procedure only');
  const bundle = { kind: 'bundle' as const, bundle: { code: 'ELEVATED_DIRECTOR', isProtected: true, permissions: [] } };
  assert.equal(assertCanGrant(admin, target(), bundle).ok, false);
  assert.equal(assertCanGrant(founderCtx(), target(), bundle).ok, true);
});

test('ADMIN delegates approved EMPLOYEE without holding its business permissions and may revoke symmetrically', () => {
  const employeeRole = { kind: 'role' as const, role: { code: 'EMPLOYEE', isProtected: false, isActive: true, permissions: [
    { code: 'projects.view', scope: 'OWN', isSensitive: false }, { code: 'leave.request', scope: 'OWN', isSensitive: false },
  ] } };
  const approval = { approvedRoleCode: 'EMPLOYEE', approvedFingerprint: 'approved-hash', currentFingerprint: 'approved-hash' };
  const admin = ctxOf(data({ roles: [{ code: 'ADMIN', isProtected: false }], holdings: [h('rbac.roles.assign', 'ORG', 'role', 'ADMIN', true)] }));
  assert.equal(assertCanGrant(admin, target(), employeeRole, 'grant', approval).ok, true);
  assert.equal(assertCanGrant(admin, target(), employeeRole, 'revoke', approval).ok, true);
  const scopedAdmin = ctxOf(data({ roles: [{ code: 'ADMIN', isProtected: false }], holdings: [h('rbac.roles.assign', 'OWN', 'role', 'ADMIN', true)] }));
  assert.equal(assertCanGrant(scopedAdmin, target(), employeeRole, 'grant', approval).ok, false, 'delegation capability must be ORG scoped');
});

test('ADMIN role delegation fails closed for absent allowlist entries and fingerprint mismatches', () => {
  const role = { kind: 'role' as const, role: { code: 'EMPLOYEE', isProtected: false, isActive: true, permissions: [] } };
  assert.equal(assertCanGrant(adminCtx(), target(), role, 'grant').ok, false, 'missing policy row is not legacy permission-coverage authority');
  assert.equal(assertCanGrant(adminCtx(), target(), role, 'grant', { approvedRoleCode: 'EMPLOYEE', approvedFingerprint: 'old', currentFingerprint: 'new' }).ok, false);
  const otherRole = { kind: 'role' as const, role: { ...role.role, code: 'HR' } };
  assert.equal(assertCanGrant(adminCtx(), target(), otherRole, 'grant', { approvedRoleCode: 'EMPLOYEE', approvedFingerprint: 'same', currentFingerprint: 'same' }).ok, false);
});

test('Founder may assign and revoke only the exact approved TRAINER permission catalogue', () => {
  const permissions = [
    'academic.attendance.record','academic.attendance.view','academic.batches.view',
    'academic.sessions.schedule','academic.sessions.view','academic.students.view',
    'academic.progress.view','academic.progress.update','academic.assessments.view','academic.assessments.manage',
    'academic.results.view','academic.results.grade','academic.results.release','academic.reports.view',
  ].map((code) => ({ code, scope: 'ASSIGNED_BATCHES', isSensitive: false }));
  const trainerRole = { kind: 'role' as const, role: { code: 'TRAINER', isProtected: false, isActive: true, permissions } };
  const founder = founderCtx();
  assert.equal(assertCanGrant(founder, target(), trainerRole, 'grant').ok, true);
  assert.equal(assertCanGrant(founder, target(), trainerRole, 'revoke').ok, true);
  for (const modified of [
    [...permissions, { code: 'academic.sessions.manage', scope: 'ORG', isSensitive: false }],
    permissions.slice(1),
    permissions.map((p, i) => i === 0 ? { ...p, scope: 'ORG' } : p),
  ]) assert.equal(assertCanGrant(founder, target(), { ...trainerRole, role: { ...trainerRole.role, permissions: modified } }).ok, false);
  for (const actor of [adminCtx(), ctxOf(data()), ctxOf(data({ roles: [{ code:'HR',isProtected:false }], holdings:[h('rbac.roles.assign','ORG','role','HR')] })), ctxOf(data({ roles:[{code:'TRAINER',isProtected:false}], holdings:[h('rbac.roles.assign','ORG','role','TRAINER')] }))]) {
    assert.equal(assertCanGrant(actor, target(), trainerRole, 'grant').ok, false);
  }
  const unverified = ctxOf(data({ actor:{ id: ACTOR,status:'ACTIVE',isDemo:false,identityVerified:false }, roles:[], holdings:[] }));
  assert.equal(assertCanGrant(unverified, target(), trainerRole).ok, false, 'unverified actor is ineligible');
  const inactive = loadActorContext(ACTOR, data({ actor:{ id: ACTOR,status:'INACTIVE',isDemo:false,identityVerified:true }, roles:[], holdings:[] }));
  assert.equal(inactive.ok, false, 'inactive actor is rejected by the authorization loader');
});

test('an ADMIN mixed-role actor cannot use non-ADMIN holdings to bypass delegation policy', () => {
  const mixed = ctxOf(data({
    roles: [{ code: 'ADMIN', isProtected: false }, { code: 'DIRECTOR', isProtected: false }],
    holdings: [h('rbac.roles.assign', 'ORG', 'role', 'ADMIN', true), h('projects.view', 'ORG', 'role', 'DIRECTOR')],
  }));
  const role = { kind: 'role' as const, role: { code: 'HR', isProtected: false, isActive: true, permissions: [{ code: 'projects.view', scope: 'ORG', isSensitive: false }] } };
  assert.equal(assertCanGrant(mixed, target(), role).ok, false);
});

test('ADMIN department grants and revocations fail closed when the migration allowlist is empty or unavailable', () => {
  const item = { kind: 'department' as const, permission: { code: 'tasks.view', isSensitive: false }, departmentId: DEPT_A };
  for (const action of ['grant', 'revoke'] as const) {
    assert.equal(assertCanGrant(adminCtx(), target(), item, action).ok, false);
    assert.equal(assertCanGrant(adminCtx(), target(), item, action, { approvedDepartmentPermission: false }).ok, false);
  }
});

test('14. Admin cannot set Founder-only identityVerifiedAt (or demo status); nor can an ELEVATED_DIRECTOR holder', () => {
  assert.equal(assertCanGrant(adminCtx(), target({ identityVerified: false }), { kind: 'identity_verification' }).ok, false);
  const elevated = ctxOf(data({
    roles: [{ code: 'DIRECTOR', isProtected: false }],
    bundles: [{ code: 'ELEVATED_DIRECTOR', isProtected: true }],
    holdings: [h('rbac.grants.manage', 'ORG', 'bundle', 'ELEVATED_DIRECTOR', true)],
  }));
  assert.equal(elevated.isFounder, false);
  assert.equal(assertCanGrant(elevated, target({ identityVerified: false }), { kind: 'identity_verification' }).ok, false);
  assert.equal(assertCanGrant(founderCtx(), target({ identityVerified: false }), { kind: 'identity_verification' }).ok, true);
  // pickWritable never lets identity fields through, whatever the allowlist says.
  assert.throws(() => pickWritable({ identityVerifiedAt: 'now' }, ['identityVerifiedAt']));
  assert.equal(pickWritable({ identityVerifiedAt: 'now' }, ['phone']).ok, false);
});

test('15. self-escalation is denied (no self grant, assignment, revocation or verification, even for the Founder)', () => {
  const self = target({ id: ACTOR });
  for (const ctx of [adminCtx(), founderCtx()]) {
    assert.equal(assertCanGrant(ctx, self, { kind: 'permission', permission: { code: 'tasks.view', isSensitive: false }, scope: 'OWN' }).ok, false);
    assert.equal(assertCanGrant(ctx, self, { kind: 'role', role: { code: 'HR', isProtected: false, isActive: true, permissions: [] } }).ok, false);
    assert.equal(assertCanGrant(ctx, self, { kind: 'permission', permission: { code: 'tasks.view', isSensitive: false }, scope: 'OWN' }, 'revoke').ok, false);
    assert.equal(assertCanGrant(ctx, self, { kind: 'identity_verification' }).ok, false);
  }
  // An ineligible actor can grant nothing.
  const demo = ctxOf(data({ actor: { id: ACTOR, status: 'ACTIVE', isDemo: true, identityVerified: false }, roles: [], holdings: [] }));
  assert.equal(assertCanGrant(demo, target(), { kind: 'identity_verification' }).ok, false);
});

// ---------- 16: writable fields ----------

test('16. pickWritable blocks protected, unknown and dangerous fields and rejects instead of dropping', () => {
  const ok = pickWritable({ phone: '123', avatarUrl: 'x' }, ['phone', 'avatarUrl']);
  assert.deepEqual(ok, { ok: true, data: { phone: '123', avatarUrl: 'x' } });
  for (const field of ['employeeId', 'approvedById', 'role', 'authUserId', 'status', 'actorId', 'isDemo', 'reportingManagerId', 'id']) {
    const r = pickWritable({ phone: '1', [field]: 'x' }, ['phone']);
    assert.equal(r.ok, false, field);
    assert.equal(!r.ok && r.status, 400);
    assert.deepEqual(!r.ok && r.fields, [field]);
  }
  assert.equal(pickWritable({ unknown: 1 }, ['phone']).ok, false, 'unknown fields are rejected');
  assert.equal(pickWritable(JSON.parse('{"__proto__": {"polluted": true}}'), ['phone']).ok, false);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  for (const body of [null, [], 'x', 5, new Date()]) assert.equal(pickWritable(body, ['phone']).ok, false);
  // The allowlist itself is validated: missing, empty or containing protected fields throws (fails closed).
  assert.throws(() => pickWritable({}, []));
  assert.throws(() => pickWritable({}, undefined as unknown as string[]));
  assert.throws(() => pickWritable({}, ['role']));
  assert.throws(() => pickWritable({}, ['__proto__']));
  assert.ok(PROTECTED_FIELDS.has('authUserId') && PROTECTED_FIELDS.has('identityVerifiedAt'));
});

// ---------- orchestration ----------

test('authorizePermission: 403 without the permission, context with it; loader failures are 503', async () => {
  const deps = (d: RawActorData): AuthorizeDeps => ({ resolveIdentity: async () => ({ ok: true, employee: { id: ACTOR } }), loadActorData: async () => d });
  const denied = await authorizePermission(deps(data()), 'rbac.view');
  assert.equal(!denied.ok && denied.status, 403);
  const allowed = await authorizePermission(deps(data()), 'tasks.view');
  assert.ok(allowed.ok && allowed.ctx.actorId === ACTOR);
  const broken = await authorizeActor({ resolveIdentity: async () => { throw new Error('boom'); }, loadActorData: async () => data() });
  assert.equal(!broken.ok && broken.status, 503);
});

// ---------- 7C follow-up: approved decisions A-F ----------

const FOUNDER_ID = '77777777-7777-4777-8777-777777777777';
const elevatedCtx = () =>
  ctxOf(data({
    roles: [{ code: 'DIRECTOR', isProtected: false }],
    bundles: [{ code: 'ELEVATED_DIRECTOR', isProtected: true }],
    holdings: ['rbac.roles.assign', 'rbac.grants.manage', 'employees.view', 'employees.manage', 'accounts.link.manage', 'finance.view', 'tasks.view']
      .map((p) => h(p, 'ORG', 'bundle', 'ELEVATED_DIRECTOR', p.startsWith('rbac.') || p.startsWith('finance.') || p.startsWith('accounts.'))),
  }));
const adminManageCtx = () =>
  ctxOf(data({
    roles: [{ code: 'ADMIN', isProtected: false }],
    holdings: [h('rbac.roles.assign', 'ORG', 'role', 'ADMIN', true), h('rbac.grants.manage', 'ORG', 'role', 'ADMIN', true),
      h('employees.view', 'ORG', 'role', 'ADMIN'), h('employees.manage', 'ORG', 'role', 'ADMIN')],
  }));

test('A. an individual grant with DEPARTMENT scope is rejected; department access uses a department grant', () => {
  const founder = founderCtx();
  const deptGrant = { kind: 'permission' as const, permission: { code: 'tasks.view', isSensitive: false }, scope: 'DEPARTMENT' };
  for (const ctx of [founder, adminCtx()]) {
    const r = assertCanGrant(ctx, target(), deptGrant);
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.status, ctx.roles.has('ADMIN') ? 403 : 400);
  }
  assert.equal(assertCanGrant(founder, target(), deptGrant, 'revoke').ok, true, 'an existing DEPARTMENT-scoped grant can still be revoked');
  assert.equal(assertCanGrant(founder, target(), { kind: 'department', permission: { code: 'tasks.view', isSensitive: false }, departmentId: DEPT_A }).ok, true);
  // A DEPARTMENT-scoped role or bundle permission still resolves to the actor's own records only (unchanged).
  const ctx = ctxOf(data({ holdings: [h('tasks.view', 'DEPARTMENT')] }));
  assert.equal(canAccessRecord(ctx, 'tasks.view', { employeeIds: [ACTOR] }), 'allow');
  assert.equal(canAccessRecord(ctx, 'tasks.view', { employeeIds: [SAME_DEPT_PEER], departmentIds: [DEPT_A] }), 'not_found');
});

test('B. reporting tree: the core never reaches beyond the loader-provided tree (assignees of assignees stay out)', () => {
  // The loader includes the reportingDirectorId assignee (REPORT) but not that assignee's own report (INDIRECT).
  const director = ctxOf(data({
    roles: [{ code: 'DIRECTOR', isProtected: false }],
    holdings: [h('employees.view', 'REPORTING_TREE', 'role', 'DIRECTOR')],
    relations: { directReportIds: [], reportingTreeIds: [REPORT] },
  }));
  assert.equal(canAccessRecord(director, 'employees.view', { employeeIds: [REPORT] }), 'allow');
  assert.equal(canAccessRecord(director, 'employees.view', { employeeIds: [INDIRECT] }), 'not_found');
});

test('C. FINANCE role: only the Founder or ELEVATED_DIRECTOR may assign or revoke it; Admin and HR never', () => {
  const finance = { kind: 'role' as const, role: { code: 'FINANCE', isProtected: false, isActive: true, permissions: [] } };
  for (const action of ['grant', 'revoke'] as const) {
    assert.equal(assertCanGrant(adminCtx(), target(), finance, action).ok, false, `admin ${action}`);
    assert.equal(assertCanGrant(founderCtx(), target(), finance, action).ok, true, `founder ${action}`);
    assert.equal(assertCanGrant(elevatedCtx(), target(), finance, action).ok, true, `elevated ${action}`);
  }
  const hr = ctxOf(data({ roles: [{ code: 'HR', isProtected: false }], holdings: [h('rbac.roles.assign', 'ORG', 'grant', null, true), h('employees.manage', 'ORG', 'role', 'HR')] }));
  assert.equal(assertCanGrant(hr, target(), finance).ok, false);
  // Holding Finance does not confer authority to delegate it.
  const financeUser = ctxOf(data({
    roles: [{ code: 'FINANCE', isProtected: false }],
    holdings: [h('finance.view', 'ORG', 'grant', null, true), h('rbac.grants.manage', 'ORG', 'grant', null, true)],
  }));
  assert.equal(assertCanGrant(financeUser, target(), { kind: 'permission', permission: { code: 'finance.view', isSensitive: true }, scope: 'ORG' }).ok, false);
  // Existing rule kept: ELEVATED_DIRECTOR may delegate a Finance permission it holds.
  assert.equal(assertCanGrant(elevatedCtx(), target(), { kind: 'permission', permission: { code: 'finance.view', isSensitive: true }, scope: 'ORG' }).ok, true);
});

test('D. self-profile allowlist stays empty: profile writes are impossible until a list is approved', () => {
  assert.equal(SELF_PROFILE_FIELDS.length, 0);
  assert.ok(Object.isFrozen(SELF_PROFILE_FIELDS));
  assert.throws(() => pickWritable({ phone: '1' }, SELF_PROFILE_FIELDS));
});

test('E. Founder-record protection: reads allowed; mutations by non-Founders refused centrally', () => {
  const founderRecord = { employeeIds: [FOUNDER_ID], isFounderRecord: true };
  const elevated = elevatedCtx();
  const admin = adminManageCtx();
  // Reading the Founder's record is not blocked.
  assert.equal(canAccessRecord(elevated, 'employees.view', founderRecord), 'allow');
  assert.equal(canAccessRecord(admin, 'employees.view', founderRecord), 'allow');
  // Writing it is refused for ELEVATED_DIRECTOR and Admin despite ORG employees.manage.
  assert.equal(canAccessRecord(elevated, 'employees.manage', founderRecord, 'write'), 'forbidden');
  assert.equal(canAccessRecord(admin, 'employees.manage', founderRecord, 'write'), 'forbidden');
  // Other records stay writable for them; a write without the resolved flag fails closed.
  assert.equal(canAccessRecord(elevated, 'employees.manage', { employeeIds: [OTHER], isFounderRecord: false }, 'write'), 'allow');
  assert.equal(canAccessRecord(elevated, 'employees.manage', { employeeIds: [OTHER] }, 'write'), 'forbidden');
  assert.equal(canAccessRecord(elevated, 'employees.manage', { employeeIds: [OTHER], isFounderRecord: false }, 'delete' as never), 'forbidden');
  // Profile, deactivation, account link and reporting line of the Founder: refused for non-Founders.
  for (const op of ['profile_update', 'transfer', 'deactivate', 'reactivate', 'link_account', 'unlink_account', 'change_reporting'] as const) {
    assert.equal(assertCanMutateEmployee(elevated, { id: FOUNDER_ID, isFounder: true }, op).ok, false, `elevated ${op}`);
    assert.equal(assertCanMutateEmployee(admin, { id: FOUNDER_ID, isFounder: true }, op).ok, false, `admin ${op}`);
    assert.equal(assertCanMutateEmployee(elevated, { id: OTHER, isFounder: false }, op).ok, true, `elevated ${op} on others`);
  }
  assert.equal(assertCanMutateEmployee(elevated, { id: FOUNDER_ID, isFounder: true }, 'delete' as never).ok, false);
  // Roles and grants of the Founder: refused for ELEVATED_DIRECTOR and Admin (grant and revoke).
  const founderTarget = target({ id: FOUNDER_ID, isFounder: true });
  const perm = { kind: 'permission' as const, permission: { code: 'tasks.view', isSensitive: false }, scope: 'ORG' };
  const role = { kind: 'role' as const, role: { code: 'DIRECTOR', isProtected: false, isActive: true, permissions: [] } };
  for (const ctx of [elevated, admin]) {
    for (const action of ['grant', 'revoke'] as const) {
      assert.equal(assertCanGrant(ctx, founderTarget, perm, action).ok, false);
      assert.equal(assertCanGrant(ctx, founderTarget, role, action).ok, false);
    }
  }
  // The Founder administers their own record and account (approved), but still cannot grant to themselves.
  const founderSelf = ctxOf(data({
    actor: { id: FOUNDER_ID, status: 'ACTIVE', isDemo: false, identityVerified: true },
    roles: [{ code: 'FOUNDER', isProtected: true }],
    holdings: [h('employees.manage', 'ORG', 'role', 'FOUNDER'), h('rbac.grants.manage', 'ORG', 'role', 'FOUNDER', true)],
  }));
  assert.equal(canAccessRecord(founderSelf, 'employees.manage', founderRecord, 'write'), 'allow');
  assert.equal(assertCanMutateEmployee(founderSelf, { id: FOUNDER_ID, isFounder: true }, 'profile_update').ok, true);
  assert.equal(assertCanMutateEmployee(founderSelf, { id: FOUNDER_ID, isFounder: true }, 'transfer').ok, true);
  assert.equal(assertCanGrant(founderSelf, target({ id: FOUNDER_ID, isFounder: true }), perm).ok, false);
});

test('F. diagnostics: only a fixed label and the error class name are logged; clients get fixed messages', async () => {
  const logged: string[] = [];
  const secretError = new Error('connection to postgresql://user:hunter2@db/awfishub failed for employee 1111');
  const r = await authorizeActor({
    resolveIdentity: async () => ({ ok: true, employee: { id: ACTOR } }),
    loadActorData: async () => { throw secretError; },
    log: (label, name) => logged.push(`${label}:${name}`),
  });
  assert.deepEqual(r, { ok: false, status: 503, error: 'Authorization is temporarily unavailable.' });
  assert.deepEqual(logged, ['loader_failed:Error']);
  assert.ok(!JSON.stringify(r).includes('hunter2') && !logged.join().includes('hunter2'));
  // Hostile error names are not passed through.
  const odd = new Error('x');
  odd.name = 'Bad name; DROP TABLE';
  assert.equal(safeErrorName(odd), 'UnknownError');
  assert.equal(safeErrorName('string thrown'), 'UnknownError');
  // An invalid context is logged by label only; a throwing logger never changes the outcome.
  const r2 = await authorizeActor({
    resolveIdentity: async () => ({ ok: true, employee: { id: ACTOR } }),
    loadActorData: async () => data({ holdings: [h('tasks.view', 'EVERYTHING')] }),
    log: () => { throw new Error('logger down'); },
  });
  assert.equal(!r2.ok && r2.status, 500);
});

test('P2028 diagnostics report only transaction timing metadata', async () => {
  const logged: string[] = [];
  const transactionError = Object.assign(new Error('private employee details'), {
    name: 'PrismaClientKnownRequestError',
    code: 'P2028',
    meta: {
      error: 'Transaction already closed: timeout for this transaction was 5000 ms, however 5214 ms passed since the start; employee=secret-id',
    },
  });
  const result = await authorizeActor({
    resolveIdentity: async () => ({ ok: true, employee: { id: ACTOR } }),
    loadActorData: async () => { throw transactionError; },
    log: (label, name) => logged.push(`${label}:${name}`),
  });
  assert.equal(!result.ok && result.status, 503);
  assert.deepEqual(logged, ['loader_failed:PrismaClientKnownRequestError_P2028_transaction_timeout_5000ms_elapsed_5214ms']);
  assert.ok(!logged.join().includes('secret-id'));
  const acquireError = Object.assign(new Error('private connection details'), {
    name: 'PrismaClientKnownRequestError',
    code: 'P2028',
    meta: { error: 'Unable to start a transaction in the given time.' },
  });
  assert.equal(safeErrorName(acquireError), 'PrismaClientKnownRequestError_P2028_transaction_acquire_timeout');
});

test('ADMIN cannot use legacy or mixed-role direct permission and bundle delegation', () => {
  const mixed = ctxOf(data({ roles: [{ code: 'ADMIN', isProtected: false }, { code: 'DIRECTOR', isProtected: false }], holdings: [h('rbac.grants.manage', 'ORG', 'role', 'DIRECTOR', true), h('tasks.view', 'ORG', 'role', 'DIRECTOR')] }));
  const permission = { kind: 'permission' as const, permission: { code: 'tasks.view', isSensitive: false }, scope: 'ORG' };
  const bundle = { kind: 'bundle' as const, bundle: { code: 'ORDINARY', isProtected: false, permissions: [] } };
  for (const item of [permission, bundle]) for (const action of ['grant', 'revoke'] as const) assert.equal(assertCanGrant(mixed, target(), item, action).ok, false);
  const department = { kind: 'department' as const, permission: { code: 'tasks.view', isSensitive: false }, departmentId: DEPT_A };
  assert.equal(assertCanGrant(mixed, target(), department, 'grant', { approvedDepartmentPermission: true }).ok, false, 'legacy management capability is insufficient');
  assert.equal(assertCanGrant(adminCtx(), target(), department, 'grant', { approvedDepartmentPermission: true }).ok, true, 'new capability plus approval and coverage is required');
});
