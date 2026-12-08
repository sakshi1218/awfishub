// Real-PostgreSQL tests for Phase 8.3 TDS authorization: the legacy Employee.role column cannot grant TDS access.
// Opt-in only: skipped unless AWFISHUB_PG_TEST_URL and AWFISHUB_PG_TEST_APP_URL are set; the harness refuses any target other
// than localhost:5432/awfishub_migration_check and verifies each session before use.
//
// The decision under test is the production path: authorizeTds() with the production TDS_SUBJECT_SQL, executed as the
// RUNTIME login (awfishub_t_app), so public.rbac_is_founder, the real EmployeeRole rows, RLS and privileges all apply.
// Only the TDS session-cookie lookup (getTdsActor, which needs a Next.js request) is replaced by the fixture employee.
//
// Fixtures: employees are created by the owner login with RBT-TDS-<run>-* ids and recorded in the run-scoped
// PgFixtureLedger (8.1l) BEFORE each INSERT; after() revokes their roles, retires them and reports. TdsAccess rows are
// never committed: the grant cases run inside a transaction that is always rolled back.
// Run this file on its own (not in parallel with the other .pg suites).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { assertFixturesClean, connectPgTest, PgFixtureLedger, pgTestSkip, pgTestTargets } from './pg-test-harness';
import { authorizeTds, RBAC_FOUNDER_SQL, TDS_ERRORS, TDS_SUBJECT_SQL, type TdsPermission, type TdsSubject } from './tds-authz';

const skip = pgTestSkip(process.env, ['owner', 'app']);
const targets = skip ? {} : pgTestTargets();
let owner: PrismaClient;
let app: PrismaClient;
const ledger = new PgFixtureLedger('tds-authz');
const PREFIX = 'RBT-TDS-';
let systemFounder = '';

type Q = Pick<PrismaClient, '$queryRawUnsafe'>;
const LEVELS: TdsPermission[] = ['VIEW', 'MANAGE', 'ADMIN'];

async function mkEmp(legacyRole = 'EMPLOYEE') {
  const id = randomUUID();
  const code = ledger.code(PREFIX);
  const t = code.slice(PREFIX.length);
  ledger.trackEmployee(id); // registered before the INSERT
  await owner.$executeRawUnsafe(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "role", "status", "isDemo", "identityVerifiedAt", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', $5, 'ACTIVE', false, now(), now())`,
    id, code, `TDS Test ${t}`, `rbt-tds-${t}@example.test`, legacyRole,
  );
  return id;
}

/** An active FOUNDER RBAC role (system procedure: no assigner). Returns the assignment id. */
async function grantFounderRole(employeeId: string) {
  const id = randomUUID();
  await owner.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, r."id", NULL, 'tds-authz pg test Founder (system procedure)', now() - interval '1 second'
     FROM public."Role" r WHERE r."code" = 'FOUNDER'`, id, employeeId);
  return id;
}

/** The production decision, with the production SQL run on `db` (the runtime login or one of its transactions). */
async function decide(db: Q, employeeId: string, required: TdsPermission) {
  return authorizeTds(
    {
      getActor: async () => ({ employee: { id: employeeId } }),
      loadSubject: async (id) => (await db.$queryRawUnsafe<TdsSubject[]>(TDS_SUBJECT_SQL, id))[0] ?? null,
    },
    required,
  );
}
const levels = async (db: Q, employeeId: string) =>
  Object.fromEntries(await Promise.all(LEVELS.map(async (p) => [p, (await decide(db, employeeId, p)).ok] as const)));

/** Runs `fn` inside a runtime-login transaction that is ALWAYS rolled back (nothing it writes is committed). */
class Rollback extends Error {}
async function rolledBack(fn: (tx: Q & Pick<PrismaClient, '$executeRawUnsafe'>) => Promise<void>) {
  await app.$transaction(async (tx) => {
    await fn(tx as unknown as Q & Pick<PrismaClient, '$executeRawUnsafe'>);
    throw new Rollback();
  }).catch((e: unknown) => { if (!(e instanceof Rollback)) throw e; });
}

before(async () => {
  if (skip) return;
  owner = await connectPgTest('owner', targets.owner!);
  app = await connectPgTest('app', targets.app!);
  // An RBAC Founder of this run, used as the granter (TdsAccess.grantedById) of the rolled-back TDS grants.
  systemFounder = await mkEmp();
  await grantFounderRole(systemFounder);
});

after(async () => {
  if (skip || !owner) return;
  try {
    const report = await ledger.cleanup(owner);
    console.log(`# cleanup ${JSON.stringify(report)}`);
    assertFixturesClean(report);
  } finally {
    await app?.$disconnect();
    await owner.$disconnect();
  }
});

test('TDS pg: legacy Employee.role = FOUNDER with no FOUNDER RBAC role and no TDS grant is DENIED at every level', { skip }, async () => {
  const legacy = await mkEmp('FOUNDER');
  const [check] = await owner.$queryRawUnsafe<{ role: string; activeRoles: number; grants: number }[]>(
    `SELECT e."role", (SELECT count(*)::int FROM public."EmployeeRole" er WHERE er."employeeId" = e."id" AND er."revokedAt" IS NULL) AS "activeRoles",
            (SELECT count(*)::int FROM public."TdsAccess" ta WHERE ta."employeeId" = e."id") AS grants
     FROM public."Employee" e WHERE e."id" = $1::uuid`, legacy);
  assert.deepEqual(check, { role: 'FOUNDER', activeRoles: 0, grants: 0 }, 'setup: legacy role only');
  const [subject] = await app.$queryRawUnsafe<TdsSubject[]>(TDS_SUBJECT_SQL, legacy);
  assert.deepEqual(subject, { status: 'ACTIVE', isFounder: false, grant: null, demoIdentity: false }, 'rbac_is_founder ignores the legacy column');
  assert.deepEqual(await levels(app, legacy), { VIEW: false, MANAGE: false, ADMIN: false });
  assert.deepEqual(await decide(app, legacy, 'ADMIN'), { ok: false, status: 403, error: TDS_ERRORS.forbidden });
  const [f] = await app.$queryRawUnsafe<{ isFounder: boolean }[]>(RBAC_FOUNDER_SQL, legacy);
  assert.equal(f.isFounder, false, 'bootstrap / enrollment / grant checks see no Founder either');
});

test('TDS pg: an active FOUNDER RBAC role (legacy role EMPLOYEE) is ADMIN', { skip }, async () => {
  const rbacFounder = await mkEmp('EMPLOYEE');
  await grantFounderRole(rbacFounder);
  assert.deepEqual(await levels(app, rbacFounder), { VIEW: true, MANAGE: true, ADMIN: true });
  const d = await decide(app, rbacFounder, 'ADMIN');
  assert.ok(d.ok && d.level === 'ADMIN');
});

test('TDS pg: a REVOKED FOUNDER role is denied (even with legacy role FOUNDER)', { skip }, async () => {
  const former = await mkEmp('FOUNDER');
  const assignment = await grantFounderRole(former);
  assert.equal((await decide(app, former, 'ADMIN')).ok, true, 'active before revocation');
  // The database allows a protected FOUNDER role to be revoked only by the reviewed system procedure (revokedById NULL).
  await owner.$executeRawUnsafe(
    `UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = NULL, "revokeReason" = 'tds-authz pg test revocation (system procedure)' WHERE "id" = $1::uuid`,
    assignment);
  assert.deepEqual(await levels(app, former), { VIEW: false, MANAGE: false, ADMIN: false });
});

test('TDS pg: an INACTIVE employee is denied even with legacy role FOUNDER', { skip }, async () => {
  const inactive = await mkEmp('FOUNDER');
  await owner.$executeRawUnsafe(`UPDATE public."Employee" SET "status" = 'INACTIVE' WHERE "id" = $1::uuid`, inactive);
  assert.deepEqual(await levels(app, inactive), { VIEW: false, MANAGE: false, ADMIN: false });
});

test('TDS pg: explicit grants give exactly the granted level (rolled back: no TdsAccess row is committed)', { skip }, async () => {
  const viewer = await mkEmp('FOUNDER'); // legacy FOUNDER label must not lift a VIEW grant to ADMIN
  const manager = await mkEmp();
  await rolledBack(async (tx) => {
    for (const [id, permission] of [[viewer, 'VIEW'], [manager, 'MANAGE']] as const) {
      await tx.$executeRawUnsafe(
        `INSERT INTO public."TdsAccess" ("id", "employeeId", "permission", "grantedById", "updatedAt") VALUES ($1::uuid, $2::uuid, $3, $4::uuid, now())`,
        randomUUID(), id, permission, systemFounder);
    }
    assert.deepEqual(await levels(tx, viewer), { VIEW: true, MANAGE: false, ADMIN: false });
    assert.deepEqual(await levels(tx, manager), { VIEW: true, MANAGE: true, ADMIN: false });
    // Revocation = deleting the grant: denied immediately, in the same transaction.
    await tx.$executeRawUnsafe(`DELETE FROM public."TdsAccess" WHERE "employeeId" = $1::uuid`, manager);
    assert.deepEqual(await levels(tx, manager), { VIEW: false, MANAGE: false, ADMIN: false });
  });
  const [left] = await owner.$queryRawUnsafe<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM public."TdsAccess" WHERE "employeeId" = ANY($1::uuid[])`, [viewer, manager]);
  assert.equal(left.n, 0, 'the grants were rolled back');
  assert.deepEqual(await levels(app, viewer), { VIEW: false, MANAGE: false, ADMIN: false }, 'no grant outside the transaction');
});

test('TDS pg: an unknown employee id is denied (no row: fail closed)', { skip }, async () => {
  assert.deepEqual(await decide(app, randomUUID(), 'VIEW'), { ok: false, status: 403, error: TDS_ERRORS.forbidden });
});
