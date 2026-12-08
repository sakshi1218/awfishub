// Real-PostgreSQL tests for the Phase 8.3 G3 migrations:
//   20261209100000_supabase_api_lockdown   (Data API roles, service_role included)
//   20261209110000_protected_role_owner_only (protected FOUNDER role: database owner only)
// Opt-in: skipped unless AWFISHUB_PG_TEST_URL is set; the harness refuses any target other than
// localhost:5432/awfishub_migration_check and verifies each session.
//
// NOTHING IS COMMITTED. Each test applies the migration files inside an owner transaction that is ALWAYS rolled back,
// so awfishub_migration_check keeps exactly the 11 applied migrations. The "non-owner" probe switches to
// awfishub_rbac_system (the owner holds it WITH SET TRUE, no INHERIT) after temporary, rolled-back grants and policies:
// like the runtime group, it is not a member of the owner, which is the only condition the new guard checks.
// The persistent runtime test (app login) runs only if the migration is ever applied to the test database.
// Run this file on its own (not in parallel with the other .pg suites).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { assertFixturesClean, connectPgTest, requirePgBaseline, PgFixtureLedger, pgTestSkip, pgTestTargets } from './pg-test-harness';

const skip = pgTestSkip(process.env, ['owner']);
const targets = skip ? {} : pgTestTargets();
let owner: PrismaClient;
const ledger = new PgFixtureLedger('g3-migrations');
const PREFIX = 'RBT-G3-';

type Tx = Pick<PrismaClient, '$executeRawUnsafe' | '$queryRawUnsafe'>;
const MIGRATIONS = path.resolve(__dirname, '..', '..', 'prisma', 'migrations');
const LOCKDOWN = '20261209100000_supabase_api_lockdown';
const PROTECTED = '20261209110000_protected_role_owner_only';

/** Splits a migration file into statements: full-line comments removed, `;` split outside $$ bodies. */
export function statementsOf(sql: string): string[] {
  const text = sql.replace(/\r\n/g, '\n').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  const out: string[] = [];
  let current = '';
  let inBody = false;
  for (let i = 0; i < text.length; i++) {
    if (text.startsWith('$$', i)) { inBody = !inBody; current += '$$'; i++; continue; }
    if (text[i] === ';' && !inBody) { if (current.trim()) out.push(current.trim()); current = ''; continue; }
    current += text[i];
  }
  if (current.trim()) out.push(current.trim());
  return out;
}
const migration = (name: string) => statementsOf(readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8'));
async function apply(tx: Tx, name: string) {
  for (const stmt of migration(name)) await tx.$executeRawUnsafe(stmt);
}

class Rollback extends Error {}
/** Runs `fn` in an owner transaction that is ALWAYS rolled back. */
async function rolledBack(fn: (tx: Tx) => Promise<void>) {
  await owner.$transaction(async (tx) => {
    await fn(tx as unknown as Tx);
    throw new Rollback();
  }, { timeout: 60_000, maxWait: 10_000 }).catch((e: unknown) => { if (!(e instanceof Rollback)) throw e; });
}
/** Expects `fn` to fail with an error whose message matches; the transaction is then unusable, so call it last. */
async function refusedLast(tx: Tx, pattern: RegExp, fn: (tx: Tx) => Promise<unknown>) {
  await assert.rejects(fn(tx), (e: unknown) => pattern.test(String((e as Error)?.message ?? e)));
}

async function mkEmployee(tx: Tx) {
  const id = randomUUID();
  const code = ledger.code(PREFIX);
  ledger.trackEmployee(id); // registered before the INSERT (rolled back anyway)
  await tx.$executeRawUnsafe(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "role", "status", "isDemo", "identityVerifiedAt", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', 'EMPLOYEE', 'ACTIVE', false, now(), now())`,
    id, code, `G3 Test ${code}`, `${code.toLowerCase()}@example.test`);
  return id;
}
const founderInsert = (employeeId: string) => [
  `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
   SELECT $1::uuid, $2::uuid, r."id", NULL, 'g3 pg test (system procedure)', now() - interval '1 second'
   FROM public."Role" r WHERE r."code" = 'FOUNDER'`, randomUUID(), employeeId] as const;

/** Temporary (rolled-back) access for awfishub_rbac_system, so the probe reaches the triggers instead of 42501/RLS. */
async function openProbeAccess(tx: Tx) {
  await tx.$executeRawUnsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO awfishub_rbac_system`);
  await tx.$executeRawUnsafe(`GRANT INSERT, UPDATE ON public."EmployeeRole" TO awfishub_rbac_system`);
  // The RBAC trigger helpers row-lock the employee (SELECT ... FOR SHARE/UPDATE needs UPDATE), as the runtime may.
  await tx.$executeRawUnsafe(`GRANT UPDATE ON public."Employee" TO awfishub_rbac_system`);
  await tx.$executeRawUnsafe(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO awfishub_rbac_system`);
  await tx.$executeRawUnsafe(`
    DO $$ DECLARE t text; BEGIN
      FOR t IN SELECT c.relname FROM pg_catalog.pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relrowsecurity LOOP
        EXECUTE pg_catalog.format('CREATE POLICY g3_probe ON public.%I FOR ALL TO awfishub_rbac_system USING (true) WITH CHECK (true)', t);
      END LOOP;
    END $$`);
}

before(async () => {
  if (skip) return;
  owner = await connectPgTest('owner', targets.owner!);
  await requirePgBaseline(owner, 'g3-migrations', ['original-11']);
});

after(async () => {
  if (skip || !owner) return;
  try {
    const report = await ledger.cleanup(owner);
    console.log(`# cleanup ${JSON.stringify(report)}`);
    assertFixturesClean(report);
  } finally {
    await owner.$disconnect();
  }
});

test('G3 splitter: statements and $$ bodies', () => {
  assert.deepEqual(statementsOf('-- c;\nSELECT 1;\nDO $$ BEGIN PERFORM 1; END $$;\n'), ['SELECT 1', 'DO $$ BEGIN PERFORM 1; END $$']);
  assert.equal(migration(LOCKDOWN).length, 3);
  assert.equal(migration(PROTECTED).length, 5);
});

test('G3 pg: the test database has the 11 reviewed migrations and neither G3 migration (nothing persisted)', { skip }, async () => {
  const [r] = await owner.$queryRawUnsafe<{ guard: boolean; trig: boolean }[]>(
    `SELECT pg_catalog.to_regprocedure('public.awfishub_protected_role_guard()') IS NOT NULL AS guard,
            EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgname = 'EmployeeRole_protected_owner_only') AS trig`);
  assert.deepEqual(r, { guard: false, trig: false });
});

test('G3 pg: lockdown migration applies; its self-checks pass and the runtime matrix is unchanged (rolled back)', { skip }, async () => {
  await rolledBack(async (tx) => {
    const before = await tx.$queryRawUnsafe<{ acl: string }[]>(
      `SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, ''), ';' ORDER BY c.relname) AS acl
       FROM pg_catalog.pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'`);
    await apply(tx, LOCKDOWN);
    const afterAcl = await tx.$queryRawUnsafe<{ acl: string }[]>(
      `SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, ''), ';' ORDER BY c.relname) AS acl
       FROM pg_catalog.pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'`);
    // Locally anon/authenticated/service_role do not exist, so no ACL changes: only checks ran.
    assert.equal(afterAcl[0].acl, before[0].acl, 'no runtime or owner privilege changed');
  });
});

test('G3 pg: lockdown self-check refuses a PUBLIC grant (fails closed)', { skip }, async () => {
  await rolledBack(async (tx) => {
    await tx.$executeRawUnsafe(`GRANT SELECT ON public."Department" TO PUBLIC`);
    await refusedLast(tx, /lockdown self-check: PUBLIC holds a privilege/, () => apply(tx, LOCKDOWN));
  });
});

test('G3 pg: lockdown self-check refuses a changed runtime matrix (fails closed)', { skip }, async () => {
  await rolledBack(async (tx) => {
    await tx.$executeRawUnsafe(`GRANT DELETE ON public."Employee" TO awfishub_app`);
    await refusedLast(tx, /awfishub_app privileges differ/, () => apply(tx, LOCKDOWN));
  });
});

test('G3 pg: protected-role migration applies; the owner (system procedure) can still assign and revoke FOUNDER (rolled back)', { skip }, async () => {
  await rolledBack(async (tx) => {
    await apply(tx, PROTECTED);
    const emp = await mkEmployee(tx);
    const [sql, id, empId] = founderInsert(emp);
    assert.equal(await tx.$executeRawUnsafe(sql, id, empId), 1);
    const [f] = await tx.$queryRawUnsafe<{ f: boolean }[]>(`SELECT public.rbac_is_founder($1::uuid) AS f`, emp);
    assert.equal(f.f, true);
    assert.equal(await tx.$executeRawUnsafe(
      `UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = NULL, "revokeReason" = 'g3 revoke (system procedure)' WHERE "id" = $1::uuid`, id), 1);
  });
});

test('G3 pg: a non-owner role cannot assign FOUNDER even with assignedById NULL (rolled back)', { skip }, async () => {
  await rolledBack(async (tx) => {
    await apply(tx, PROTECTED);
    const emp = await mkEmployee(tx);
    await openProbeAccess(tx);
    await tx.$executeRawUnsafe(`SET LOCAL ROLE awfishub_rbac_system`);
    const [who] = await tx.$queryRawUnsafe<{ u: string }[]>(`SELECT current_user::text AS u`);
    assert.equal(who.u, 'awfishub_rbac_system');
    const [sql, id, empId] = founderInsert(emp);
    await refusedLast(tx, /rbac: protected roles are assigned and revoked only through the database owner/, () => tx.$executeRawUnsafe(sql, id, empId));
  });
});

test('G3 pg: a non-owner role cannot revoke an owner-assigned FOUNDER role (rolled back)', { skip }, async () => {
  await rolledBack(async (tx) => {
    await apply(tx, PROTECTED);
    const emp = await mkEmployee(tx);
    const [sql, id, empId] = founderInsert(emp);
    assert.equal(await tx.$executeRawUnsafe(sql, id, empId), 1);
    await openProbeAccess(tx);
    await tx.$executeRawUnsafe(`SET LOCAL ROLE awfishub_rbac_system`);
    await refusedLast(tx, /rbac: protected roles are assigned and revoked only through the database owner/, () => tx.$executeRawUnsafe(
      `UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = NULL, "revokeReason" = 'g3 probe' WHERE "id" = $1::uuid`, id));
  });
});

test('G3 pg: before the migration the same non-owner insert succeeds (the gap this closes is real; rolled back)', { skip }, async () => {
  await rolledBack(async (tx) => {
    const emp = await mkEmployee(tx);
    await openProbeAccess(tx);
    await tx.$executeRawUnsafe(`SET LOCAL ROLE awfishub_rbac_system`);
    const [sql, id, empId] = founderInsert(emp);
    assert.equal(await tx.$executeRawUnsafe(sql, id, empId), 1);
  });
});
