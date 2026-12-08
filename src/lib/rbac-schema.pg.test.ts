// Real-PostgreSQL tests for the Milestone 7B RBAC database rules (CHECK constraints, unique
// indexes and triggers in prisma/migrations/20261205160000_rbac_schema and the catalogue in
// 20261205160100_rbac_catalog).
// Opt-in only: skipped unless AWFISHUB_PG_TEST_URL is set, and refuses any target other than the
// disposable local database awfishub_migration_check. It writes test rows (employeeId RBT-<run>-*) there.
// Milestone 8.1l: every Employee and Department it creates is recorded in a run-scoped PgFixtureLedger; after() revokes
// their roles and grants, revokes their live link tokens, deactivates them and deletes (or, if a permanent department
// grant keeps it, deactivates) the recorded departments. Leave requests, leave approvals, attendance corrections, revoked
// assignments and audit rows are permanent history by design and stay.
//   AWFISHUB_PG_TEST_URL=<postgresql://...localhost:5432/awfishub_migration_check> \
//     node --import tsx --test src/lib/rbac-schema.pg.test.ts
// Raw SQL only, so the tests exercise the database rules themselves (and need no regenerated client).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { assertFixturesClean, checkPgTestUrl, connectPgTest, isSystemAssignedRole, ownerAssignRole, PgFixtureLedger, pgTestSkip, PG_TEST_ENV } from './pg-test-harness';
import { APPROVED_LEGACY_FIXTURE_IDS, unapprovedAssignmentsSql } from './pg-fixture-classification';

// Protected harness (H0-R1): the URL is validated before connecting (exact database, localhost,
// plain non-reserved owner login, no extra parameters) and the live session is verified
// (database, login, port, not superuser) before any statement runs.
const rawUrl = process.env[PG_TEST_ENV.owner];
const targetUrl = rawUrl ? checkPgTestUrl('owner', rawUrl, { connectionLimit: 10 }) : undefined;

const skip = pgTestSkip(process.env, ['owner']);
let db: PrismaClient;
const ledger = new PgFixtureLedger('rbac-schema');

before(async () => {
  if (!targetUrl) return;
  db = await connectPgTest('owner', targetUrl);
});
after(async () => {
  if (!db) return;
  try {
    const report = await ledger.cleanup(db);
    console.log(`# cleanup ${JSON.stringify(report)}`);
    assertFixturesClean(report);
  } finally {
    await db.$disconnect();
  }
});

// ---------- helpers ----------

const exec = (sql: string, ...values: unknown[]) => db.$executeRawUnsafe(sql, ...values);
const rows = <T>(sql: string, ...values: unknown[]) => db.$queryRawUnsafe<T[]>(sql, ...values);

/** Asserts the statement fails with a database rule whose text matches `pattern`. */
async function refused(promise: Promise<unknown>, pattern: RegExp) {
  await assert.rejects(promise, (err: unknown) => {
    const text = String((err as Error)?.message ?? err);
    assert.match(text, pattern);
    return true;
  });
}

type Emp = { id: string };

async function employee(opts: { verified?: boolean; demo?: boolean; status?: string } = {}): Promise<Emp> {
  const id = ledger.trackEmployee(randomUUID()); // registered before the INSERT
  const code = ledger.code('RBT-');
  const t = code.slice(4);
  const verified = opts.verified ?? !opts.demo;
  await exec(
    `INSERT INTO "Employee" ("id", "employeeId", "name", "email", "designation", "status", "isDemo", "identityVerifiedAt", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', $5, $6, ${verified ? 'now()' : 'NULL'}, now())`,
    id, code, `RBAC Test ${t}`, `rbt-${t}@example.test`, opts.status ?? 'ACTIVE', opts.demo ?? false,
  );
  return { id };
}

const idOf = async (table: 'Role' | 'Permission' | 'PermissionBundle', code: string) => {
  const [row] = await rows<{ id: string }>(`SELECT "id"::text AS id FROM "${table}" WHERE "code" = $1`, code);
  assert.ok(row, `${table} ${code} exists`);
  return row.id;
};

async function assignRole(emp: Emp, role: string, by: Emp | null, extra: { validFrom?: string; validTo?: string } = {}) {
  const id = randomUUID();
  await exec(
    `INSERT INTO "EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom", "validTo")
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'test assignment', ${extra.validFrom ?? 'now()'}, ${extra.validTo ?? 'NULL'})`,
    id, emp.id, await idOf('Role', role), by?.id ?? null,
  );
  return id;
}

async function grantPermission(emp: Emp, code: string, by: Emp, extra: { validFrom?: string; validTo?: string } = {}) {
  const id = randomUUID();
  await exec(
    `INSERT INTO "EmployeePermissionGrant" ("id", "employeeId", "permissionId", "scope", "grantedById", "reason", "validFrom", "validTo")
     VALUES ($1::uuid, $2::uuid, $3::uuid, 'ORG', $4::uuid, 'test grant', ${extra.validFrom ?? 'now()'}, ${extra.validTo ?? 'NULL'})`,
    id, emp.id, await idOf('Permission', code), by.id,
  );
  return id;
}

async function grantBundle(emp: Emp, code: string, by: Emp) {
  const id = randomUUID();
  await exec(
    `INSERT INTO "EmployeeBundleGrant" ("id", "employeeId", "bundleId", "grantedById", "reason")
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'test bundle grant')`,
    id, emp.id, await idOf('PermissionBundle', code), by.id,
  );
  return id;
}

async function grantDepartment(emp: Emp, departmentId: string, code: string, by: Emp) {
  const id = randomUUID();
  await exec(
    `INSERT INTO "DepartmentAccessGrant" ("id", "employeeId", "departmentId", "permissionId", "grantedById", "reason")
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'test department grant')`,
    id, emp.id, departmentId, await idOf('Permission', code), by.id,
  );
  return id;
}

const revoke = (table: string, id: string, by: Emp | null, reason = 'test revocation') =>
  exec(`UPDATE "${table}" SET "revokedAt" = now(), "revokedById" = $2::uuid, "revokeReason" = $3 WHERE "id" = $1::uuid`, id, by?.id ?? null, reason);

const holds = async (emp: Emp, code: string) =>
  (await rows<{ h: boolean }>(`SELECT rbac_holds_code($1::uuid, $2) AS h`, emp.id, code))[0].h;

async function department() {
  const id = ledger.trackDepartment(randomUUID()); // registered before the INSERT
  await exec(`INSERT INTO "Department" ("id", "name", "code", "updatedAt") VALUES ($1::uuid, $2, $3, now())`, id, `RBT Dept ${ledger.runId} ${id.slice(0, 8)}`, `RBT${id.slice(0, 6)}`);
  return id;
}

/** A small organization: Founder (system role), Shubham-style elevated Director, Admin, HR, Manager, Employee. */
async function org() {
  const founder = await employee();
  await assignRole(founder, 'FOUNDER', null);
  const elevated = await employee();
  await assignRole(elevated, 'DIRECTOR', founder);
  await grantBundle(elevated, 'ELEVATED_DIRECTOR', founder);
  const director = await employee();
  await assignRole(director, 'DIRECTOR', founder);
  const admin = await employee();
  // Wave A (A0-1): ADMIN is system-assigned where 20261212100000 is applied: owner-run procedure, Founder approver.
  if (await isSystemAssignedRole(db, 'ADMIN')) await ownerAssignRole(db, admin.id, 'ADMIN', founder.id, 'test assignment');
  else await assignRole(admin, 'ADMIN', founder);
  const hr = await employee();
  await assignRole(hr, 'HR', founder);
  const manager = await employee();
  await assignRole(manager, 'MANAGER', founder);
  const staff = await employee();
  await assignRole(staff, 'EMPLOYEE', founder);
  return { founder, elevated, director, admin, hr, manager, staff };
}

// ---------- catalogue ----------

test('catalogue: roles, protected bundle and Finance separation', { skip }, async () => {
  const roles = (await rows<{ code: string }>('SELECT "code" FROM "Role" ORDER BY 1')).map((r) => r.code);
  const waveA = roles.includes('MEDIA'); // Wave A catalogue (20261212140000) adds MEDIA and 6 permissions
  assert.deepEqual(roles, ['ADMIN', 'DIRECTOR', 'EMPLOYEE', 'FINANCE', 'FOUNDER', 'HR', 'MANAGER', ...(waveA ? ['MEDIA'] : []), 'OPERATIONS_HEAD', 'SALES_DIRECTOR', 'SALES_EMPLOYEE']);
  const [bundle] = await rows<{ isProtected: boolean; n: number }>(
    `SELECT b."isProtected", (SELECT count(*)::int FROM "BundlePermission" bp WHERE bp."bundleId" = b."id") AS n FROM "PermissionBundle" b WHERE b."code" = 'ELEVATED_DIRECTOR'`);
  const [{ total }] = await rows<{ total: number }>('SELECT count(*)::int AS total FROM "Permission"');
  assert.equal(bundle.isProtected, true);
  // Approved Wave A decision: ELEVATED_DIRECTOR is NOT expanded; it keeps its 48 permissions (all but the 6 Wave A ones).
  assert.equal(bundle.n, waveA ? total - 6 : total, 'ELEVATED_DIRECTOR covers every pre-Wave-A permission');

  const financeLike = (role: string) => rows<{ code: string }>(
    `SELECT p."code" FROM "RolePermission" rp JOIN "Role" r ON r."id" = rp."roleId" JOIN "Permission" p ON p."id" = rp."permissionId"
     WHERE r."code" = $1 AND (p."code" LIKE 'finance.%' OR p."code" = 'accounts.link.manage')`, role);
  for (const role of ['ADMIN', 'DIRECTOR', 'HR', 'MANAGER', 'EMPLOYEE', 'OPERATIONS_HEAD', 'SALES_DIRECTOR', 'SALES_EMPLOYEE', 'FINANCE', 'MEDIA']) {
    assert.deepEqual(await financeLike(role), [], `${role} has no Finance/TDS/account-linking permission`);
  }
  const [{ n: financeRolePerms }] = await rows<{ n: number }>(
    `SELECT count(*)::int AS n FROM "RolePermission" rp JOIN "Role" r ON r."id" = rp."roleId" WHERE r."code" = 'FINANCE'`);
  assert.equal(financeRolePerms, 0, 'FINANCE role grants nothing by itself (explicit grants only)');
  const [{ isProtected }] = await rows<{ isProtected: boolean }>(`SELECT "isProtected" FROM "Role" WHERE "code" = 'FOUNDER'`);
  assert.equal(isProtected, true);
});

test('catalogue: the migrations created no assignments or grants for real employees', { skip }, async () => {
  for (const table of ['EmployeeRole', 'EmployeePermissionGrant', 'EmployeeBundleGrant', 'DepartmentAccessGrant']) {
    const [{ n }] = await rows<{ n: number }>(
      unapprovedAssignmentsSql(table), APPROVED_LEGACY_FIXTURE_IDS as string[]);
    assert.equal(n, 0, table);
  }
});

test('catalogue: an unrelated FLT- employee with a live assignment is NOT approved, so the invariant detects it (rolled back)', { skip }, async () => {
  class Probe extends Error {}
  const id = randomUUID();
  const code = `FLT-probe-${id.slice(0, 8)}`; // FLT- prefix, but not an approved legacy id: must be counted
  const [before] = await rows<{ n: number }>(unapprovedAssignmentsSql('EmployeeRole'), APPROVED_LEGACY_FIXTURE_IDS as string[]);
  let during = -1;
  await db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      `INSERT INTO "Employee" ("id", "employeeId", "name", "email", "designation", "status", "isDemo", "identityVerifiedAt", "updatedAt")
       VALUES ($1::uuid, $2, 'invariant probe', $3, 'Test', 'ACTIVE', false, now(), now())`,
      id, code, `probe-${id}@example.test`,
    );
    await tx.$executeRawUnsafe(
      `INSERT INTO "EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
       SELECT $1::uuid, $2::uuid, r."id", NULL, 'invariant probe', now() FROM "Role" r WHERE r."code" = 'FOUNDER'`,
      randomUUID(), id,
    );
    const [{ n }] = await tx.$queryRawUnsafe<{ n: number }[]>(unapprovedAssignmentsSql('EmployeeRole'), APPROVED_LEGACY_FIXTURE_IDS as string[]);
    during = n;
    throw new Probe('roll the probe back');
  }).catch((err: unknown) => {
    if (!(err instanceof Probe)) throw err;
  });
  assert.equal(during - before.n, 1, 'exactly the unrelated FLT- assignment is counted as unapproved');
  assert.equal((await rows<{ n: number }>(`SELECT count(*)::int AS n FROM "Employee" WHERE "id" = $1::uuid`, id))[0].n, 0, 'the probe was rolled back');
});

test('catalogue: changes outside a reviewed migration are refused', { skip }, async () => {
  await refused(exec(`UPDATE "PermissionBundle" SET "isProtected" = false WHERE "code" = 'ELEVATED_DIRECTOR'`), /changed only by reviewed migrations/);
  await refused(exec(`DELETE FROM "RolePermission"`), /changed only by reviewed migrations/);
  await refused(exec(`INSERT INTO "Permission" ("id", "code", "module", "action") VALUES (gen_random_uuid(), 'x.y', 'x', 'y')`), /changed only by reviewed migrations/);
  await refused(exec(`TRUNCATE "BundlePermission" CASCADE`), /changed only by reviewed migrations/);
});

// ---------- eligibility: demo, unverified, inactive ----------

test('demo, unverified and inactive employees cannot receive roles or grants', { skip }, async () => {
  const { founder } = await org();
  const dept = await department();
  const demo = await employee({ demo: true });
  const unverified = await employee({ verified: false });
  const inactive = await employee({ status: 'INACTIVE' });
  for (const [target, why] of [[demo, /demo employee/], [unverified, /not a verified employee/], [inactive, /inactive/]] as const) {
    await refused(assignRole(target, 'EMPLOYEE', founder), why);
    await refused(grantPermission(target, 'tasks.view', founder), why);
    await refused(grantBundle(target, 'ELEVATED_DIRECTOR', founder), why);
    await refused(grantDepartment(target, dept, 'tasks.view', founder), why);
  }
  await refused(exec(`UPDATE "Employee" SET "identityVerifiedAt" = now() WHERE "id" = $1::uuid`, demo.id), /Employee_demo_unverified_check/);
});

test('an employee with active roles cannot be flagged demo, unverified or deactivated until revoked', { skip }, async () => {
  const { founder } = await org();
  const person = await employee();
  const assignment = await assignRole(person, 'EMPLOYEE', founder);
  await refused(exec(`UPDATE "Employee" SET "isDemo" = true, "identityVerifiedAt" = NULL WHERE "id" = $1::uuid`, person.id), /revoke every active role/);
  await refused(exec(`UPDATE "Employee" SET "identityVerifiedAt" = NULL WHERE "id" = $1::uuid`, person.id), /revoke every active role/);
  await refused(exec(`UPDATE "Employee" SET "status" = 'INACTIVE' WHERE "id" = $1::uuid`, person.id), /revoke every active role/);
  await revoke('EmployeeRole', assignment, founder, 'leaving');
  assert.equal(await exec(`UPDATE "Employee" SET "status" = 'INACTIVE' WHERE "id" = $1::uuid`, person.id), 1);
});

// ---------- self-grants, duplicates, revocation history ----------

test('self-assignment, self-grant and self-revocation are refused by CHECK constraints', { skip }, async () => {
  const { founder, admin, elevated } = await org();
  await refused(assignRole(admin, 'HR', admin), /EmployeeRole_no_self_check/);
  await refused(grantPermission(elevated, 'audit.view', elevated), /EmployeePermissionGrant_no_self_check/);
  await refused(grantBundle(founder, 'ELEVATED_DIRECTOR', founder), /EmployeeBundleGrant_no_self_check/);
  const [{ id: adminRole }] = await rows<{ id: string }>(
    `SELECT "id"::text AS id FROM "EmployeeRole" WHERE "employeeId" = $1::uuid AND "revokedAt" IS NULL`, admin.id);
  // Wave A: ADMIN is system-assigned, so its own guard may refuse first (no log row); either way it is refused.
  await refused(revoke('EmployeeRole', adminRole, admin), /EmployeeRole_no_self_check|RoleAdministrationLog entry/);
});

test('one active assignment per role; revoke-then-reassign keeps the history', { skip }, async () => {
  const { founder } = await org();
  const person = await employee();
  const first = await assignRole(person, 'MANAGER', founder);
  await refused(assignRole(person, 'MANAGER', founder), /Unique constraint|23505|EmployeeRole_employeeId_roleId_activeSlot_key/);
  await revoke('EmployeeRole', first, founder, 'reassigned');
  await assignRole(person, 'MANAGER', founder);
  const history = await rows<{ active: boolean | null; revoked: boolean }>(
    `SELECT "activeSlot" AS active, "revokedAt" IS NOT NULL AS revoked FROM "EmployeeRole" WHERE "employeeId" = $1::uuid ORDER BY "createdAt"`, person.id);
  assert.deepEqual(history, [{ active: null, revoked: true }, { active: true, revoked: false }]);
});

test('concurrent duplicate assignments: exactly one succeeds', { skip }, async () => {
  const { founder } = await org();
  const person = await employee();
  const results = await Promise.allSettled([assignRole(person, 'EMPLOYEE', founder), assignRole(person, 'EMPLOYEE', founder)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
});

test('revocation is one-way, other columns are immutable, and history cannot be deleted', { skip }, async () => {
  const { founder } = await org();
  const person = await employee();
  const id = await assignRole(person, 'EMPLOYEE', founder);
  await refused(exec(`UPDATE "EmployeeRole" SET "reason" = 'edited' WHERE "id" = $1::uuid`, id), /only revocation is allowed/);
  await refused(exec(`UPDATE "EmployeeRole" SET "revokedAt" = now(), "revokedById" = $2::uuid, "revokeReason" = 'x', "validTo" = now() + interval '1 day' WHERE "id" = $1::uuid`, id, founder.id), /only the revocation fields may change/);
  await refused(revoke('EmployeeRole', id, founder, '   '), /EmployeeRole_state_check/);
  await revoke('EmployeeRole', id, founder);
  await refused(exec(`UPDATE "EmployeeRole" SET "revokedAt" = NULL, "revokedById" = NULL, "revokeReason" = NULL, "activeSlot" = true WHERE "id" = $1::uuid`, id), /revoked rows are immutable/);
  await refused(exec(`DELETE FROM "EmployeeRole" WHERE "id" = $1::uuid`, id), /permanent history/);
  for (const table of ['EmployeeRole', 'EmployeePermissionGrant', 'EmployeeBundleGrant', 'DepartmentAccessGrant', 'LeaveApproval', 'AttendanceCorrectionRequest']) {
    await refused(exec(`TRUNCATE "${table}" CASCADE`), /permanent history/);
  }
});

test('expiry is evaluated at request time; an expired row must be revoked before reassignment', { skip }, async () => {
  const { founder } = await org();
  const person = await employee();
  const expired = await grantPermission(person, 'audit.view', founder, { validFrom: `now() - interval '2 days'`, validTo: `now() - interval '1 day'` });
  assert.equal(await holds(person, 'audit.view'), false, 'expired grant confers nothing');
  await refused(grantPermission(person, 'audit.view', founder), /Unique constraint|23505|activeSlot_key/);
  await revoke('EmployeePermissionGrant', expired, founder, 'expired; replaced');
  await grantPermission(person, 'audit.view', founder);
  assert.equal(await holds(person, 'audit.view'), true);
  await refused(assignRole(person, 'HR', founder, { validFrom: 'now()', validTo: 'now()' }), /EmployeeRole_validity_check/);
});

// ---------- protected roles and the ELEVATED_DIRECTOR bundle ----------

test('FOUNDER role: only the reviewed system procedure assigns or revokes it', { skip }, async () => {
  const { founder, elevated } = await org();
  const person = await employee();
  await refused(assignRole(person, 'FOUNDER', founder), /protected role FOUNDER/);
  await refused(assignRole(person, 'FOUNDER', elevated), /protected role FOUNDER/);
  const [{ id }] = await rows<{ id: string }>(
    `SELECT er."id"::text AS id FROM "EmployeeRole" er JOIN "Role" r ON r."id" = er."roleId" WHERE er."employeeId" = $1::uuid AND r."code" = 'FOUNDER'`, founder.id);
  await refused(revoke('EmployeeRole', id, elevated), /protected role FOUNDER/);
});

test('ELEVATED_DIRECTOR: only an active Founder can grant or revoke it; the holder cannot pass it on or remove it', { skip }, async () => {
  const { founder, elevated, admin, director } = await org();
  await refused(grantBundle(director, 'ELEVATED_DIRECTOR', admin), /only a Founder can grant protected bundle/);
  await refused(grantBundle(director, 'ELEVATED_DIRECTOR', elevated), /only a Founder can grant protected bundle/);
  const [{ id }] = await rows<{ id: string }>(`SELECT "id"::text AS id FROM "EmployeeBundleGrant" WHERE "employeeId" = $1::uuid`, elevated.id);
  await refused(revoke('EmployeeBundleGrant', id, elevated), /only a Founder can revoke protected bundle|EmployeeBundleGrant_no_self_check/);
  await refused(revoke('EmployeeBundleGrant', id, admin), /only a Founder can revoke protected bundle/);
  await refused(exec(`UPDATE "EmployeeBundleGrant" SET "validTo" = now() + interval '1 year' WHERE "id" = $1::uuid`, id), /only revocation is allowed/);
  await revoke('EmployeeBundleGrant', id, founder, 'Founder decision');
  assert.equal(await holds(elevated, 'finance.tds.admin'), false);
});

test('ELEVATED_DIRECTOR holder: Founder-equivalent access, delegates Finance, cannot touch the Founder', { skip }, async () => {
  const { founder, elevated, staff } = await org();
  for (const code of ['finance.tds.admin', 'finance.manage', 'accounts.link.manage', 'rbac.grants.manage', 'rbac.roles.assign']) {
    assert.equal(await holds(elevated, code), true, code);
  }
  await grantPermission(staff, 'finance.tds.view', elevated);
  await refused(assignRole(founder, 'HR', elevated), /only a Founder can change a Founder/);
  await refused(grantPermission(founder, 'audit.view', elevated), /only a Founder can change a Founder/);
});

// ---------- delegation ----------

test('grantors must hold rbac rights and the permission they delegate', { skip }, async () => {
  const { admin, hr, staff, director } = await org();
  await refused(grantPermission(staff, 'finance.view', admin), /cannot delegate a permission they do not hold/);
  await refused(grantPermission(staff, 'tasks.view', hr), /grantor lacks rbac.grants.manage/);
  await refused(assignRole(staff, 'MANAGER', hr), /assigner lacks rbac.roles.assign/);
  await refused(assignRole(staff, 'MANAGER', director), /assigner lacks rbac.roles.assign/);
  await grantPermission(staff, 'tasks.manage', admin);
  const dept = await department();
  await refused(grantDepartment(staff, dept, 'finance.view', admin), /cannot delegate a permission they do not hold/);
  await grantDepartment(staff, dept, 'tasks.view', admin);
  assert.equal(await holds(staff, 'finance.view'), false);
});

// ---------- leave ----------

async function leaveRequest(emp: Emp, status = 'PENDING') {
  const id = randomUUID();
  await exec(
    `INSERT INTO "LeaveRequest" ("id", "leaveNumber", "employeeId", "leaveType", "startDate", "endDate", "totalDays", "reason", "status", "updatedAt")
     VALUES ($1::uuid, $2, $3::uuid, 'CASUAL', now(), now() + interval '1 day', 1, 'test', $4, now())`,
    id, `RBT-LV-${id.slice(0, 8)}`, emp.id, status);
  return id;
}
const decide = (leave: string, stage: string, actor: Emp, decision: string, comment: string | null = null) =>
  exec(`INSERT INTO "LeaveApproval" ("id", "leaveRequestId", "stage", "actorId", "decision", "comment") VALUES (gen_random_uuid(), $1::uuid, $2, $3::uuid, $4, $5)`,
    leave, stage, actor.id, decision, comment);

test('leave approvals: stage permission required, no self-approval, never SKIPPED, append-only', { skip }, async () => {
  const { manager, hr, staff, director } = await org();
  const leave = await leaveRequest(staff);
  await refused(decide(leave, 'MANAGER', staff, 'APPROVED'), /cannot decide their own leave/);
  await refused(decide(leave, 'MANAGER', hr, 'APPROVED'), /approver lacks leave.approve.manager/);
  await refused(decide(leave, 'MANAGER', manager, 'SKIPPED', 'no approver available'), /LeaveApproval_decision_check/);
  await refused(decide(leave, 'MANAGER', manager, 'REJECTED'), /LeaveApproval_comment_check/);
  await decide(leave, 'MANAGER', manager, 'APPROVED');
  await refused(decide(leave, 'MANAGER', manager, 'APPROVED'), /Unique constraint|23505|leaveRequestId_stage_key/);
  await refused(decide(leave, 'OPERATIONS_HEAD', hr, 'APPROVED'), /approver lacks leave.approve.operations/);
  await decide(leave, 'HR', hr, 'ESCALATED', 'needs Director review');
  await refused(decide(leave, 'DIRECTOR_ESCALATION', director, 'ESCALATED', 'again'), /LeaveApproval_escalation_stage_check/);
  await decide(leave, 'DIRECTOR_ESCALATION', director, 'APPROVED');
  await refused(exec(`UPDATE "LeaveApproval" SET "comment" = 'x' WHERE "leaveRequestId" = $1::uuid`, leave), /append-only/);
  await refused(exec(`DELETE FROM "LeaveApproval" WHERE "leaveRequestId" = $1::uuid`, leave), /permanent history/);
});

test('leave cancellation: only by the requester, only while PENDING, and final', { skip }, async () => {
  const { manager, staff } = await org();
  const pending = await leaveRequest(staff);
  await refused(exec(`UPDATE "LeaveRequest" SET "status" = 'CANCELLED', "cancelledAt" = now(), "cancelledById" = $2::uuid WHERE "id" = $1::uuid`, pending, manager.id), /LeaveRequest_cancel_own_check/);
  await refused(exec(`UPDATE "LeaveRequest" SET "cancelledAt" = now(), "cancelledById" = $2::uuid WHERE "id" = $1::uuid`, pending, staff.id), /LeaveRequest_cancel_status_check/);
  await exec(`UPDATE "LeaveRequest" SET "status" = 'CANCELLED', "cancelledAt" = now(), "cancelledById" = $2::uuid WHERE "id" = $1::uuid`, pending, staff.id);
  await refused(exec(`UPDATE "LeaveRequest" SET "status" = 'PENDING', "cancelledAt" = NULL, "cancelledById" = NULL WHERE "id" = $1::uuid`, pending), /cancelled leave request cannot be changed/);
  await refused(decide(pending, 'MANAGER', manager, 'APPROVED'), /leave request is cancelled/);
  const approved = await leaveRequest(staff, 'APPROVED');
  await refused(exec(`UPDATE "LeaveRequest" SET "status" = 'CANCELLED', "cancelledAt" = now(), "cancelledById" = $2::uuid WHERE "id" = $1::uuid`, approved, staff.id), /only while PENDING/);
});

// ---------- attendance corrections ----------

const istDate = (offsetDays: number) =>
  rows<{ d: string }>(`SELECT to_char((now() AT TIME ZONE 'Asia/Kolkata')::date + $1::int, 'YYYY-MM-DD') AS d`, offsetDays).then((r) => r[0].d);

const correction = (emp: Emp, creator: Emp, kind: string, workDate: string, reason = 'forgot to check out') =>
  exec(`INSERT INTO "AttendanceCorrectionRequest" ("id", "employeeId", "workDate", "kind", "createdById", "reason", "updatedAt")
        VALUES (gen_random_uuid(), $1::uuid, $2, $3, $4::uuid, $5, now())`, emp.id, workDate, kind, creator.id, reason);

test('attendance corrections: 7-day window for employees, HR administrative corrections with a reason', { skip }, async () => {
  const { hr, manager, staff, admin } = await org();
  await correction(staff, staff, 'EMPLOYEE_REQUEST', await istDate(-3));
  await correction(staff, staff, 'EMPLOYEE_REQUEST', await istDate(-7));
  await refused(correction(staff, staff, 'EMPLOYEE_REQUEST', await istDate(-8)), /previous 7 calendar days/);
  await refused(correction(staff, staff, 'EMPLOYEE_REQUEST', await istDate(1)), /previous 7 calendar days/);
  await refused(correction(staff, manager, 'EMPLOYEE_REQUEST', await istDate(-1)), /AttendanceCorrectionRequest_creator_check/);
  await correction(staff, hr, 'HR_ADMIN_CORRECTION', await istDate(-30), 'biometric outage');
  await refused(correction(staff, hr, 'HR_ADMIN_CORRECTION', await istDate(-30), '  '), /AttendanceCorrectionRequest_reason_check/);
  await refused(correction(hr, hr, 'HR_ADMIN_CORRECTION', await istDate(-1)), /AttendanceCorrectionRequest_creator_check/);
  await refused(correction(staff, admin, 'HR_ADMIN_CORRECTION', await istDate(-1)), /creator lacks attendance.correction.admin/);
});

test('attendance corrections: reviewer rights, immutable core fields, no deletion', { skip }, async () => {
  const { manager, staff, admin } = await org();
  await correction(staff, staff, 'EMPLOYEE_REQUEST', await istDate(-2));
  const [{ id }] = await rows<{ id: string }>(
    `SELECT "id"::text AS id FROM "AttendanceCorrectionRequest" WHERE "employeeId" = $1::uuid ORDER BY "createdAt" DESC LIMIT 1`, staff.id);
  await refused(exec(`UPDATE "AttendanceCorrectionRequest" SET "reviewerId" = $2::uuid WHERE "id" = $1::uuid`, id, admin.id), /reviewer lacks attendance.correction.review/);
  await refused(exec(`UPDATE "AttendanceCorrectionRequest" SET "reviewerId" = $2::uuid WHERE "id" = $1::uuid`, id, staff.id), /reviewer lacks attendance.correction.review|AttendanceCorrectionRequest_reviewer_check/);
  await exec(`UPDATE "AttendanceCorrectionRequest" SET "reviewerId" = $2::uuid, "status" = 'APPROVED', "reviewedAt" = now() WHERE "id" = $1::uuid`, id, manager.id);
  await refused(exec(`UPDATE "AttendanceCorrectionRequest" SET "reason" = 'changed' WHERE "id" = $1::uuid`, id), /immutable/);
  await refused(exec(`DELETE FROM "AttendanceCorrectionRequest" WHERE "id" = $1::uuid`, id), /permanent history/);
});

// ---------- RLS ----------

test('row level security is enabled on every new table', { skip }, async () => {
  const result = await rows<{ relname: string; rls: boolean }>(
    `SELECT c.relname, c.relrowsecurity AS rls FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname = ANY($1::text[]) ORDER BY 1`,
    ['Role', 'Permission', 'RolePermission', 'PermissionBundle', 'BundlePermission', 'EmployeeRole', 'EmployeePermissionGrant',
      'EmployeeBundleGrant', 'DepartmentAccessGrant', 'LeaveApproval', 'AttendanceCorrectionRequest']);
  assert.equal(result.length, 11);
  assert.ok(result.every((r) => r.rls));
});
