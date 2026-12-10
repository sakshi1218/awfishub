// Run: node --import tsx --test src/lib/hierarchy-permission-migration.test.ts
// Milestone 8.1j: static review of the hierarchy.manage catalogue migration (the file is read, never executed) plus a
// migration-aware catalogue model: the 7B catalogue as materialized by 20261205160100_rbac_catalog, then 8.1j applied,
// then actor holdings derived exactly as authz-data does (RolePermission for roles, BundlePermission for bundles) and fed to
// the REAL 7C core. Not a PostgreSQL test: it proves what the SQL text says, not that PostgreSQL accepted it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { holdsAtOrg, hasPermission, loadActorContext, type ActorContext, type RawActorData, type RawHolding } from './authz-core';

const MIGRATIONS = path.join(process.cwd(), 'prisma', 'migrations');
const NAME = '20261208100000_hierarchy_manage_permission';
const sql = readFileSync(path.join(MIGRATIONS, NAME, 'migration.sql'), 'utf8');
const catalog7b = readFileSync(path.join(MIGRATIONS, '20261205160100_rbac_catalog', 'migration.sql'), 'utf8');
const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n'); // statements only, comments removed

test('8.1j migration: sorts after every earlier migration; only the reviewed Phase 8.3 G3 migrations follow it', () => {
  const dirs = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  assert.deepEqual(dirs.slice(dirs.indexOf(NAME)), [
    NAME,
    '20261209100000_supabase_api_lockdown',
    '20261209110000_protected_role_owner_only',
    '20261210100000_development_environment_guard', // Phase 8.3 G5
    '20261211100000_leave_half_day', // Phase 9.1 (D3)
    '20261211110000_attendance_correction_hr_guard', // Phase 9.1 follow-up 1
    '20261211120000_leave_one_stage_per_approver', // Phase 9.1 follow-up 6
    '20261211130000_manager_tasks_manage', // Phase 9.1 follow-up 2
    '20261212100000_role_system_assign_only', // Wave A, A0-1
    '20261212110000_assets', // Wave A, A1
    '20261212120000_projects', // Wave A, A2
    '20261212130000_media', // Wave A, A3
    '20261212140000_wave_a_catalog', // Wave A, A4
    '20261212150000_wave_a_fix1', // Wave A, A-FIX-1
    '20261212160000_wave_a_fix1_history_integrity', // Wave A, A-FIX-1 closure
    '20261213100000_admin_delegation_policy', // ADMIN-004B.2A
  ]);
});

test('8.1j migration: inserts exactly one permission, hierarchy.manage (module hierarchy, action manage, not sensitive), idempotently', () => {
  const inserts = code.match(/INSERT INTO "(\w+)"/g) ?? [];
  assert.deepEqual(inserts, ['INSERT INTO "Permission"', 'INSERT INTO "RolePermission"', 'INSERT INTO "BundlePermission"']);
  assert.match(code, /VALUES \(gen_random_uuid\(\), 'hierarchy\.manage', 'hierarchy', 'manage', '[^']+', false\)\s*ON CONFLICT \("code"\) DO NOTHING;/);
  assert.match(code, /ON CONFLICT \("roleId", "permissionId"\) DO NOTHING;/);
  assert.match(code, /ON CONFLICT \("bundleId", "permissionId"\) DO NOTHING;/);
  // Only the new permission code appears anywhere in the statements.
  const codes = new Set(code.match(/'[a-z_]+\.[a-z_.]+'/g));
  for (const c of Array.from(codes)) assert.ok(["'hierarchy.manage'", "'awfishub.rbac_catalog_change'"].includes(c), c);
});

test('8.1j migration: FOUNDER and ADMIN at ORG (RolePermission), ELEVATED_DIRECTOR at ORG (BundlePermission), nobody else', () => {
  const role = code.slice(code.indexOf('INSERT INTO "RolePermission"'), code.indexOf('INSERT INTO "BundlePermission"'));
  assert.match(role, /SELECT r\."id", p\."id", 'ORG'/);
  assert.match(role, /WHERE r\."code" IN \('FOUNDER', 'ADMIN'\) AND p\."code" = 'hierarchy\.manage'/);
  for (const other of ['HR', 'DIRECTOR', 'MANAGER', 'OPERATIONS_HEAD', 'EMPLOYEE', 'SALES_DIRECTOR', 'SALES_EMPLOYEE', 'FINANCE']) {
    assert.equal(new RegExp(`'${other}'`).test(code), false, `${other} never named`);
  }
  const bundle = code.slice(code.indexOf('INSERT INTO "BundlePermission"'));
  assert.match(bundle, /SELECT b\."id", p\."id", 'ORG'/);
  assert.match(bundle, /WHERE b\."code" = 'ELEVATED_DIRECTOR' AND p\."code" = 'hierarchy\.manage'/);
});

test('8.1j migration: no department grant, employee grant, assignment, UPDATE, DELETE, DDL or other table is touched', () => {
  const statements = code.replace(/DO \$\$[\s\S]*?END \$\$;/g, '').replace(/RAISE EXCEPTION[^;]*;/g, '');
  assert.doesNotMatch(statements, /\b(UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT|REVOKE)\b/i);
  assert.doesNotMatch(statements, /DepartmentAccessGrant|EmployeePermissionGrant|EmployeeRole|EmployeeBundleGrant/);
  // The self-check block only reads (SELECT/EXISTS) and raises.
  const check = code.slice(code.indexOf('DO $$'));
  assert.doesNotMatch(check.replace(/RAISE EXCEPTION[^;]*;/g, ''), /\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|CREATE|GRANT|REVOKE)\b/);
});

test('8.1j migration: unlocks the catalogue guard for its own transaction only, before the inserts, and locks it again', () => {
  const on = code.indexOf("set_config('awfishub.rbac_catalog_change', 'on', true)");
  const off = code.indexOf("set_config('awfishub.rbac_catalog_change', 'off', true)");
  assert.ok(on >= 0 && off > on);
  assert.ok(code.indexOf('INSERT INTO "Permission"') > on && code.indexOf('INSERT INTO "BundlePermission"') < off);
  assert.match(code, /RAISE EXCEPTION '8\.1j: unexpected role assignments/);
  assert.match(code, /IS DISTINCT FROM 'ADMIN:ORG,FOUNDER:ORG'/);
  assert.match(code, /FOUNDER or ELEVATED_DIRECTOR no longer covers every permission/);
});

// ---------- migration-aware catalogue model ----------

/** Permission codes the 7B catalogue migration created (its VALUES list). */
const permissions7b = Array.from(catalog7b.slice(catalog7b.indexOf('INSERT INTO "Permission"'), catalog7b.indexOf('-- ---------- Role permissions')).matchAll(/\('([a-z_]+(?:\.[a-z_]+)+)',/g), (m) => m[1]);

/** FOUNDER's 7B rows were MATERIALIZED from the permissions existing at that time; 8.1j adds its own rows. */
function catalogue(applied81j: boolean) {
  const roleRows: { role: string; permission: string; scope: string }[] = permissions7b.map((p) => ({ role: 'FOUNDER', permission: p, scope: 'ORG' }));
  for (const [r, p, s] of Array.from(catalog7b.matchAll(/\('(DIRECTOR|OPERATIONS_HEAD|ADMIN|HR|MANAGER|SALES_DIRECTOR|SALES_EMPLOYEE)',\s*'([a-z_.]+)',\s*'([A-Z_]+)'\)/g), (m) => [m[1], m[2], m[3]])) {
    roleRows.push({ role: r, permission: p, scope: s });
  }
  const bundleRows = permissions7b.map((p) => ({ bundle: 'ELEVATED_DIRECTOR', permission: p, scope: 'ORG' }));
  if (applied81j) {
    roleRows.push({ role: 'FOUNDER', permission: 'hierarchy.manage', scope: 'ORG' }, { role: 'ADMIN', permission: 'hierarchy.manage', scope: 'ORG' });
    bundleRows.push({ bundle: 'ELEVATED_DIRECTOR', permission: 'hierarchy.manage', scope: 'ORG' });
  }
  return { roleRows, bundleRows };
}

function ctxFor(roleCode: string | null, bundleCode: string | null, applied81j: boolean): ActorContext {
  const cat = catalogue(applied81j);
  const holdings: RawHolding[] = [
    ...cat.roleRows.filter((r) => r.role === roleCode).map((r) => ({ source: 'role' as const, sourceCode: r.role, permission: r.permission, scope: r.scope, isSensitive: false })),
    ...cat.bundleRows.filter((b) => b.bundle === bundleCode).map((b) => ({ source: 'bundle' as const, sourceCode: b.bundle, permission: b.permission, scope: b.scope, isSensitive: false })),
  ];
  const raw: RawActorData = {
    actor: { id: randomUUID(), status: 'ACTIVE', isDemo: false, identityVerified: true },
    roles: roleCode ? [{ code: roleCode, isProtected: roleCode === 'FOUNDER' }] : [],
    bundles: bundleCode ? [{ code: bundleCode, isProtected: true }] : [],
    holdings, departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] },
  };
  const result = loadActorContext(raw.actor.id, raw);
  assert.ok(result.ok, 'consistent fixture');
  return result.ctx;
}

test('8.1j catalogue model: the 7B catalogue has no hierarchy.manage, so the materialized FOUNDER rows lack it before 8.1j', () => {
  assert.equal(permissions7b.length, 47);
  assert.equal(permissions7b.includes('hierarchy.manage'), false);
  assert.ok(permissions7b.includes('hierarchy.view'));
  assert.equal(hasPermission(ctxFor('FOUNDER', null, false), 'hierarchy.manage'), false, 'proves the explicit FOUNDER row is needed');
});

test('8.1j catalogue model: after 8.1j, FOUNDER, ELEVATED_DIRECTOR and ADMIN hold hierarchy.manage at ORG; every other role does not', () => {
  assert.equal(holdsAtOrg(ctxFor('FOUNDER', null, true), 'hierarchy.manage'), true);
  assert.equal(holdsAtOrg(ctxFor('DIRECTOR', 'ELEVATED_DIRECTOR', true), 'hierarchy.manage'), true);
  assert.equal(holdsAtOrg(ctxFor('ADMIN', null, true), 'hierarchy.manage'), true);
  for (const role of ['HR', 'DIRECTOR', 'MANAGER', 'OPERATIONS_HEAD', 'EMPLOYEE', 'SALES_DIRECTOR', 'SALES_EMPLOYEE', 'FINANCE']) {
    assert.equal(hasPermission(ctxFor(role, null, true), 'hierarchy.manage'), false, role);
  }
});

test('8.1j catalogue model: nothing else changes: same permissions and scopes for every role, FOUNDER/ELEVATED still cover everything', () => {
  const before = catalogue(false);
  const after = catalogue(true);
  const key = (r: { permission: string; scope: string }, who: string) => `${who}|${r.permission}|${r.scope}`;
  const b = new Set(before.roleRows.map((r) => key(r, r.role)));
  const added = after.roleRows.map((r) => key(r, r.role)).filter((k) => !b.has(k)).sort();
  assert.deepEqual(added, ['ADMIN|hierarchy.manage|ORG', 'FOUNDER|hierarchy.manage|ORG']);
  assert.equal(after.bundleRows.length, permissions7b.length + 1);
  assert.equal(after.roleRows.filter((r) => r.role === 'FOUNDER').length, permissions7b.length + 1);
});
