// Milestone 7B-H3: real-PostgreSQL tests for Employee, AuditLog and account-link protection
// (migration 20261207100000_h3_employee_audit_protection; docs/database/RBAC.md section 14).
//
// Uses the existing harness (pg-test-harness.ts) unchanged: every connection is opt-in through its own
// environment variable and is pinned to localhost:5432/awfishub_migration_check. Same setup as H1:
//   node --import tsx --test src/lib/rbac-h3.pg.test.ts
//   owner tests need AWFISHUB_PG_TEST_URL; app-login tests also need AWFISHUB_PG_TEST_APP_URL (awfishub_t_app).
//
// Who runs what (the point of H3):
//   * "owner" tests run as the migration owner, who owns every table: privileges cannot stop the owner, so only the
//     triggers can. They must fail with SQLSTATE 23514 (check_violation) and an "h3:" message.
//   * "app" tests run as awfishub_t_app (member of awfishub_app): a missing privilege fails with 42501 before any
//     trigger runs; the identity triggers still apply (23514).
//   * A superuser is never used, so nothing here claims protection against superusers or against a role that can
//     DISABLE or DROP triggers.
//
// Data: every test runs in a transaction that is always rolled back, with Employee rows made inside it (H3T-*).
// Nothing is committed, so these tests leave no data behind and need no fixtures.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { connectPgTest, pgTestSkip, pgTestTargets, RBAC_GROUPS, type PgTestConnection } from './pg-test-harness';

const targets = pgTestTargets();
const clients = new Map<PgTestConnection, PrismaClient>();
after(async () => {
  await Promise.all(Array.from(clients.values()).map((c) => c.$disconnect()));
});

async function open(connection: PgTestConnection): Promise<PrismaClient> {
  const existing = clients.get(connection);
  if (existing) return existing;
  const client = await connectPgTest(connection, targets[connection]!);
  clients.set(connection, client);
  return client;
}

const SKIP_OWNER = pgTestSkip(process.env, ['owner']);
const SKIP_APP = pgTestSkip(process.env, ['owner', 'app']);

type Sql = Pick<Prisma.TransactionClient, '$executeRawUnsafe' | '$queryRawUnsafe'>;
const rows = <T>(db: Sql, sql: string, ...values: unknown[]) => db.$queryRawUnsafe<T[]>(sql, ...values);

// ---------- SQLSTATE-aware assertions (same approach as the H1 tests) ----------

function sqlstateOf(err: unknown): string | undefined {
  const meta = typeof err === 'object' && err !== null ? (err as { meta?: { code?: unknown } }).meta : undefined;
  if (typeof meta?.code === 'string' && /^[0-9A-Z]{5}$/.test(meta.code)) return meta.code;
  const m = String((err as Error)?.message ?? '').match(/Code: `?([0-9A-Z]{5})`?/);
  return m?.[1];
}

async function rejectsWith(promise: Promise<unknown>, sqlstate: string, pattern: RegExp) {
  await assert.rejects(promise, (err: unknown) => {
    const message = String((err as Error)?.message ?? err);
    assert.equal(sqlstateOf(err), sqlstate, `expected SQLSTATE ${sqlstate}, got: ${message}`);
    assert.match(message, pattern);
    return true;
  });
}

const denied = (object: string) => new RegExp(`permission denied for (table|relation) "?${object}"?(\\W|$)`);
const H3_EMPLOYEE_DELETE = /h3: Employee rows cannot be deleted \(DELETE refused\)/;
const H3_EMPLOYEE_TRUNCATE = /h3: Employee rows cannot be deleted \(TRUNCATE refused\)/;
const H3_AUDIT = (op: string) => new RegExp(`h3: AuditLog is append-only \\(${op} refused\\)`);

class RolledBack extends Error {}

async function rolledBack(db: PrismaClient, fn: (tx: Sql) => Promise<void>) {
  try {
    await db.$transaction(
      async (tx) => {
        await fn(tx);
        throw new RolledBack();
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
  } catch (err) {
    if (err instanceof RolledBack) return;
    throw err;
  }
  assert.fail('the probe transaction must have been rolled back');
}

let savepoints = 0;
/** Inside a transaction: the statement must fail as specified; the transaction stays usable. */
async function refusedInTx(tx: Sql, sqlstate: string, pattern: RegExp, sql: string, ...values: unknown[]) {
  const name = `h3_probe_${++savepoints}`;
  await tx.$executeRawUnsafe(`SAVEPOINT ${name}`);
  await rejectsWith(tx.$executeRawUnsafe(sql, ...values), sqlstate, pattern);
  await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${name}`);
}

// ---------- data made inside the probe transaction ----------

type Emp = { id: string; employeeId: string };
async function newEmployee(tx: Sql): Promise<Emp> {
  const id = randomUUID();
  const t = id.slice(0, 8);
  await tx.$executeRawUnsafe(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "role", "status", "isDemo",
                                   "identityVerifiedAt", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', 'EMPLOYEE', 'ACTIVE', false, now(), now())`,
    id, `H3T-${t}`, `H3 Test ${t}`, `h3t-${t}@example.test`,
  );
  return { id, employeeId: `H3T-${t}` };
}

const count = async (tx: Sql, table: 'Employee' | 'AuditLog', where = 'true', ...values: unknown[]) =>
  (await rows<{ n: number }>(tx, `SELECT count(*)::int AS n FROM public."${table}" WHERE ${where}`, ...values))[0].n;

const insertAudit = (tx: Sql, entityId: string) =>
  tx.$executeRawUnsafe(
    `INSERT INTO public."AuditLog" ("id", "action", "entity", "entityId") VALUES ($1::uuid, 'H3_TEST', 'Employee', $2)`,
    randomUUID(), entityId,
  );

const BASE_PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
const D3_TABLES = ['TdsStatusHistory', 'TdsAssignmentHistory', 'ReportingHistory'];

// =====================================================================================================
// Catalogue checks (owner session)
// =====================================================================================================

test('H3-01 privileges: awfishub_app loses only DELETE on Employee; AuditLog stays SELECT+INSERT; D3 tables unchanged', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  const held = async (table: string, role: string = RBAC_GROUPS.app) =>
    (
      await rows<{ p: string }>(
        owner,
        `SELECT p FROM unnest($1::text[]) p WHERE has_table_privilege($2, format('public.%I', $3::text), p) ORDER BY p COLLATE "C"`,
        BASE_PRIVILEGES, role, table,
      )
    ).map((r) => r.p);
  assert.deepEqual(await held('Employee'), ['INSERT', 'SELECT', 'UPDATE'], 'Employee: no DELETE (and no TRUNCATE)');
  assert.deepEqual(await held('AuditLog'), ['INSERT', 'SELECT'], 'AuditLog: no UPDATE, DELETE or TRUNCATE');
  for (const t of D3_TABLES) {
    assert.deepEqual(await held(t), ['DELETE', 'INSERT', 'SELECT', 'UPDATE'], `D3 table ${t} keeps its privileges (D3 is not part of H3)`);
  }
  // Other business tables still hold DELETE (only Employee changed): spot-check a cascading child and a token table.
  assert.deepEqual(await held('Notification'), ['DELETE', 'INSERT', 'SELECT', 'UPDATE']);
  assert.deepEqual(await held('AccountLinkToken'), ['INSERT', 'SELECT', 'UPDATE'], 'the code never deletes tokens');
  for (const t of ['Employee', 'AuditLog', 'AccountLinkToken']) {
    const [pub] = await rows<{ n: number }>(
      owner,
      `SELECT count(*)::int AS n FROM aclexplode((SELECT relacl FROM pg_class WHERE oid = format('public.%I', $1::text)::regclass)) a WHERE a.grantee = 0`,
      t,
    );
    assert.equal(pub.n, 0, `PUBLIC holds nothing on ${t}`);
  }
});

test('H3-02 triggers and functions: exactly the approved definitions, enabled, owned by the owner, no PUBLIC EXECUTE', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  const triggers = await rows<{ tbl: string; name: string; fn: string; bits: number; enabled: string; has_when: boolean }>(
    owner,
    `SELECT c.relname::text AS tbl, g.tgname::text AS name, p.proname::text AS fn, g.tgtype::int AS bits,
            g.tgenabled::text AS enabled, g.tgqual IS NOT NULL AS has_when
     FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid JOIN pg_proc p ON p.oid = g.tgfoid
     WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('Employee', 'AuditLog') AND NOT g.tgisinternal
     ORDER BY c.relname COLLATE "C", g.tgname COLLATE "C"`,
  );
  // tgtype bits: 1 row, 2 before, 8 delete, 16 update, 32 truncate.
  assert.deepEqual(triggers, [
    { tbl: 'AuditLog', name: 'AuditLog_h3_append_only', fn: 'h3_refuse_audit_change', bits: 27, enabled: 'O', has_when: false },
    { tbl: 'AuditLog', name: 'AuditLog_h3_no_truncate', fn: 'h3_refuse_audit_change', bits: 34, enabled: 'O', has_when: false },
    { tbl: 'Employee', name: 'Employee_h3_identity_immutable', fn: 'h3_employee_identity_guard', bits: 19, enabled: 'O', has_when: true },
    { tbl: 'Employee', name: 'Employee_h3_no_delete', fn: 'h3_refuse_employee_delete', bits: 11, enabled: 'O', has_when: false },
    { tbl: 'Employee', name: 'Employee_h3_no_truncate', fn: 'h3_refuse_employee_delete', bits: 34, enabled: 'O', has_when: false },
    { tbl: 'Employee', name: 'Employee_rbac_guard', fn: 'rbac_employee_guard', bits: 19, enabled: 'O', has_when: false },
  ]);
  const fns = await rows<{ name: string; owned: boolean; definer: boolean; lang: string; config: string; public_exec: boolean }>(
    owner,
    `SELECT p.proname::text AS name, p.proowner = (SELECT oid FROM pg_roles WHERE rolname = current_user) AS owned,
            p.prosecdef AS definer, l.lanname::text AS lang, array_to_string(p.proconfig, ',') AS config,
            has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec
     FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
     WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'h3\\_%' ORDER BY p.proname COLLATE "C"`,
  );
  assert.deepEqual(
    fns.map((f) => f.name),
    ['h3_employee_identity_guard', 'h3_refuse_audit_change', 'h3_refuse_employee_delete'],
  );
  for (const f of fns) {
    assert.deepEqual(
      { owned: f.owned, definer: f.definer, lang: f.lang, config: f.config, public_exec: f.public_exec },
      { owned: true, definer: false, lang: 'plpgsql', config: 'search_path=pg_catalog, public, pg_temp', public_exec: false },
      f.name,
    );
  }
  const [r] = await rows<{ n: number }>(owner, `SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'rbac\\_%'`);
  assert.equal(r.n, 19, 'the 19 rbac_* functions are unchanged (H3 functions use another prefix)');
});

test('H3-03 foreign keys: only AccountLinkToken_employeeId_fkey changed (CASCADE -> RESTRICT); every other Employee FK is as before', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  const fk = (name: string) =>
    rows<{ del: string; upd: string; valid: boolean }>(
      owner,
      `SELECT confdeltype::text AS del, confupdtype::text AS upd, convalidated AS valid FROM pg_constraint WHERE conname = $1 AND contype = 'f'`, name,
    );
  assert.deepEqual(await fk('AccountLinkToken_employeeId_fkey'), [{ del: 'r', upd: 'c', valid: true }]);
  assert.deepEqual(await fk('AccountLinkToken_issuedById_fkey'), [{ del: 'n', upd: 'c', valid: true }], 'the issuer key is unchanged (SET NULL)');
  const cascades = await rows<{ name: string }>(
    owner,
    `SELECT conname::text AS name FROM pg_constraint WHERE contype = 'f' AND confrelid = 'public."Employee"'::regclass AND confdeltype = 'c' ORDER BY conname COLLATE "C"`,
  );
  assert.deepEqual(cascades.map((c) => c.name), [
    'Attendance_employeeId_fkey', 'CollegeVisit_visitedById_fkey', 'DailyReport_employeeId_fkey', 'LeaveRequest_employeeId_fkey',
    'MeetingActionItem_assignedToId_fkey', 'MeetingParticipant_employeeId_fkey', 'Meeting_hostId_fkey', 'Notification_recipientId_fkey',
    'SalesFollowup_conductedById_fkey', 'TdsAccess_employeeId_fkey', 'TdsCredential_employeeId_fkey', 'TdsSession_employeeId_fkey',
  ], 'the remaining 12 cascades are untouched (they cannot fire: Employee rows cannot be deleted)');
});

// =====================================================================================================
// Owner-level behaviour: only the triggers protect here (SQLSTATE 23514)
// =====================================================================================================

test('H3-04 Employee DELETE and TRUNCATE are refused for the table owner (23514); the row survives', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  await rolledBack(owner, async (tx) => {
    const e = await newEmployee(tx);
    await refusedInTx(tx, '23514', H3_EMPLOYEE_DELETE, `DELETE FROM public."Employee" WHERE "id" = $1::uuid`, e.id);
    await refusedInTx(tx, '23514', H3_EMPLOYEE_DELETE, `DELETE FROM public."Employee" WHERE "employeeId" = $1`, e.employeeId);
    assert.equal(await count(tx, 'Employee', `"id" = $1::uuid`, e.id), 1);
    // A plain TRUNCATE never reaches the trigger: PostgreSQL itself refuses to truncate a table that other tables
    // reference (0A000). That is a separate, built-in layer.
    await refusedInTx(tx, '0A000', /cannot truncate a table referenced in a foreign key constraint/, `TRUNCATE public."Employee"`);
    // TRUNCATE ... CASCADE gets past that check; the statement trigger on Employee (the named table, processed first) refuses.
    await refusedInTx(tx, '23514', H3_EMPLOYEE_TRUNCATE, `TRUNCATE public."Employee" CASCADE`);
    assert.equal(await count(tx, 'Employee', `"id" = $1::uuid`, e.id), 1);
  });
});

test('H3-05 Employee lifecycle still works: profile edits, deactivation, reactivation and no-op identity updates', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  await rolledBack(owner, async (tx) => {
    const e = await newEmployee(tx);
    const set = (sql: string) => tx.$executeRawUnsafe(`UPDATE public."Employee" SET ${sql} WHERE "id" = $1::uuid`, e.id);
    assert.equal(await set(`"name" = 'Renamed', "designation" = 'Senior Test', "updatedAt" = now()`), 1);
    assert.equal(await set(`"email" = 'h3t-renamed-${e.id.slice(0, 8)}@example.test'`), 1);
    assert.equal(await set(`"status" = 'INACTIVE'`), 1, 'deactivation is the retirement path');
    assert.equal(await set(`"status" = 'ACTIVE'`), 1);
    // Writing an identity column back with its own value is not a change (the trigger fires only on a real change).
    assert.equal(await set(`"id" = "id", "employeeId" = "employeeId", "createdAt" = "createdAt"`), 1);
    const [row] = await rows<{ name: string; status: string }>(tx, `SELECT "name", "status" FROM public."Employee" WHERE "id" = $1::uuid`, e.id);
    assert.deepEqual(row, { name: 'Renamed', status: 'ACTIVE' });
  });
});

test('H3-06 Employee.id, employeeId and createdAt are immutable, each on its own (23514), also together', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  await rolledBack(owner, async (tx) => {
    const e = await newEmployee(tx);
    const upd = (set: string) => `UPDATE public."Employee" SET ${set} WHERE "id" = $1::uuid`;
    await refusedInTx(tx, '23514', /h3: Employee\.id is immutable/, upd(`"id" = $2::uuid`), e.id, randomUUID());
    await refusedInTx(tx, '23514', /h3: Employee\.employeeId is immutable/, upd(`"employeeId" = 'H3T-CHANGED'`), e.id);
    await refusedInTx(tx, '23514', /h3: Employee\.createdAt is immutable/, upd(`"createdAt" = "createdAt" + interval '1 second'`), e.id);
    await refusedInTx(tx, '23514', /h3: Employee\.employeeId is immutable/, upd(`"name" = 'x', "employeeId" = 'H3T-CHANGED'`), e.id);
    const [row] = await rows<{ employeeId: string; name: string }>(tx, `SELECT "employeeId", "name" FROM public."Employee" WHERE "id" = $1::uuid`, e.id);
    assert.deepEqual(row, { employeeId: e.employeeId, name: `H3 Test ${e.id.slice(0, 8)}` }, 'a refused multi-column update changes nothing');
  });
});

test('H3-07 the existing Employee RBAC guard still applies (deactivation with an active role is refused, 23514)', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  await rolledBack(owner, async (tx) => {
    const roles = await rows<{ code: string; id: string }>(tx, `SELECT "code", "id"::text AS id FROM public."Role" WHERE "code" IN ('FOUNDER', 'EMPLOYEE')`);
    const role = Object.fromEntries(roles.map((r) => [r.code, r.id]));
    assert.ok(role.FOUNDER && role.EMPLOYEE, 'catalogue roles exist');
    const founder = await newEmployee(tx);
    const person = await newEmployee(tx);
    const assign = (employeeId: string, roleId: string, by: string | null) =>
      tx.$executeRawUnsafe(
        `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'h3 test assignment', now() - interval '1 second')`,
        randomUUID(), employeeId, roleId, by,
      );
    await assign(founder.id, role.FOUNDER, null);
    await assign(person.id, role.EMPLOYEE, founder.id);
    await refusedInTx(tx, '23514', /revoke every active role/, `UPDATE public."Employee" SET "status" = 'INACTIVE' WHERE "id" = $1::uuid`, person.id);
    await refusedInTx(tx, '23514', /revoke every active role/, `UPDATE public."Employee" SET "identityVerifiedAt" = NULL WHERE "id" = $1::uuid`, person.id);
    // A refused DELETE of an employee who holds a role is refused by the H3 trigger first; history is untouched.
    await refusedInTx(tx, '23514', H3_EMPLOYEE_DELETE, `DELETE FROM public."Employee" WHERE "id" = $1::uuid`, person.id);
  });
});

test('H3-08 AuditLog is append-only for the table owner: UPDATE, DELETE and TRUNCATE refused (23514); INSERT and SELECT work', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  await rolledBack(owner, async (tx) => {
    const before = await count(tx, 'AuditLog');
    const entityId = `h3-${randomUUID()}`;
    assert.equal(await insertAudit(tx, entityId), 1, 'INSERT still works');
    assert.equal(await count(tx, 'AuditLog', `"entityId" = $1`, entityId), 1, 'SELECT still works');
    await refusedInTx(tx, '23514', H3_AUDIT('UPDATE'), `UPDATE public."AuditLog" SET "details" = 'tampered' WHERE "entityId" = $1`, entityId);
    await refusedInTx(tx, '23514', H3_AUDIT('UPDATE'), `UPDATE public."AuditLog" SET "action" = 'X'`);
    await refusedInTx(tx, '23514', H3_AUDIT('DELETE'), `DELETE FROM public."AuditLog" WHERE "entityId" = $1`, entityId);
    await refusedInTx(tx, '23514', H3_AUDIT('DELETE'), `DELETE FROM public."AuditLog"`);
    await refusedInTx(tx, '23514', H3_AUDIT('TRUNCATE'), `TRUNCATE public."AuditLog"`);
    assert.equal(await count(tx, 'AuditLog'), before + 1, 'no audit row was removed or changed');
    const [row] = await rows<{ details: string | null; action: string }>(tx, `SELECT "details", "action" FROM public."AuditLog" WHERE "entityId" = $1`, entityId);
    assert.deepEqual(row, { details: null, action: 'H3_TEST' });
  });
});

test('H3-09 AccountLinkToken: Employee removal is restricted by the foreign key (23503) even if the trigger were off', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  await rolledBack(owner, async (tx) => {
    const withToken = await newEmployee(tx);
    const without = await newEmployee(tx);
    const token = (employeeId: string, extra = '') =>
      tx.$executeRawUnsafe(
        `INSERT INTO public."AccountLinkToken" ("id", "employeeId", "tokenHash", "purpose", "expiresAt")
         VALUES ($1::uuid, $2::uuid, $3, 'INVITE', now() + interval '1 day')${extra}`,
        randomUUID(), employeeId, randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, ''),
      );
    assert.equal(await token(withToken.id), 1, 'token creation works');
    // With the trigger in place the trigger refuses first.
    await refusedInTx(tx, '23514', H3_EMPLOYEE_DELETE, `DELETE FROM public."Employee" WHERE "id" = $1::uuid`, withToken.id);
    // Disable the trigger inside this rolled-back transaction to prove the foreign key itself restricts (defence in depth).
    await tx.$executeRawUnsafe(`ALTER TABLE public."Employee" DISABLE TRIGGER "Employee_h3_no_delete"`);
    await refusedInTx(tx, '23503', /AccountLinkToken_employeeId_fkey/, `DELETE FROM public."Employee" WHERE "id" = $1::uuid`, withToken.id);
    assert.equal(await count(tx, 'Employee', `"id" = $1::uuid`, withToken.id), 1);
    assert.equal((await rows<{ n: number }>(tx, `SELECT count(*)::int AS n FROM public."AccountLinkToken" WHERE "employeeId" = $1::uuid`, withToken.id))[0].n, 1, 'the token survives');
    // Positive control: the same DELETE succeeds for an employee with no token, so the foreign key is what refused above.
    assert.equal(await tx.$executeRawUnsafe(`DELETE FROM public."Employee" WHERE "id" = $1::uuid`, without.id), 1);
  });
});

test('H3-10 AccountLinkToken lifecycle is unchanged: create, consume, revoke, expire and owner clean-up of a token row', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  await rolledBack(owner, async (tx) => {
    const e = await newEmployee(tx);
    const hash = () => randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    const [used, revoked, expired, cleanup] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    for (const [id, expires] of [[used, '1 day'], [revoked, '1 day'], [expired, '-1 day'], [cleanup, '1 day']] as const) {
      assert.equal(
        await tx.$executeRawUnsafe(
          `INSERT INTO public."AccountLinkToken" ("id", "employeeId", "tokenHash", "purpose", "expiresAt")
           VALUES ($1::uuid, $2::uuid, $3, 'INVITE', now() + $4::interval)`, id, e.id, hash(), expires),
        1,
      );
    }
    assert.equal(await tx.$executeRawUnsafe(`UPDATE public."AccountLinkToken" SET "usedAt" = now(), "usedByAuthUserId" = $2::uuid WHERE "id" = $1::uuid`, used, randomUUID()), 1, 'consumption');
    assert.equal(await tx.$executeRawUnsafe(`UPDATE public."AccountLinkToken" SET "revokedAt" = now() WHERE "id" = $1::uuid`, revoked), 1, 'revocation');
    const [open1] = await rows<{ n: number }>(tx, `SELECT count(*)::int AS n FROM public."AccountLinkToken" WHERE "employeeId" = $1::uuid AND "usedAt" IS NULL AND "revokedAt" IS NULL AND "expiresAt" > now()`, e.id);
    assert.equal(open1.n, 1, 'only the unused, unrevoked, unexpired token is redeemable (the cleanup one)');
    assert.equal(await tx.$executeRawUnsafe(`DELETE FROM public."AccountLinkToken" WHERE "id" = $1::uuid`, cleanup), 1, 'a token row itself can still be cleaned up by the owner');
  });
});

// =====================================================================================================
// Runtime-login behaviour (awfishub_t_app): privilege errors (42501) where a privilege is missing
// =====================================================================================================

test('H3-11 app login: Employee DELETE and TRUNCATE denied (42501); INSERT, UPDATE and deactivation work', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  await rolledBack(app, async (tx) => {
    const e = await newEmployee(tx); // INSERT as the app login
    await refusedInTx(tx, '42501', denied('Employee'), `DELETE FROM public."Employee" WHERE "id" = $1::uuid`, e.id);
    await refusedInTx(tx, '42501', denied('Employee'), `TRUNCATE public."Employee"`); // privilege check comes before the foreign-key check
    assert.equal(await count(tx, 'Employee', `"id" = $1::uuid`, e.id), 1);
    assert.equal(await tx.$executeRawUnsafe(`UPDATE public."Employee" SET "designation" = 'Edited', "updatedAt" = now() WHERE "id" = $1::uuid`, e.id), 1);
    assert.equal(await tx.$executeRawUnsafe(`UPDATE public."Employee" SET "status" = 'INACTIVE' WHERE "id" = $1::uuid`, e.id), 1);
  });
});

test('H3-12 app login: Employee identity columns are immutable (23514) while ordinary updates pass', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  await rolledBack(app, async (tx) => {
    const e = await newEmployee(tx);
    await refusedInTx(tx, '23514', /h3: Employee\.id is immutable/, `UPDATE public."Employee" SET "id" = $2::uuid WHERE "id" = $1::uuid`, e.id, randomUUID());
    await refusedInTx(tx, '23514', /h3: Employee\.employeeId is immutable/, `UPDATE public."Employee" SET "employeeId" = 'H3T-X' WHERE "id" = $1::uuid`, e.id);
    await refusedInTx(tx, '23514', /h3: Employee\.createdAt is immutable/, `UPDATE public."Employee" SET "createdAt" = now() + interval '1 day' WHERE "id" = $1::uuid`, e.id);
    assert.equal(await tx.$executeRawUnsafe(`UPDATE public."Employee" SET "name" = 'Fine' WHERE "id" = $1::uuid`, e.id), 1);
  });
});

test('H3-13 app login: AuditLog UPDATE, DELETE and TRUNCATE denied (42501); INSERT and SELECT work', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  await rolledBack(app, async (tx) => {
    const entityId = `h3-${randomUUID()}`;
    assert.equal(await insertAudit(tx, entityId), 1);
    assert.equal(await count(tx, 'AuditLog', `"entityId" = $1`, entityId), 1);
    await refusedInTx(tx, '42501', denied('AuditLog'), `UPDATE public."AuditLog" SET "details" = 'tampered' WHERE "entityId" = $1`, entityId);
    await refusedInTx(tx, '42501', denied('AuditLog'), `DELETE FROM public."AuditLog" WHERE "entityId" = $1`, entityId);
    await refusedInTx(tx, '42501', denied('AuditLog'), `TRUNCATE public."AuditLog"`);
    assert.equal(await count(tx, 'AuditLog', `"entityId" = $1`, entityId), 1);
  });
});

test('H3-14 app login: AccountLinkToken create and consume work; DELETE of a token is still denied (42501)', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  await rolledBack(app, async (tx) => {
    const e = await newEmployee(tx);
    const id = randomUUID();
    assert.equal(
      await tx.$executeRawUnsafe(
        `INSERT INTO public."AccountLinkToken" ("id", "employeeId", "tokenHash", "purpose", "expiresAt")
         VALUES ($1::uuid, $2::uuid, $3, 'INVITE', now() + interval '1 day')`,
        id, e.id, randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, ''),
      ),
      1,
    );
    assert.equal(await tx.$executeRawUnsafe(`UPDATE public."AccountLinkToken" SET "usedAt" = now(), "usedByAuthUserId" = $2::uuid WHERE "id" = $1::uuid`, id, randomUUID()), 1);
    await refusedInTx(tx, '42501', denied('AccountLinkToken'), `DELETE FROM public."AccountLinkToken" WHERE "id" = $1::uuid`, id);
  });
});
