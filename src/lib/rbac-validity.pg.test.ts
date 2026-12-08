// Real-PostgreSQL tests for Milestone 7B-H2: RBAC validity at millisecond precision
// (prisma/migrations/20261206180000_h2_rbac_validity_ms_precision; docs/database/RBAC.md section 13).
// 7 tests (H2-01 .. H2-07); the behaviour tests run once as the owner and once as the app login.
// The H0 (33) and H1 (27) tests are separate and unchanged.
//
// Opt-in: each test needs its connection variables (see src/lib/pg-test-harness.ts) and refuses any
// target other than localhost:5432/awfishub_migration_check:
//   owner  AWFISHUB_PG_TEST_URL      migration owner
//   app    AWFISHUB_PG_TEST_APP_URL  awfishub_t_app (member of awfishub_app)
// Preconditions: all 9 migrations deployed, scripts/db/h1-revoke-public-temp.sql run, the app test
// login re-created.
//   node --import tsx --test src/lib/rbac-validity.pg.test.ts
//
// Data written: nothing is committed. Every Employee (employeeId H2T-*) and every assignment is created
// inside a transaction that is always rolled back.
//
// Determinism: now() is fixed for a whole transaction, and the database stores a TIMESTAMPTZ(3) value as
// now() rounded to the millisecond, so every assertion compares values derived from that one instant.
// No test sleeps or depends on elapsed time. Before H2, H2-02, H2-03 and H2-06 failed whenever the
// rounding went up (about half of all transactions); the tests report how many of their transactions
// hit that case.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  connectPgTest,
  ownerLoginOf,
  pgTestSkip,
  pgTestTargets,
  RBAC_GROUPS,
  TEST_LOGINS,
  type PgTestConnection,
} from './pg-test-harness';

const PINNED_SEARCH_PATH = 'search_path=pg_catalog, public, pg_temp';
const ROUNDS = 50;

// ---------- connections ----------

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
const ownerLogin = () => ownerLoginOf(targets.owner!);

const SKIP_OWNER = pgTestSkip(process.env, ['owner']);
const SKIP_APP = pgTestSkip(process.env, ['owner', 'app']);
/** Behaviour tests run in both contexts: the migration owner and the runtime (app) login. */
const CONTEXTS: { connection: PgTestConnection; skip: string | false }[] = [
  { connection: 'owner', skip: SKIP_OWNER },
  { connection: 'app', skip: SKIP_APP },
];

type Sql = Pick<Prisma.TransactionClient, '$executeRawUnsafe' | '$queryRawUnsafe'>;
const rows = <T>(db: Sql, sql: string, ...values: unknown[]) => db.$queryRawUnsafe<T[]>(sql, ...values);

// ---------- SQLSTATE-aware assertions ----------

/** SQLSTATE of a Prisma raw-query error (P2010 meta.code, or "Code: `xxxxx`" in the message). */
function sqlstateOf(err: unknown): string | undefined {
  const meta = typeof err === 'object' && err !== null ? (err as { meta?: { code?: unknown } }).meta : undefined;
  if (typeof meta?.code === 'string' && /^[0-9A-Z]{5}$/.test(meta.code)) return meta.code;
  const m = String((err as Error)?.message ?? '').match(/Code: `?([0-9A-Z]{5})`?/);
  return m?.[1];
}

/** The statement must fail with exactly `sqlstate`, and the error text must match `pattern`. */
async function rejectsWith(promise: Promise<unknown>, sqlstate: string, pattern: RegExp) {
  await assert.rejects(promise, (err: unknown) => {
    const message = String((err as Error)?.message ?? err);
    assert.equal(sqlstateOf(err), sqlstate, `expected SQLSTATE ${sqlstate}, got: ${message}`);
    assert.match(message, pattern);
    return true;
  });
}

class RolledBack extends Error {}

/** Runs `fn` in one transaction that is always rolled back (also when every statement succeeds). */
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
  assert.fail('the transaction must have been rolled back');
}

let savepoints = 0;
/** Inside a transaction: the statement must fail as specified; the transaction stays usable. */
async function refusedInTx(tx: Sql, sqlstate: string, pattern: RegExp, sql: string, ...values: unknown[]) {
  const name = `h2_probe_${++savepoints}`;
  await tx.$executeRawUnsafe(`SAVEPOINT ${name}`);
  await rejectsWith(tx.$executeRawUnsafe(sql, ...values), sqlstate, pattern);
  await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${name}`);
}

// ---------- fixtures (always inside a rolled-back transaction) ----------

let rolePromise: Promise<Record<string, string>> | undefined;
function roleIds(): Promise<Record<string, string>> {
  rolePromise ??= (async () => {
    const owner = await open('owner');
    const r = await rows<{ code: string; id: string }>(owner, `SELECT "code", "id"::text AS id FROM public."Role"`);
    const roles = Object.fromEntries(r.map((x) => [x.code, x.id]));
    assert.ok(roles.FOUNDER && roles.EMPLOYEE, 'catalogue roles exist');
    return roles;
  })();
  return rolePromise;
}

/** A verified, active, non-demo employee (H2T-*), created in the caller's transaction. */
async function makeEmployee(tx: Sql): Promise<string> {
  const id = randomUUID();
  const t = id.slice(0, 8);
  await tx.$executeRawUnsafe(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "role", "status", "isDemo",
                                   "identityVerifiedAt", "authUserId", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', 'EMPLOYEE', 'ACTIVE', false, now(), NULL, now())`,
    id, `H2T-${t}`, `H2 Test ${t}`, `h2t-${t}@example.test`,
  );
  return id;
}

/**
 * FOUNDER through the system procedure (assignedById NULL). `validFrom` / `validTo` are SQL expressions
 * from this file only; `validFrom` null means the column default applies (the H2 case).
 */
async function assignFounder(tx: Sql, employeeId: string, roleId: string, validFrom: string | null, validTo: string | null = null) {
  const id = randomUUID();
  const cols = ['"id"', '"employeeId"', '"roleId"', '"assignedById"', '"reason"'];
  const vals = ['$1::uuid', '$2::uuid', '$3::uuid', 'NULL', `'h2 test assignment'`];
  if (validFrom !== null) { cols.push('"validFrom"'); vals.push(validFrom); }
  if (validTo !== null) { cols.push('"validTo"'); vals.push(validTo); }
  assert.equal(
    await tx.$executeRawUnsafe(`INSERT INTO public."EmployeeRole" (${cols.join(', ')}) VALUES (${vals.join(', ')})`, id, employeeId, roleId),
    1,
  );
  return id;
}

/** Delegation by `byId` (EMPLOYEE role, database-default validFrom): needs an active rbac.roles.assign. */
const DELEGATE_SQL =
  `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason")
   VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'h2 test delegation')`;

type Probe = { holds: boolean; founder: boolean; stored_is_now_ms: boolean; rounded_up: boolean };
/** State of one assignment as seen by the RBAC helpers, in the current transaction. */
async function probe(tx: Sql, employeeId: string, assignmentId: string): Promise<Probe> {
  const [p] = await rows<Probe>(tx,
    `SELECT public.rbac_holds_code($1::uuid, 'rbac.roles.assign') AS holds,
            public.rbac_is_founder($1::uuid) AS founder,
            er."validFrom" = now()::timestamptz(3) AS stored_is_now_ms,
            er."validFrom" > now() AS rounded_up
     FROM public."EmployeeRole" er WHERE er."id" = $2::uuid`,
    employeeId, assignmentId);
  assert.ok(p, 'the assignment row is visible in its own transaction');
  return p;
}

// =====================================================================================================
// H2-01: the function itself
// =====================================================================================================

for (const { connection, skip } of CONTEXTS) {
  test(`H2-01 [${connection}] rbac_is_active at millisecond precision, in one transaction`, { skip }, async () => {
    const db = await open(connection);
    await rolledBack(db, async (tx) => {
      const [r] = await rows<Record<string, boolean>>(tx,
        `SELECT public.rbac_is_active(NULL, now()::timestamptz(3), NULL) AS stamped_now,
                public.rbac_is_active(NULL, now()::timestamptz(3) - interval '1 millisecond', NULL) AS prev_ms,
                public.rbac_is_active(NULL, now()::timestamptz(3) + interval '1 millisecond', NULL) AS next_ms,
                public.rbac_is_active(NULL, now() + interval '1 day', NULL) AS future,
                public.rbac_is_active(NULL, now() - interval '1 day', now()::timestamptz(3)) AS ends_now,
                public.rbac_is_active(NULL, now() - interval '1 day', now()::timestamptz(3) + interval '1 millisecond') AS ends_next_ms,
                public.rbac_is_active(now(), now() - interval '1 day', NULL) AS revoked`);
      assert.deepEqual(r, {
        stamped_now: true,   // the same-transaction case (fixed by H2)
        prev_ms: true,
        next_ms: false,      // future-dated by one millisecond
        future: false,
        ends_now: false,     // expired at this millisecond
        ends_next_ms: true,
        revoked: false,
      });
    });
  });
}

// =====================================================================================================
// H2-02 .. H2-05: assignments seen by rbac_holds_code / rbac_is_founder in the same transaction
// =====================================================================================================

for (const { connection, skip } of CONTEXTS) {
  test(`H2-02 [${connection}] FOUNDER with the database-default validFrom is active at once in the same transaction (rolled back)`, { skip }, async (t) => {
    const db = await open(connection);
    const roles = await roleIds();
    await rolledBack(db, async (tx) => {
      const founder = await makeEmployee(tx);
      const person = await makeEmployee(tx);
      const id = await assignFounder(tx, founder, roles.FOUNDER, null);
      const p = await probe(tx, founder, id);
      assert.equal(p.stored_is_now_ms, true, 'the default stores now() rounded to the millisecond');
      assert.equal(p.holds, true, 'rbac_holds_code sees the new FOUNDER assignment');
      assert.equal(p.founder, true, 'rbac_is_founder sees the new FOUNDER assignment');
      // The delegation trigger checks the same assignment.
      assert.equal(await tx.$executeRawUnsafe(DELEGATE_SQL, randomUUID(), person, roles.EMPLOYEE, founder), 1);
      t.diagnostic(`stored validFrom later than now(): ${p.rounded_up}`);
    });
  });

  test(`H2-03 [${connection}] FOUNDER with an explicit validFrom = now() is active in the same transaction (rolled back)`, { skip }, async (t) => {
    const db = await open(connection);
    const roles = await roleIds();
    await rolledBack(db, async (tx) => {
      const founder = await makeEmployee(tx);
      const person = await makeEmployee(tx);
      const id = await assignFounder(tx, founder, roles.FOUNDER, 'now()');
      const p = await probe(tx, founder, id);
      assert.equal(p.stored_is_now_ms, true);
      assert.equal(p.holds, true);
      assert.equal(p.founder, true);
      assert.equal(await tx.$executeRawUnsafe(DELEGATE_SQL, randomUUID(), person, roles.EMPLOYEE, founder), 1);
      t.diagnostic(`stored validFrom later than now(): ${p.rounded_up}`);
    });
  });

  test(`H2-04 [${connection}] future-dated FOUNDER (now() + 1 day) stays inactive; delegation refused (rolled back)`, { skip }, async () => {
    const db = await open(connection);
    const roles = await roleIds();
    await rolledBack(db, async (tx) => {
      const founder = await makeEmployee(tx);
      const person = await makeEmployee(tx);
      const id = await assignFounder(tx, founder, roles.FOUNDER, `now() + interval '1 day'`);
      const p = await probe(tx, founder, id);
      assert.equal(p.holds, false);
      assert.equal(p.founder, false);
      await refusedInTx(tx, '23514', /rbac: assigner lacks rbac\.roles\.assign/, DELEGATE_SQL, randomUUID(), person, roles.EMPLOYEE, founder);
    });
  });

  test(`H2-05 [${connection}] validTo = now()::timestamptz(3) is inactive; validTo = now() + 1 day is active (rolled back)`, { skip }, async () => {
    const db = await open(connection);
    const roles = await roleIds();
    await rolledBack(db, async (tx) => {
      const expired = await makeEmployee(tx);
      const current = await makeEmployee(tx);
      const person = await makeEmployee(tx);
      const e = await assignFounder(tx, expired, roles.FOUNDER, `now() - interval '1 day'`, 'now()::timestamptz(3)');
      const c = await assignFounder(tx, current, roles.FOUNDER, `now() - interval '1 day'`, `now() + interval '1 day'`);
      const pe = await probe(tx, expired, e);
      const pc = await probe(tx, current, c);
      assert.deepEqual({ holds: pe.holds, founder: pe.founder }, { holds: false, founder: false }, 'expired at this millisecond');
      assert.deepEqual({ holds: pc.holds, founder: pc.founder }, { holds: true, founder: true }, 'valid until tomorrow');
      await refusedInTx(tx, '23514', /rbac: assigner lacks rbac\.roles\.assign/, DELEGATE_SQL, randomUUID(), person, roles.EMPLOYEE, expired);
      assert.equal(await tx.$executeRawUnsafe(DELEGATE_SQL, randomUUID(), person, roles.EMPLOYEE, current), 1);
    });
  });
}

// =====================================================================================================
// H2-06: repetition in independent transactions
// =====================================================================================================

for (const { connection, skip } of CONTEXTS) {
  test(`H2-06 [${connection}] ${ROUNDS} independent transactions: default-validFrom FOUNDER, rbac_holds_code, delegation (all rolled back)`, { skip }, async (t) => {
    const db = await open(connection);
    const roles = await roleIds();
    let roundedUp = 0;
    for (let i = 0; i < ROUNDS; i++) {
      await rolledBack(db, async (tx) => {
        const founder = await makeEmployee(tx);
        const person = await makeEmployee(tx);
        const id = await assignFounder(tx, founder, roles.FOUNDER, null);
        const p = await probe(tx, founder, id);
        assert.equal(p.stored_is_now_ms, true, `round ${i + 1}: default validFrom`);
        assert.equal(p.holds, true, `round ${i + 1}: rbac_holds_code`);
        assert.equal(await tx.$executeRawUnsafe(DELEGATE_SQL, randomUUID(), person, roles.EMPLOYEE, founder), 1, `round ${i + 1}: delegation`);
        if (p.rounded_up) roundedUp++;
      });
    }
    t.diagnostic(`${roundedUp} of ${ROUNDS} transactions stored a validFrom later than now() (the pre-H2 failure case)`);
    const owner = await open('owner');
    const [left] = await rows<{ n: number }>(owner, `SELECT count(*)::int AS n FROM public."Employee" WHERE "employeeId" ~ '^H2T-'`);
    assert.equal(left.n, 0, 'nothing was committed');
  });
}

// =====================================================================================================
// H2-07: function attributes and privileges preserved
// =====================================================================================================

test('H2-07 rbac_is_active keeps owner, SECURITY INVOKER, STABLE, sql, pinned search_path and exact EXECUTE', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  const [f] = await rows<{
    owner: string; definer: boolean; volatility: string; language: string; config: string | null; args: string;
    result: string; src: string; acl: string[]; app_exec: boolean; login_exec: boolean; operator_exec: boolean;
    system_exec: boolean; rbac_functions: number;
  }>(
    owner,
    `SELECT pg_get_userbyid(p.proowner)::text AS owner, p.prosecdef AS definer, p.provolatile::text AS volatility,
            l.lanname::text AS language, array_to_string(p.proconfig, ';') AS config,
            pg_get_function_arguments(p.oid) AS args, pg_get_function_result(p.oid) AS result, p.prosrc AS src,
            ARRAY(SELECT format('%s|%s|%s', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END,
                                a.privilege_type, a.is_grantable::text)
                  FROM aclexplode(p.proacl) a) AS acl,
            has_function_privilege($1, p.oid, 'EXECUTE') AS app_exec,
            has_function_privilege($2, p.oid, 'EXECUTE') AS login_exec,
            has_function_privilege($3, p.oid, 'EXECUTE') AS operator_exec,
            has_function_privilege($4, p.oid, 'EXECUTE') AS system_exec,
            (SELECT count(*)::int FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND q.proname LIKE 'rbac\\_%') AS rbac_functions
     FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
     WHERE p.oid = 'public.rbac_is_active(timestamptz, timestamptz, timestamptz)'::regprocedure`,
    RBAC_GROUPS.app, TEST_LOGINS.app, RBAC_GROUPS.operator, RBAC_GROUPS.system,
  );
  assert.ok(f, 'public.rbac_is_active(timestamptz, timestamptz, timestamptz) exists');
  assert.deepEqual(
    { owner: f.owner, definer: f.definer, volatility: f.volatility, language: f.language, config: f.config,
      args: f.args, result: f.result },
    { owner: ownerLogin(), definer: false, volatility: 's', language: 'sql', config: PINNED_SEARCH_PATH,
      args: 'revoked timestamp with time zone, valid_from timestamp with time zone, valid_to timestamp with time zone',
      result: 'boolean' },
  );
  // Exactly the owner's implicit EXECUTE and awfishub_app's EXECUTE: no PUBLIC, no other grantee.
  assert.deepEqual([...f.acl].sort(), [`${RBAC_GROUPS.app}|EXECUTE|false`, `${ownerLogin()}|EXECUTE|false`].sort());
  assert.deepEqual(
    { app: f.app_exec, login: f.login_exec, operator: f.operator_exec, system: f.system_exec },
    { app: true, login: true, operator: false, system: false },
  );
  assert.match(f.src, /valid_from <= now\(\)::timestamptz\(3\)/);
  assert.match(f.src, /valid_to > now\(\)::timestamptz\(3\)/);
  assert.equal(f.rbac_functions, 19);
  const [m] = await rows<{ n: number }>(owner,
    `SELECT count(*)::int AS n FROM public._prisma_migrations
     WHERE migration_name = '20261206180000_h2_rbac_validity_ms_precision' AND finished_at IS NOT NULL AND rolled_back_at IS NULL`);
  assert.equal(m.n, 1, 'the H2 migration is recorded as applied');
});
