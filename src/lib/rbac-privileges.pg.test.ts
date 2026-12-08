// Real-PostgreSQL tests for Milestone 7B-H1 runtime privileges
// (prisma/migrations/20261206120000_h1_runtime_privileges and scripts/db/h1-revoke-public-temp.sql).
// 27 tests (H1-01 .. H1-27), separate from the 33 H0 regression tests.
//
// Opt-in: each test needs its connection variables (see src/lib/pg-test-harness.ts) and refuses any
// target other than localhost:5432/awfishub_migration_check:
//   owner     AWFISHUB_PG_TEST_URL           migration owner (catalogue checks, fixtures, rolled-back probes)
//   app       AWFISHUB_PG_TEST_APP_URL       awfishub_t_app       (member of awfishub_app)
//   operator  AWFISHUB_PG_TEST_OPERATOR_URL  awfishub_t_operator  (member of awfishub_operator)
// Preconditions: all 8 migrations deployed, scripts/db/h1-revoke-public-temp.sql run, both test logins
// re-created. Run this file on its own (not in parallel with account-linking.pg.test.ts, which
// deactivates every legacy Founder).
//   node --import tsx --test src/lib/rbac-privileges.pg.test.ts
//
// Milestone 8.1l: employeeIds are H1T-<run>-* / RBT-H1-<run>-*, recorded in a run-scoped PgFixtureLedger; after() revokes
// their live link tokens, deactivates and unlinks exactly those employees (AuditLog rows stay: append-only).
// Data written: committed Employee rows with employeeId H1T-* (verified, ACTIVE), one RBT-H1-* issuer for H1-13 (8.0:
// account-link administration needs an RBAC Founder; it receives the protected FOUNDER role through the system
// procedure, assignedById NULL, and loses it again through the same procedure, revokedById NULL, before it is
// deactivated and unlinked at the end of H1-13; the revoked assignment row stays as permanent history, excluded from
// the H0 invariant by its RBT- prefix), the account-linking rows of H1-13 (one AccountLinkToken, three AuditLog rows)
// and nothing else. Every RBAC assignment and every probe
// that would change data or privileges if a protection failed runs inside a transaction that is
// always rolled back, so no committed RBAC row references an H1T-* employee (the H0 regression test
// "the migrations created no assignments or grants for real employees" counts non-RBT- rows).
//
// Every refusal is asserted on its SQLSTATE and on the object named in the error; every RBAC rule
// refusal (23514) also on its "rbac:" prefix or constraint name.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  assertFixturesClean,
  connectPgTest,
  PgFixtureLedger,
  ownedObjects,
  ownershipProblems,
  ownerLoginOf,
  pgTestSkip,
  pgTestTargets,
  quoteIdent,
  roleTopologyProblems,
  sharedDependencies,
  sharedDependencyProblems,
  RBAC_GROUPS,
  RBAC_TEST_ROLE_NAMES,
  TEST_LOGINS,
  PG_TEST_DATABASE,
  type PgTestConnection,
} from './pg-test-harness';
import { issueLinkToken, redeemLinkToken, unlinkEmployee } from './account-linking';

// ---------- approved matrix (docs/database/RBAC.md section 12) ----------

const BUSINESS = [
  'Department', 'Employee', 'TdsCredential', 'TdsSession', 'TdsAccess', 'TdsFiling', 'TdsStatusHistory',
  'TdsAssignmentHistory', 'ReportingHistory', 'Task', 'TaskAttachment', 'TaskComment', 'DailyReport', 'Meeting',
  'MeetingParticipant', 'MeetingActionItem', 'College', 'CollegeContact', 'CollegeVisit', 'FDPSession',
  'CollegeAgreement', 'SalesLead', 'SalesFollowup', 'SalesTarget', 'Attendance', 'LeaveRequest', 'Notification',
] as const;
const TOKENS = ['AccountLinkToken'] as const;
const CATALOGUE = ['Role', 'Permission', 'RolePermission', 'PermissionBundle', 'BundlePermission'] as const;
const HISTORY = [
  'EmployeeRole', 'EmployeePermissionGrant', 'EmployeeBundleGrant', 'DepartmentAccessGrant', 'LeaveApproval',
  'AttendanceCorrectionRequest',
] as const;
const AUDIT = 'AuditLog';
const APP_TABLES: readonly string[] = [...BUSINESS, ...TOKENS, ...CATALOGUE, ...HISTORY, AUDIT];
const PRISMA_TABLE = '_prisma_migrations';

const HELPER_FUNCTIONS = [
  'rbac_assert_eligible', 'rbac_assert_founder_target', 'rbac_fail', 'rbac_holds', 'rbac_holds_code',
  'rbac_is_active', 'rbac_is_founder', 'rbac_revoke_only',
];
const TRIGGER_FUNCTIONS = [
  'rbac_append_only_update', 'rbac_attendance_correction_guard', 'rbac_bundle_grant_guard', 'rbac_catalog_guard',
  'rbac_department_grant_guard', 'rbac_employee_guard', 'rbac_employee_role_guard', 'rbac_leave_approval_guard',
  'rbac_leave_request_guard', 'rbac_permission_grant_guard', 'rbac_refuse_delete',
];
const PINNED_SEARCH_PATH = 'search_path=pg_catalog, public, pg_temp';
const BASE_PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];

function expectedPrivileges(table: string): string[] {
  // H3-A (migration 20261207100000): the runtime role no longer holds DELETE on Employee. Every other business table is unchanged.
  if (table === 'Employee') return ['SELECT', 'INSERT', 'UPDATE'];
  if ((BUSINESS as readonly string[]).includes(table)) return ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
  if ((TOKENS as readonly string[]).includes(table) || (HISTORY as readonly string[]).includes(table)) return ['SELECT', 'INSERT', 'UPDATE'];
  if ((CATALOGUE as readonly string[]).includes(table)) return ['SELECT'];
  if (table === AUDIT) return ['SELECT', 'INSERT'];
  return [];
}

/** Wave A tables (5 migrations 20261212*): their privileges and policies are verified by the Wave A migration self-checks; excluded from the H1 pre-Wave-A matrix. */
const WAVE_A_TABLES = ['RoleAdministrationLog', 'AssetCategory', 'Asset', 'AssetAssignment', 'AssetMaintenance', 'Project', 'ProjectMember',
  'ProjectActivity', 'ProjectReview', 'MediaItem', 'Podcast'];

/** The 55 approved policies as "table|policy|command|permissive|roles|qual|with_check". */
function expectedPolicies(): string[] {
  const row = (t: string, pol: string, cmd: string, qual: string, chk: string) =>
    `${t}|${pol}|${cmd}|PERMISSIVE|{awfishub_app}|${qual}|${chk}`;
  const out: string[] = [];
  for (const t of BUSINESS) out.push(row(t, 'awfishub_app_all', 'ALL', 'true', 'true'));
  for (const t of [...TOKENS, ...HISTORY]) {
    out.push(row(t, 'awfishub_app_select', 'SELECT', 'true', '-'));
    out.push(row(t, 'awfishub_app_insert', 'INSERT', '-', 'true'));
    out.push(row(t, 'awfishub_app_update', 'UPDATE', 'true', 'true'));
  }
  for (const t of CATALOGUE) out.push(row(t, 'awfishub_app_select', 'SELECT', 'true', '-'));
  out.push(row(AUDIT, 'awfishub_app_select', 'SELECT', 'true', '-'));
  out.push(row(AUDIT, 'awfishub_app_insert', 'INSERT', '-', 'true'));
  return out.sort();
}

// ---------- connections ----------

const targets = pgTestTargets();
const clients = new Map<PgTestConnection, PrismaClient>();
const ledger = new PgFixtureLedger('rbac-privileges');
after(async () => {
  try {
    if (ledger.employees.length) {
      const report = await ledger.cleanup(await open('owner'));
      console.log(`# cleanup ${JSON.stringify(report)}`);
      assertFixturesClean(report);
    }
  } finally {
    await Promise.all(Array.from(clients.values()).map((c) => c.$disconnect()));
  }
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
const SKIP_OPERATOR = pgTestSkip(process.env, ['owner', 'operator']);

type Sql = Pick<Prisma.TransactionClient, '$executeRawUnsafe' | '$queryRawUnsafe'>;
const rows = <T>(db: Sql, sql: string, ...values: unknown[]) => db.$queryRawUnsafe<T[]>(sql, ...values);
/** Table name in SQL: public."Name". Names come only from the constants above (checked again here). */
function tbl(table: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) throw new Error('refusing: unexpected table name');
  return `public."${table}"`;
}

// ---------- SQLSTATE-aware assertions ----------

/** SQLSTATE of a Prisma raw-query error (P2010 meta.code, or "Code: `xxxxx`" in the message). */
function sqlstateOf(err: unknown): string | undefined {
  const meta = typeof err === 'object' && err !== null ? (err as { meta?: { code?: unknown } }).meta : undefined;
  if (typeof meta?.code === 'string' && /^[0-9A-Z]{5}$/.test(meta.code)) return meta.code;
  const m = String((err as Error)?.message ?? '').match(/Code: `?([0-9A-Z]{5})`?/);
  return m?.[1];
}

/** The statement must fail with exactly `sqlstate`, and the error text must match `pattern` (object name). */
async function rejectsWith(promise: Promise<unknown>, sqlstate: string, pattern: RegExp) {
  await assert.rejects(promise, (err: unknown) => {
    const message = String((err as Error)?.message ?? err);
    assert.equal(sqlstateOf(err), sqlstate, `expected SQLSTATE ${sqlstate}, got: ${message}`);
    assert.match(message, pattern);
    return true;
  });
}

const denied = (object: string) => new RegExp(`permission denied for (table|relation) "?${object}"?(\\W|$)`);
const notOwner = (object: string) => new RegExp(`must be owner of (table|relation) "?${object}"?(\\W|$)`);

class RolledBack extends Error {}

/** Runs `fn` in one transaction that is always rolled back (also when every statement succeeds). */
async function rolledBack(db: PrismaClient, fn: (tx: Sql) => Promise<void>, isolationLevel?: Prisma.TransactionIsolationLevel) {
  try {
    await db.$transaction(
      async (tx) => {
        await fn(tx);
        throw new RolledBack();
      },
      { timeout: 60_000, maxWait: 10_000, ...(isolationLevel ? { isolationLevel } : {}) },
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
  const name = `h1_probe_${++savepoints}`;
  await tx.$executeRawUnsafe(`SAVEPOINT ${name}`);
  await rejectsWith(tx.$executeRawUnsafe(sql, ...values), sqlstate, pattern);
  await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${name}`);
}

// ---------- catalogue helpers ----------

async function tablePrivileges() {
  const [{ v }] = await rows<{ v: number }>(await open('owner'), `SELECT current_setting('server_version_num')::int AS v`);
  return v >= 170000 ? [...BASE_PRIVILEGES, 'MAINTAIN'] : BASE_PRIVILEGES;
}

/** granted[role][table] = sorted privileges actually held (directly or inherited), from has_table_privilege. */
async function privilegeMap(roles: string[], tables: readonly string[]) {
  const owner = await open('owner');
  const privs = await tablePrivileges();
  const result = await rows<{ role: string; tbl: string; priv: string }>(
    owner,
    `SELECT r AS role, t AS tbl, p AS priv
     FROM unnest($1::text[]) r CROSS JOIN unnest($2::text[]) t CROSS JOIN unnest($3::text[]) p
     WHERE has_table_privilege(r, format('public.%I', t), p)`,
    roles, [...tables], privs,
  );
  const map: Record<string, Record<string, string[]>> = {};
  for (const role of roles) {
    map[role] = {};
    for (const t of tables) map[role][t] = [];
  }
  for (const r of result) map[r.role][r.tbl].push(r.priv);
  for (const role of roles) for (const t of tables) map[role][t].sort();
  return map;
}

async function assertExactPrivileges(tables: readonly string[]) {
  const map = await privilegeMap([RBAC_GROUPS.app, TEST_LOGINS.app], tables);
  for (const role of [RBAC_GROUPS.app, TEST_LOGINS.app]) {
    for (const t of tables) {
      assert.deepEqual(map[role][t], expectedPrivileges(t).slice().sort(), `${role} on ${t}`);
    }
  }
}

// ---------- fixtures (owner, committed, H1T-*) ----------

type Emp = { id: string; email: string };
type Fixtures = { founder: Emp; person: Emp; staff: Emp; issuer: Emp; target: Emp; roles: Record<string, string> };
let fixturePromise: Promise<Fixtures> | undefined;

async function makeEmployee(owner: PrismaClient, opts: { legacyRole?: string; linked?: boolean; prefix?: string } = {}): Promise<Emp> {
  const id = ledger.trackEmployee(randomUUID()); // registered before the INSERT
  const code = ledger.code(opts.prefix ?? 'H1T-');
  const t = code.slice(code.indexOf(ledger.runId));
  const email = `h1t-${t}@example.test`;
  await owner.$executeRawUnsafe(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "role", "status", "isDemo",
                                   "identityVerifiedAt", "authUserId", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', $5, 'ACTIVE', false, now(), $6::uuid, now())`,
    id, code, `H1 Test ${t}`, email, opts.legacyRole ?? 'EMPLOYEE', opts.linked ? randomUUID() : null,
  );
  return { id, email };
}

function fixtures(): Promise<Fixtures> {
  fixturePromise ??= (async () => {
    const owner = await open('owner');
    const roleRows = await rows<{ code: string; id: string }>(owner, `SELECT "code", "id"::text AS id FROM public."Role"`);
    const roles = Object.fromEntries(roleRows.map((r) => [r.code, r.id]));
    assert.ok(roles.FOUNDER && roles.EMPLOYEE, 'catalogue roles exist');
    return {
      founder: await makeEmployee(owner), // receives the RBAC FOUNDER role only inside rolled-back transactions
      person: await makeEmployee(owner),
      staff: await makeEmployee(owner),
      issuer: await makeEmployee(owner, { linked: true, prefix: 'RBT-H1-' }), // RBAC Founder during H1-13 only (8.0)
      target: await makeEmployee(owner),
      roles,
    };
  })();
  return fixturePromise;
}

// validFrom is set one second back: the column default (now() rounded to TIMESTAMPTZ(3)) can lie up to
// 0.5 ms after now(), which stays fixed for the whole transaction, so an assignment made and used in
// the same transaction would otherwise be "not yet valid" about half the time.
const assign = (tx: Sql, employeeId: string, roleId: string, byId: string | null, id: string = randomUUID()) =>
  tx.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'h1 test assignment', now() - interval '1 second')`,
    id, employeeId, roleId, byId,
  );
const revokeAssignment = (tx: Sql, id: string, byId: string) =>
  tx.$executeRawUnsafe(
    `UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = $2::uuid, "revokeReason" = 'h1 test revocation'
     WHERE "id" = $1::uuid`,
    id, byId,
  );

// ---------- protected FOUNDER role under the G3 architecture ----------
// G3 (20261209110000_protected_role_owner_only): a protected role is assigned or revoked only by the database
// owner (the system procedure). The runtime login can never assign or revoke FOUNDER, so a Founder needed by an
// app-login test is assigned by the OWNER (committed, system procedure) and revoked the same way afterwards
// (the ledger also revokes protected roles at cleanup). The disposable test database keeps its 11-migration
// baseline, where the G3 trigger is absent: the denials that the baseline rbac rules already enforce are asserted
// unconditionally; the G3-only denial (the NULL "system procedure" path from a non-owner) is asserted whenever the
// trigger is installed. g3-migrations.pg.test.ts proves the G3 trigger itself in rolled-back owner transactions.
const RUNTIME_FOUNDER_ASSIGN = /rbac: protected role FOUNDER is assigned only by the reviewed system procedure/;
const RUNTIME_FOUNDER_REVOKE = /rbac: protected role FOUNDER is revoked only by the reviewed system procedure/;
const G3_OWNER_ONLY = /rbac: protected roles are assigned and revoked only through the database owner/;

async function g3Installed(): Promise<boolean> {
  const [r] = await rows<{ on: boolean }>(await open('owner'),
    `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'EmployeeRole_protected_owner_only' AND tgenabled = 'O') AS on`);
  return r.on;
}

/** A fresh employee holding FOUNDER through the owner-only system procedure (committed), revoked the same way after `fn`. */
async function withOwnerAssignedFounder(label: string, fn: (founder: Emp, assignmentId: string) => Promise<void>) {
  const owner = await open('owner');
  // RBT- prefix: the committed (then revoked) FOUNDER row stays in the append-only history, and the RBAC catalogue
  // invariant (pg-fixture-classification) treats only RBT- employees as approved fixtures. Never use H1T- here.
  const founder = await makeEmployee(owner, { prefix: 'RBT-H1-' });
  const assignmentId = randomUUID();
  assert.equal(await owner.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, r."id", NULL, $3, now() - interval '1 second' FROM public."Role" r WHERE r."code" = 'FOUNDER'`,
    assignmentId, founder.id, `${label} Founder (system procedure, owner)`), 1, 'the owner assigns FOUNDER (G3 owner-only path)');
  try {
    await fn(founder, assignmentId);
  } finally {
    await owner.$executeRawUnsafe(
      `UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = NULL, "revokeReason" = $2
       WHERE "id" = $1::uuid AND "revokedAt" IS NULL`, assignmentId, `${label} Founder revoked (system procedure, owner)`);
  }
}

/** As the runtime (inside `tx`): FOUNDER can be neither assigned nor revoked. */
async function assertRuntimeCannotTouchFounder(tx: Sql, founder: Emp, founderAssignment: string, assignee: Emp, roles: Record<string, string>) {
  // Baseline rules (always): with a named actor, the runtime is refused for both directions.
  await refusedInTx(tx, '23514', RUNTIME_FOUNDER_ASSIGN,
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason")
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'runtime founder assignment')`, randomUUID(), assignee.id, roles.FOUNDER, founder.id);
  await refusedInTx(tx, '23514', RUNTIME_FOUNDER_REVOKE,
    `UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = $2::uuid, "revokeReason" = 'runtime founder revocation'
     WHERE "id" = $1::uuid`, founderAssignment, founder.id);
  // G3: the NULL "system procedure" path is owner-only, so the runtime is refused there too.
  if (await g3Installed()) {
    await refusedInTx(tx, '23514', G3_OWNER_ONLY,
      `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason")
       VALUES ($1::uuid, $2::uuid, $3::uuid, NULL, 'runtime system-path founder assignment')`, randomUUID(), assignee.id, roles.FOUNDER);
    await refusedInTx(tx, '23514', G3_OWNER_ONLY,
      `UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = NULL, "revokeReason" = 'runtime system-path founder revocation'
       WHERE "id" = $1::uuid`, founderAssignment);
  }
  // Whatever was attempted, the Founder still holds exactly the owner-assigned role and the assignee holds none.
  const [state] = await rows<{ founder: boolean; assignee: number }>(tx,
    `SELECT public.rbac_is_founder($1::uuid) AS founder,
            (SELECT count(*)::int FROM public."EmployeeRole" WHERE "employeeId" = $2::uuid AND "roleId" = $3::uuid) AS assignee`,
    founder.id, assignee.id, roles.FOUNDER);
  assert.deepEqual(state, { founder: true, assignee: 0 });
}

// =====================================================================================================
// 1-12: catalogue checks (owner session)
// =====================================================================================================

test('H1-01 ownership: awfishub_app owns nothing; the owner owns all 41 tables and 19 functions', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  assert.deepEqual(await ownedObjects(owner, [RBAC_GROUPS.app]), [], 'awfishub_app owns no object in any catalogue (default ACLs included)');
  assert.deepEqual(ownershipProblems(await ownedObjects(owner, RBAC_TEST_ROLE_NAMES)), []);
  const [t] = await rows<{ n: number }>(
    owner,
    `SELECT count(*)::int AS n FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname = ANY($1::text[])
       AND c.relowner = (SELECT oid FROM pg_roles WHERE rolname = $2)`,
    [...APP_TABLES, PRISMA_TABLE], ownerLogin(),
  );
  assert.equal(t.n, 41);
  const [f] = await rows<{ n: number; total: number }>(
    owner,
    `SELECT count(*) FILTER (WHERE p.proowner = (SELECT oid FROM pg_roles WHERE rolname = $1))::int AS n, count(*)::int AS total
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'rbac\\_%'`,
    ownerLogin(),
  );
  assert.deepEqual(f, { n: 19, total: 19 });
});

test('H1-02 role attributes: awfishub_app is a safe NOLOGIN group; awfishub_t_app inherits it without SET or ADMIN', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  assert.deepEqual(await roleTopologyProblems(owner, ownerLogin()), [], 'reviewed role layout (both test logins re-created)');
  const attrs = await rows<{ rolname: string; login: boolean; dangerous: boolean; inherit: boolean }>(
    owner,
    `SELECT rolname::text AS rolname, rolcanlogin AS login, rolinherit AS inherit,
            (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AS dangerous
     FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname COLLATE "C"`,
    [RBAC_GROUPS.app, TEST_LOGINS.app],
  );
  assert.deepEqual(attrs, [
    { rolname: RBAC_GROUPS.app, login: false, inherit: true, dangerous: false },
    { rolname: TEST_LOGINS.app, login: true, inherit: true, dangerous: false },
  ]);
  const m = await rows<{ role: string; member: string; inherit: boolean; set: boolean; admin: boolean }>(
    owner,
    `SELECT r.rolname::text AS role, m.rolname::text AS member, am.inherit_option AS inherit, am.set_option AS set,
            am.admin_option AS admin
     FROM pg_auth_members am JOIN pg_roles r ON r.oid = am.roleid JOIN pg_roles m ON m.oid = am.member
     WHERE r.rolname = $1 OR m.rolname = $1 ORDER BY r.rolname COLLATE "C", m.rolname COLLATE "C"`,
    RBAC_GROUPS.app,
  );
  assert.deepEqual(m, [{ role: RBAC_GROUPS.app, member: TEST_LOGINS.app, inherit: true, set: false, admin: false }]);
});

test('H1-03 role switching: the app login cannot SET ROLE to the owner, system or runtime group (42501)', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  for (const role of [ownerLogin(), RBAC_GROUPS.system, RBAC_GROUPS.app]) {
    await rolledBack(app, async (tx) => {
      await refusedInTx(tx, '42501', new RegExp(`permission denied to set role "?${role}"?`), `SET LOCAL ROLE ${quoteIdent(role)}`);
    });
  }
  const [s] = await rows<{ cu: string }>(app, `SELECT current_user::text AS cu`);
  assert.equal(s.cu, TEST_LOGINS.app);
});

test('H1-04 business tables: SELECT, INSERT, UPDATE, DELETE on 26 of 27 (Employee: no DELETE since H3); no column-level grants', { skip: SKIP_OWNER }, async () => {
  assert.equal(BUSINESS.length, 27);
  await assertExactPrivileges(BUSINESS);
  const owner = await open('owner');
  const [c] = await rows<{ n: number }>(
    owner,
    `SELECT count(*)::int AS n FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attacl IS NOT NULL`,
  );
  assert.equal(c.n, 0, 'no column-level privileges on any public table');
});

test('H1-05 catalogue tables: exactly SELECT on all 5', { skip: SKIP_OWNER }, async () => {
  await assertExactPrivileges(CATALOGUE);
});

test('H1-06 history tables and AccountLinkToken: exactly SELECT, INSERT, UPDATE', { skip: SKIP_OWNER }, async () => {
  assert.equal(HISTORY.length, 6);
  await assertExactPrivileges([...HISTORY, ...TOKENS]);
});

test('H1-07 AuditLog: exactly SELECT and INSERT', { skip: SKIP_OWNER }, async () => {
  await assertExactPrivileges([AUDIT]);
});

test('H1-08 _prisma_migrations: no privilege for app, PUBLIC, operator or system; RLS on, zero policies', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  const [exists] = await rows<{ ok: boolean }>(owner, `SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS ok`);
  assert.equal(exists.ok, true, 'positive control: the table exists in the deployed database');
  const roles = [RBAC_GROUPS.app, TEST_LOGINS.app, RBAC_GROUPS.operator, TEST_LOGINS.operator, RBAC_GROUPS.system];
  const map = await privilegeMap(roles, [PRISMA_TABLE]);
  for (const role of roles) assert.deepEqual(map[role][PRISMA_TABLE], [], role);
  const [s] = await rows<{ public_entries: number; rls: boolean; forced: boolean; policies: number }>(
    owner,
    `SELECT (SELECT count(*)::int FROM aclexplode(c.relacl) a WHERE a.grantee = 0) AS public_entries,
            c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
            (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
     FROM pg_class c WHERE c.oid = 'public._prisma_migrations'::regclass`,
  );
  assert.deepEqual(s, { public_entries: 0, rls: true, forced: false, policies: 0 });
});

test('H1-09 PUBLIC, anon and authenticated hold no table privileges', { skip: SKIP_OWNER }, async (t) => {
  const owner = await open('owner');
  const [p] = await rows<{ n: number }>(
    owner,
    `SELECT count(*)::int AS n FROM pg_class c, LATERAL aclexplode(c.relacl) a
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.grantee = 0`,
  );
  assert.equal(p.n, 0, 'PUBLIC has no privilege on any public table');
  for (const role of ['anon', 'authenticated']) {
    const [r] = await rows<{ exists: boolean }>(owner, `SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS exists`, role);
    if (!r.exists) {
      t.diagnostic(`NOT APPLICABLE: role ${role} does not exist on this server (local PostgreSQL); not counted as verified`);
      continue;
    }
    const map = await privilegeMap([role], [...APP_TABLES, PRISMA_TABLE]);
    for (const table of [...APP_TABLES, PRISMA_TABLE]) assert.deepEqual(map[role][table], [], `${role} on ${table}`);
  }
});

test('H1-10 policy matrix: exactly the 55 approved policies; RLS enabled and not forced on all 41 tables', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  const actual = await rows<{ p: string }>(
    owner,
    `SELECT tablename::text || '|' || policyname::text || '|' || cmd || '|' || permissive || '|' || roles::text || '|'
            || coalesce(qual, '-') || '|' || coalesce(with_check, '-') AS p
     FROM pg_policies WHERE schemaname = 'public' AND NOT (tablename::text = ANY($1::text[]))`,
    WAVE_A_TABLES,
  );
  const expected = expectedPolicies();
  assert.equal(expected.length, 55);
  assert.deepEqual(actual.map((r) => r.p).sort(), expected);
  const rls = await rows<{ relname: string; rls: boolean; forced: boolean }>(
    owner,
    `SELECT relname::text AS relname, relrowsecurity AS rls, relforcerowsecurity AS forced
     FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT (relname::text = ANY($1::text[]))`,
    WAVE_A_TABLES,
  );
  assert.deepEqual(rls.map((r) => r.relname).sort(), [...APP_TABLES, PRISMA_TABLE].sort());
  for (const r of rls) assert.deepEqual([r.relname, r.rls, r.forced], [r.relname, true, false]);
});

test('H1-11 functions: owner, SECURITY INVOKER, pinned search_path and exact EXECUTE for all 19', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  const fns = await rows<{
    name: string; owner: string; definer: boolean; config: string | null; default_acl: boolean; public_exec: boolean;
    app_exec: boolean; login_exec: boolean; operator_exec: boolean; system_exec: boolean;
  }>(
    owner,
    `SELECT p.proname::text AS name, pg_get_userbyid(p.proowner)::text AS owner, p.prosecdef AS definer,
            array_to_string(p.proconfig, ';') AS config, p.proacl IS NULL AS default_acl,
            EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0) AS public_exec,
            has_function_privilege($1, p.oid, 'EXECUTE') AS app_exec,
            has_function_privilege($2, p.oid, 'EXECUTE') AS login_exec,
            has_function_privilege($3, p.oid, 'EXECUTE') AS operator_exec,
            has_function_privilege($4, p.oid, 'EXECUTE') AS system_exec
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'rbac\\_%'`,
    RBAC_GROUPS.app, TEST_LOGINS.app, RBAC_GROUPS.operator, RBAC_GROUPS.system,
  );
  assert.deepEqual(fns.map((f) => f.name).sort(), [...HELPER_FUNCTIONS, ...TRIGGER_FUNCTIONS].sort());
  for (const f of fns) {
    const helper = HELPER_FUNCTIONS.includes(f.name);
    assert.deepEqual(
      { owner: f.owner, definer: f.definer, config: f.config, default_acl: f.default_acl, public_exec: f.public_exec,
        app_exec: f.app_exec, login_exec: f.login_exec, operator_exec: f.operator_exec, system_exec: f.system_exec },
      { owner: ownerLogin(), definer: false, config: PINNED_SEARCH_PATH, default_acl: false, public_exec: false,
        app_exec: helper, login_exec: helper, operator_exec: false, system_exec: false },
      f.name,
    );
  }
});

test('H1-12 default and database privileges; no awfishub_* dependency row outside the test database', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  const [s] = await rows<Record<string, boolean>>(
    owner,
    `WITH o AS (SELECT oid FROM pg_roles WHERE rolname = $1),
          g AS (SELECT oid FROM pg_roles WHERE rolname ~ '^awfishub_' AND rolname <> $1),
          db AS (SELECT d.* FROM pg_database d WHERE d.datname = current_database())
     SELECT
       EXISTS (SELECT 1 FROM pg_default_acl d, o WHERE d.defaclrole = o.oid AND d.defaclnamespace = 0 AND d.defaclobjtype = 'f'
               AND NOT EXISTS (SELECT 1 FROM aclexplode(d.defaclacl) a WHERE a.grantee = 0)) AS owner_default_revokes_public_execute,
       NOT EXISTS (SELECT 1 FROM pg_default_acl d, o, LATERAL aclexplode(d.defaclacl) a
                   WHERE d.defaclrole = o.oid AND (a.grantee = 0 OR a.grantee IN (SELECT oid FROM g))) AS no_default_grants,
       (SELECT datacl IS NOT NULL FROM db)
         AND NOT EXISTS (SELECT 1 FROM db, LATERAL aclexplode(db.datacl) a WHERE a.grantee = 0 AND a.privilege_type = 'TEMPORARY') AS public_no_temp,
       EXISTS (SELECT 1 FROM db, LATERAL aclexplode(coalesce(db.datacl, acldefault('d', db.datdba))) a
               WHERE a.grantee = 0 AND a.privilege_type = 'CONNECT') AS public_connect_unchanged,
       NOT EXISTS (SELECT 1 FROM db, LATERAL aclexplode(db.datacl) a WHERE a.grantee IN (SELECT oid FROM g)) AS no_awfishub_db_grants,
       NOT EXISTS (SELECT 1 FROM pg_namespace n, LATERAL aclexplode(n.nspacl) a
                   WHERE n.nspname = 'public' AND a.grantee = 0 AND a.privilege_type = 'CREATE') AS public_no_create_on_public,
       has_schema_privilege($2, 'public', 'USAGE') AS app_usage_on_public,
       NOT has_schema_privilege($2, 'public', 'CREATE') AS app_no_create_on_public,
       NOT has_database_privilege($2, current_database(), 'TEMPORARY') AS app_no_temp,
       NOT has_database_privilege($2, current_database(), 'CREATE') AS app_no_create_schema,
       has_database_privilege($1, current_database(), 'TEMPORARY') AS owner_keeps_temp`,
    ownerLogin(), RBAC_GROUPS.app,
  );
  for (const [k, v] of Object.entries(s)) assert.equal(v, true, k);
  const deps = await sharedDependencies(owner, RBAC_TEST_ROLE_NAMES);
  assert.deepEqual(sharedDependencyProblems(deps), []);
  assert.deepEqual(deps.filter((d) => d.database === '(shared)'), [], 'no cluster-wide (database-level) entry');
  assert.ok(deps.some((d) => d.role === RBAC_GROUPS.app && d.in_current_db), 'positive control: the H1 grants are recorded in the test database');
});

// =====================================================================================================
// 13-15: runtime behaviour (awfishub_t_app)
// =====================================================================================================

test('H1-13 business and account-linking path runs as the app login (RETURNING, FOR UPDATE, Serializable)', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  const owner = await open('owner');
  const f = await fixtures();
  try {
    // 8.0: account-link administration requires an RBAC Founder (accounts.link.manage). The issuer receives the protected
    // FOUNDER role through the system procedure (assignedById NULL); the finally block revokes it the same way.
    await owner.$executeRawUnsafe(
      `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
       VALUES ($1::uuid, $2::uuid, $3::uuid, NULL, 'H1-13 issuer Founder (system procedure)', now() - interval '1 second')`,
      randomUUID(), f.issuer.id, f.roles.FOUNDER,
    );
    // Notification: INSERT / SELECT / UPDATE / DELETE, each with RETURNING (needs the SELECT policy too).
    const nid = randomUUID();
    const ins = await rows<{ id: string }>(app,
      `INSERT INTO public."Notification" ("id", "recipientId", "title", "message") VALUES ($1::uuid, $2::uuid, 'H1', 'h1 test')
       RETURNING "id"::text AS id`, nid, f.target.id);
    assert.deepEqual(ins, [{ id: nid }]);
    assert.equal((await rows(app, `SELECT 1 FROM public."Notification" WHERE "id" = $1::uuid`, nid)).length, 1);
    assert.deepEqual(await rows(app, `UPDATE public."Notification" SET "isRead" = true WHERE "id" = $1::uuid RETURNING "isRead"`, nid), [{ isRead: true }]);
    assert.deepEqual(await rows(app, `DELETE FROM public."Notification" WHERE "id" = $1::uuid RETURNING "id"::text AS id`, nid), [{ id: nid }]);

    // Employee row lock under Serializable (as account-linking does).
    await rolledBack(app, async (tx) => {
      const locked = await rows<{ id: string }>(tx, `SELECT "id"::text AS id FROM public."Employee" WHERE "id" = $1::uuid FOR UPDATE`, f.target.id);
      assert.deepEqual(locked, [{ id: f.target.id }]);
    }, 'Serializable');

    // The real account-linking functions with the app login: token insert/update, Employee update,
    // AuditLog insert, Serializable + FOR UPDATE in unlink.
    const issued = await issueLinkToken(app, { purpose: 'INVITE', employeeId: f.target.id, issuedById: f.issuer.id, ipAddress: null });
    assert.equal(issued.ok, true, JSON.stringify(issued));
    if (!issued.ok) return;
    const authUserId = randomUUID();
    const redeemed = await redeemLinkToken(app, {
      token: issued.token, ipAddress: null,
      authUser: { id: authUserId, email: f.target.email, emailConfirmedAt: '2026-12-06T00:00:00Z' },
    });
    assert.deepEqual(redeemed, { ok: true, employeeId: f.target.id });
    const unlinked = await unlinkEmployee(app, { employeeId: f.target.id, actorId: f.issuer.id, reason: 'H1 runtime privilege test', ipAddress: null });
    assert.deepEqual(unlinked, { ok: true });

    const [state] = await rows<{ used: boolean; linked: boolean }>(owner,
      `SELECT (SELECT "usedAt" IS NOT NULL FROM public."AccountLinkToken" WHERE "id" = $1::uuid) AS used,
              (SELECT "authUserId" IS NOT NULL FROM public."Employee" WHERE "id" = $2::uuid) AS linked`,
      issued.tokenId, f.target.id);
    assert.deepEqual(state, { used: true, linked: false });
    const audit = await rows<{ action: string }>(owner,
      `SELECT "action" FROM public."AuditLog" WHERE "entityId" = $1 ORDER BY "createdAt", "action"`, f.target.id);
    assert.deepEqual(audit.map((a) => a.action).sort(), ['ACCOUNT_LINK', 'ACCOUNT_UNLINK', 'LINK_TOKEN_ISSUE']);
  } finally {
    // The issuer must not stay an RBAC Founder or an ACTIVE linked employee: revoke through the system procedure
    // (revokedById NULL; history is kept), then deactivate and unlink.
    await owner.$executeRawUnsafe(
      `UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = NULL, "revokeReason" = 'H1-13 cleanup (system procedure)'
       WHERE "employeeId" = $1::uuid AND "revokedAt" IS NULL`, f.issuer.id);
    await owner.$executeRawUnsafe(`UPDATE public."Employee" SET "status" = 'INACTIVE', "authUserId" = NULL WHERE "id" = $1::uuid`, f.issuer.id);
  }
});

test('H1-14 RBAC positive path as the app login: catalogue read, assignment and revocation; FOUNDER stays owner-only (rolled back)', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  const f = await fixtures();
  const [counts] = await rows<Record<string, number>>(app,
    `SELECT (SELECT count(*)::int FROM public."Role") AS roles, (SELECT count(*)::int FROM public."Permission") AS permissions,
            (SELECT count(*)::int FROM public."RolePermission") AS role_permissions,
            (SELECT count(*)::int FROM public."PermissionBundle") AS bundles,
            (SELECT count(*)::int FROM public."BundlePermission") AS bundle_permissions,
            (SELECT count(*)::int FROM public."RolePermission" rp JOIN public."Role" r ON r."id" = rp."roleId" JOIN public."Permission" p ON p."id" = rp."permissionId"
              WHERE r."code" = 'MANAGER' AND p."code" = 'tasks.manage') AS manager_tasks_manage`);
  // 8.1j: +hierarchy.manage (FOUNDER, ADMIN; ELEVATED_DIRECTOR) = 206. Phase 9.1 follow-up migration 20261211130000 adds
  // MANAGER tasks.manage (DIRECT_REPORTS) = 207 where it is applied (not on the original 11-migration test database).
  // Wave A (20261212140000_wave_a_catalog) adds 6 permissions, the MEDIA role and 17 role permissions where applied.
  const waveA = counts.roles === 11;
  const rp = (counts.manager_tasks_manage === 1 ? 207 : 206) + (waveA ? 17 : 0);
  assert.deepEqual(counts, { roles: waveA ? 11 : 10, permissions: waveA ? 54 : 48, role_permissions: rp, bundles: 1, bundle_permissions: 48,
    manager_tasks_manage: waveA ? 1 : rp - 206 },
    'the SELECT policies expose the whole catalogue to the runtime');
  // G3: the Founder is assigned by the owner (system procedure), never by the runtime.
  await withOwnerAssignedFounder('H1-14', async (founder, founderAssignment) => {
    await rolledBack(app, async (tx) => {
      // Triggers fire for the app login (no EXECUTE on trigger functions needed) and call the helpers.
      const [h] = await rows<{ h: boolean }>(tx, `SELECT public.rbac_holds_code($1::uuid, 'rbac.roles.assign') AS h`, founder.id);
      assert.equal(h.h, true, 'helper EXECUTE granted to awfishub_app; the owner-assigned Founder is visible to the runtime');
      const id = randomUUID();
      assert.equal(await assign(tx, f.person.id, f.roles.EMPLOYEE, founder.id, id), 1);
      assert.equal(await revokeAssignment(tx, id, founder.id), 1);
      const [row] = await rows<{ active: boolean | null; revoked: boolean }>(tx,
        `SELECT "activeSlot" AS active, "revokedAt" IS NOT NULL AS revoked FROM public."EmployeeRole" WHERE "id" = $1::uuid`, id);
      assert.deepEqual(row, { active: null, revoked: true });
      const audit = await rows<{ id: string }>(tx,
        `INSERT INTO public."AuditLog" ("id", "action", "entity", "entityId") VALUES ($1::uuid, 'H1_TEST', 'EmployeeRole', $2)
         RETURNING "id"::text AS id`, randomUUID(), id);
      assert.equal(audit.length, 1);
      // The runtime can neither assign nor revoke FOUNDER.
      await assertRuntimeCannotTouchFounder(tx, founder, founderAssignment, f.staff, f.roles);
    });
  });
});

test('H1-15 RBAC rules still apply to the app login (23514 with rbac: prefix or the CHECK name)', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  const f = await fixtures();
  await withOwnerAssignedFounder('H1-15', async (founder, founderAssignment) => {
    await rolledBack(app, async (tx) => {
      // self-assignment: enforced by a CHECK constraint (its error carries the constraint name, not "rbac:")
      await refusedInTx(tx, '23514', /EmployeeRole_no_self_check/,
        `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason")
         VALUES ($1::uuid, $2::uuid, $3::uuid, $2::uuid, 'self')`, randomUUID(), founder.id, f.roles.EMPLOYEE);
      // an assigner without rbac.roles.assign: trigger rule
      await refusedInTx(tx, '23514', /rbac: assigner lacks rbac\.roles\.assign/,
        `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason")
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'no right')`, randomUUID(), f.person.id, f.roles.EMPLOYEE, f.staff.id);
      // a non-revocation update: trigger rule
      const id = randomUUID();
      assert.equal(await assign(tx, f.person.id, f.roles.EMPLOYEE, founder.id, id), 1);
      await refusedInTx(tx, '23514', /rbac: only revocation is allowed/,
        `UPDATE public."EmployeeRole" SET "reason" = 'edited' WHERE "id" = $1::uuid`, id);
      // protected role: the runtime can neither assign nor revoke FOUNDER
      await assertRuntimeCannotTouchFounder(tx, founder, founderAssignment, f.staff, f.roles);
    });
  });
});

// =====================================================================================================
// 16-23: refusals for the app login (each probe inside a rolled-back transaction)
// =====================================================================================================

test('H1-16 AuditLog: UPDATE, DELETE and TRUNCATE refused (42501); row count unchanged', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  const owner = await open('owner');
  const count = async () => (await rows<{ n: number }>(owner, `SELECT count(*)::int AS n FROM public."AuditLog"`))[0].n;
  const before = await count();
  await rolledBack(app, async (tx) => {
    await refusedInTx(tx, '42501', denied(AUDIT), `UPDATE public."AuditLog" SET "details" = 'tampered'`);
    await refusedInTx(tx, '42501', denied(AUDIT), `DELETE FROM public."AuditLog"`);
    await refusedInTx(tx, '42501', denied(AUDIT), `TRUNCATE public."AuditLog"`);
  });
  assert.equal(await count(), before);
});

test('H1-17 history tables: DELETE and TRUNCATE refused on all 6 (42501)', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  await rolledBack(app, async (tx) => {
    for (const t of HISTORY) {
      await refusedInTx(tx, '42501', denied(t), `DELETE FROM ${tbl(t)} WHERE "id" = $1::uuid`, randomUUID());
      await refusedInTx(tx, '42501', denied(t), `TRUNCATE ${tbl(t)}`);
    }
  });
});

test('H1-18 catalogue tables: INSERT, UPDATE, DELETE and TRUNCATE refused on all 5 (42501)', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  // A real column per table for the no-op UPDATE (the link tables have no "id"; an unknown column would
  // fail with 42703 before the privilege check).
  const noOpColumn: Record<string, string> = {
    Role: 'code', Permission: 'code', PermissionBundle: 'code', RolePermission: 'scope', BundlePermission: 'scope',
  };
  await rolledBack(app, async (tx) => {
    for (const t of CATALOGUE) {
      const col = noOpColumn[t];
      assert.ok(col, `no-op UPDATE column defined for ${t}`);
      await refusedInTx(tx, '42501', denied(t), `INSERT INTO ${tbl(t)} DEFAULT VALUES`);
      await refusedInTx(tx, '42501', denied(t), `UPDATE ${tbl(t)} SET "${col}" = "${col}"`);
      await refusedInTx(tx, '42501', denied(t), `DELETE FROM ${tbl(t)}`);
      await refusedInTx(tx, '42501', denied(t), `TRUNCATE ${tbl(t)}`);
    }
  });
});

test('H1-19 _prisma_migrations: SELECT, INSERT, UPDATE and DELETE refused (42501)', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  await rolledBack(app, async (tx) => {
    await refusedInTx(tx, '42501', denied(PRISMA_TABLE), `SELECT count(*) FROM public."_prisma_migrations"`);
    await refusedInTx(tx, '42501', denied(PRISMA_TABLE), `INSERT INTO public."_prisma_migrations" DEFAULT VALUES`);
    await refusedInTx(tx, '42501', denied(PRISMA_TABLE), `UPDATE public."_prisma_migrations" SET "migration_name" = "migration_name"`);
    await refusedInTx(tx, '42501', denied(PRISMA_TABLE), `DELETE FROM public."_prisma_migrations"`);
  });
});

test('H1-20 DDL: CREATE TABLE and CREATE FUNCTION in public, and CREATE SCHEMA, refused (42501)', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  await rolledBack(app, async (tx) => {
    await refusedInTx(tx, '42501', /permission denied for schema "?public"?/, `CREATE TABLE public.h1_probe (x integer)`);
    await refusedInTx(tx, '42501', /permission denied for schema "?public"?/,
      `CREATE FUNCTION public.h1_probe() RETURNS integer LANGUAGE sql AS 'SELECT 1'`);
    await refusedInTx(tx, '42501', new RegExp(`permission denied for database "?${PG_TEST_DATABASE}"?`), `CREATE SCHEMA h1_probe`);
  });
});

test('H1-21 TEMP: the app login cannot create a temporary table (42501); the owner can (positive control)', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  const owner = await open('owner');
  await rolledBack(app, async (tx) => {
    await refusedInTx(tx, '42501', new RegExp(`permission denied to create temporary tables in database "?${PG_TEST_DATABASE}"?`),
      `CREATE TEMP TABLE h1_probe (x integer)`);
  });
  await rolledBack(owner, async (tx) => {
    assert.equal(await tx.$executeRawUnsafe(`CREATE TEMP TABLE h1_probe (x integer) ON COMMIT DROP`), 0);
  });
});

test('H1-22 owner-only operations refused: disable triggers or RLS, drop a policy, grant privileges', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  const owner = await open('owner');
  await rolledBack(app, async (tx) => {
    await refusedInTx(tx, '42501', notOwner('EmployeeRole'), `ALTER TABLE public."EmployeeRole" DISABLE TRIGGER ALL`);
    await refusedInTx(tx, '42501', notOwner(AUDIT), `ALTER TABLE public."AuditLog" DISABLE ROW LEVEL SECURITY`);
    await refusedInTx(tx, '42501', notOwner(AUDIT), `DROP POLICY awfishub_app_select ON public."AuditLog"`);
    await refusedInTx(tx, '42501', denied(PRISMA_TABLE), `GRANT SELECT ON public."_prisma_migrations" TO ${quoteIdent(TEST_LOGINS.app)}`);
    // Without grant options PostgreSQL only warns ("no privileges were granted"): prove nothing was granted.
    await tx.$executeRawUnsafe(`GRANT SELECT ON public."AuditLog" TO PUBLIC`);
    const [g] = await rows<{ n: number }>(tx,
      `SELECT count(*)::int AS n FROM aclexplode((SELECT relacl FROM pg_class WHERE oid = 'public."AuditLog"'::regclass)) a
       WHERE a.grantee = 0`);
    assert.equal(g.n, 0, 'GRANT by the app login granted nothing');
  });
  const [disabled] = await rows<{ n: number }>(owner,
    `SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid = 'public."EmployeeRole"'::regclass AND NOT tgisinternal AND tgenabled = 'D'`);
  assert.equal(disabled.n, 0, 'no EmployeeRole trigger is disabled');
});

test('H1-23 a spoofed awfishub.rbac_catalog_change setting gives the app login no catalogue write (42501)', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  await rolledBack(app, async (tx) => {
    await rows(tx, `SELECT set_config('awfishub.rbac_catalog_change', 'on', true)`);
    const [s] = await rows<{ v: string }>(tx, `SELECT current_setting('awfishub.rbac_catalog_change') AS v`);
    assert.equal(s.v, 'on', 'positive control: the setting is on in this transaction');
    await refusedInTx(tx, '42501', denied('Role'), `UPDATE public."Role" SET "name" = "name"`);
    await refusedInTx(tx, '42501', denied('Permission'),
      `INSERT INTO public."Permission" ("id", "code", "module", "action") VALUES ($1::uuid, 'hprobe.write', 'hprobe', 'write')`, randomUUID());
  });
});

// =====================================================================================================
// 24-26: catalogue guard and search_path (owner and app, rolled back)
// =====================================================================================================

test('H1-24 catalogue guard: the setting alone is not enough; ownership is also required (rolled back)', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  // Valid probe data (Permission_code_check: lower-case letters and "_" only, code = module || '.' || action),
  // so the owner positive control can succeed and the non-owner refusal can only come from the guard.
  const insert = `INSERT INTO public."Permission" ("id", "code", "module", "action") VALUES ($1::uuid, 'hprobe.write', 'hprobe', 'write')`;
  const guard = /rbac: Permission is changed only by reviewed migrations/;
  await rolledBack(owner, async (tx) => {
    // owner without the setting: refused (unchanged 7B behaviour)
    await refusedInTx(tx, '23514', guard, insert, randomUUID());
    // positive control: owner with the setting is allowed (undone by the savepoint)
    await tx.$executeRawUnsafe(`SAVEPOINT h1_owner_with_setting`);
    await rows(tx, `SELECT set_config('awfishub.rbac_catalog_change', 'on', true)`);
    assert.equal(await tx.$executeRawUnsafe(insert, randomUUID()), 1);
    await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT h1_owner_with_setting`);
    // a non-owner holding INSERT (granted only inside this transaction) with the setting on: refused by the guard
    await tx.$executeRawUnsafe(`GRANT INSERT ON public."Permission" TO ${quoteIdent(RBAC_GROUPS.system)}`);
    await tx.$executeRawUnsafe(`GRANT EXECUTE ON FUNCTION public.rbac_fail(text) TO ${quoteIdent(RBAC_GROUPS.system)}`);
    await tx.$executeRawUnsafe(`SET LOCAL ROLE ${quoteIdent(RBAC_GROUPS.system)}`);
    await rows(tx, `SELECT set_config('awfishub.rbac_catalog_change', 'on', true)`);
    const [who] = await rows<{ cu: string; v: string }>(tx, `SELECT current_user::text AS cu, current_setting('awfishub.rbac_catalog_change') AS v`);
    assert.deepEqual(who, { cu: RBAC_GROUPS.system, v: 'on' });
    await refusedInTx(tx, '23514', guard, insert, randomUUID());
  });
});

test('H1-25 empty search_path: RBAC triggers still resolve the real tables (23514 with rbac:)', { skip: SKIP_APP }, async () => {
  const app = await open('app');
  const f = await fixtures();
  // G3: the legitimate Founder assignment is the owner's system procedure; the runtime only delegates.
  await withOwnerAssignedFounder('H1-25', async (founder, founderAssignment) => {
    await rolledBack(app, async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL search_path TO ''`);
      // positive control under the empty path: the owner-assigned Founder is resolved and a delegated assignment succeeds
      const [h] = await rows<{ f: boolean }>(tx, `SELECT public.rbac_is_founder($1::uuid) AS f`, founder.id);
      assert.equal(h.f, true);
      assert.equal(await assign(tx, f.person.id, f.roles.EMPLOYEE, founder.id), 1);
      await refusedInTx(tx, '23514', /rbac: assigner lacks rbac\.roles\.assign/,
        `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason")
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'no right')`, randomUUID(), f.staff.id, f.roles.EMPLOYEE, f.person.id);
      // the protected-role rules (baseline and G3) also resolve the real tables under the empty path
      await assertRuntimeCannotTouchFounder(tx, founder, founderAssignment, f.staff, f.roles);
    });
  });
});

test('H1-26 shadowing: fake Role and Employee tables (schema and temporary) do not change RBAC decisions', { skip: SKIP_OWNER }, async () => {
  const owner = await open('owner');
  const f = await fixtures();
  const forbidden = /rbac: protected role FOUNDER is assigned only by the reviewed system procedure/;
  await rolledBack(owner, async (tx) => {
    assert.equal(await assign(tx, f.founder.id, f.roles.FOUNDER, null), 1);
    // Shadow copies: FOUNDER unprotected, EMPLOYEE inactive, no employees at all. If a trigger used
    // them, the forbidden assignment would pass and the legitimate one would fail.
    const shadow = async (role: string, employee: string, createRole: string, createEmployee: string) => {
      await tx.$executeRawUnsafe(createRole);
      await tx.$executeRawUnsafe(`INSERT INTO ${role} SELECT * FROM public."Role" WHERE "code" IN ('FOUNDER', 'EMPLOYEE')`);
      await tx.$executeRawUnsafe(`UPDATE ${role} SET "isProtected" = false WHERE "code" = 'FOUNDER'`);
      await tx.$executeRawUnsafe(`UPDATE ${role} SET "isActive" = false WHERE "code" = 'EMPLOYEE'`);
      await tx.$executeRawUnsafe(createEmployee);
      const [n] = await rows<{ n: number }>(tx, `SELECT count(*)::int AS n FROM ${employee}`);
      assert.equal(n.n, 0, 'the shadow Employee table is empty');
    };
    const attempt = async (path: string, assignee: string) => {
      await tx.$executeRawUnsafe(`SET LOCAL search_path TO ${path}`);
      await refusedInTx(tx, '23514', forbidden,
        `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason")
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'shadow attempt')`, randomUUID(), assignee, f.roles.FOUNDER, f.founder.id);
      assert.equal(await assign(tx, assignee, f.roles.EMPLOYEE, f.founder.id), 1, `legitimate assignment uses the real catalogue (${path})`);
    };
    // (a) a schema placed before public (no temporary tables exist yet)
    await tx.$executeRawUnsafe(`CREATE SCHEMA h1_shadow`);
    await shadow('h1_shadow."Role"', 'h1_shadow."Employee"',
      `CREATE TABLE h1_shadow."Role" (LIKE public."Role")`, `CREATE TABLE h1_shadow."Employee" (LIKE public."Employee")`);
    await attempt('h1_shadow, public', f.person.id);
    // (b) temporary tables: pg_temp is searched first for relations unless it is listed explicitly
    await tx.$executeRawUnsafe(`SET LOCAL search_path TO public`);
    await shadow('pg_temp."Role"', 'pg_temp."Employee"',
      `CREATE TEMP TABLE "Role" (LIKE public."Role") ON COMMIT DROP`, `CREATE TEMP TABLE "Employee" (LIKE public."Employee") ON COMMIT DROP`);
    const [resolved] = await rows<{ r: boolean }>(tx,
      `SELECT to_regclass('"Role"') IS NOT NULL AND to_regclass('"Role"') = to_regclass('pg_temp."Role"') AS r`);
    assert.equal(resolved.r, true, 'positive control: an unqualified "Role" now resolves to the temporary table');
    await attempt('public', f.staff.id);
  });
});

// =====================================================================================================
// 27: operator
// =====================================================================================================

test('H1-27 operator login: no EXECUTE on rbac_holds and no access to application tables (42501)', { skip: SKIP_OPERATOR }, async () => {
  const op = await open('operator');
  const [s] = await rows<{ cu: string }>(op, `SELECT current_user::text AS cu`);
  assert.equal(s.cu, TEST_LOGINS.operator, 'positive control: connected as the operator login');
  await rejectsWith(op.$queryRawUnsafe(`SELECT public.rbac_holds($1::uuid, $2::uuid)`, randomUUID(), randomUUID()),
    '42501', /permission denied for function "?rbac_holds"?/);
  for (const t of ['Employee', AUDIT, 'Role', PRISMA_TABLE]) {
    await rejectsWith(op.$queryRawUnsafe(`SELECT count(*) FROM ${tbl(t)}`), '42501', denied(t));
  }
});
