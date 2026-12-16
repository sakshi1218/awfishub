// Test-only harness for real-PostgreSQL tests (Milestone 7B-H0 onwards). Not imported by
// application code.
//
// Connections (each one opt-in through its own environment variable):
//   owner     AWFISHUB_PG_TEST_URL           the migration owner login (owns the schema, runs migrations)
//   app       AWFISHUB_PG_TEST_APP_URL       login awfishub_t_app       (member of awfishub_app)
//   operator  AWFISHUB_PG_TEST_OPERATOR_URL  login awfishub_t_operator  (member of awfishub_operator)
// The system role awfishub_rbac_system never logs in; tests check it through the catalogue.
//
// Safety: every URL must point at localhost:5432 and one explicitly allowed isolated database
// (awfishub_migration_check or awfishub_trainer_batch3_validation_v2) with the expected login
// (a plain lower-case identifier), and carry no parameters other than schema=public. After
// connecting, the session itself is checked (database, session user, port, not superuser) before
// any test statement runs. Error messages name only the environment variable and the rule, never
// the URL or its credentials.
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

const DEFAULT_PG_TEST_DATABASE = 'awfishub_migration_check';
const ALLOWED_PG_TEST_DATABASES = new Set([DEFAULT_PG_TEST_DATABASE, 'awfishub_trainer_batch3_validation_v2']);
export const PG_TEST_DATABASE = process.env.AWFISHUB_PG_TEST_DATABASE ?? DEFAULT_PG_TEST_DATABASE;
if (!ALLOWED_PG_TEST_DATABASES.has(PG_TEST_DATABASE)) {
  throw new Error('refusing AWFISHUB_PG_TEST_DATABASE: use an explicitly reviewed isolated local test database');
}
export const PG_TEST_PORT = '5432';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export const RBAC_GROUPS = {
  app: 'awfishub_app',
  system: 'awfishub_rbac_system',
  operator: 'awfishub_operator',
} as const;

export const TEST_LOGINS = {
  app: 'awfishub_t_app',
  operator: 'awfishub_t_operator',
} as const;

/** Every role created by scripts/db/rbac-test-roles.sql. */
export const RBAC_TEST_ROLE_NAMES: readonly string[] = [...Object.values(RBAC_GROUPS), ...Object.values(TEST_LOGINS)];

export type PgTestConnection = 'owner' | 'app' | 'operator';

export const PG_TEST_ENV: Record<PgTestConnection, string> = {
  owner: 'AWFISHUB_PG_TEST_URL',
  app: 'AWFISHUB_PG_TEST_APP_URL',
  operator: 'AWFISHUB_PG_TEST_OPERATOR_URL',
};

const RESERVED_NAMES = new Set<string>(['postgres', ...RBAC_TEST_ROLE_NAMES]);

/** Plain, unquoted PostgreSQL identifier: lower-case letter or underscore first, at most 63 bytes. */
export const LOGIN_IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

export class PgTestTargetError extends Error {
  constructor(connection: PgTestConnection, rule: string) {
    super(`refusing ${PG_TEST_ENV[connection]}: ${rule}`);
    this.name = 'PgTestTargetError';
  }
}

/**
 * Double-quotes an identifier for SQL text. Only plain identifiers are accepted, so the result can
 * never carry quotes, separators or comments.
 */
export function quoteIdent(name: string): string {
  if (!LOGIN_IDENTIFIER.test(name)) throw new Error('refusing: not a plain PostgreSQL identifier');
  return `"${name}"`;
}

/** Login name the URL authenticates as (decoded). Never logs. */
function loginOf(url: URL): string {
  return decodeURIComponent(url.username);
}

/** The owner login from a validated owner URL (checked again, so it is always SQL-safe). */
export function ownerLoginOf(normalizedOwnerUrl: string): string {
  const login = loginOf(new URL(normalizedOwnerUrl));
  if (!LOGIN_IDENTIFIER.test(login)) throw new PgTestTargetError('owner', 'login must be a plain lower-case identifier');
  return login;
}

export type PgTestUrlOptions = { connectionLimit?: number };

/**
 * Validates one test URL and returns it normalized (schema=public, bounded pool). Throws
 * PgTestTargetError naming only the rule that failed.
 */
export function checkPgTestUrl(connection: PgTestConnection, value: string, options: PgTestUrlOptions = {}): string {
  const limit = options.connectionLimit ?? 5;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw new PgTestTargetError(connection, 'connection limit must be an integer from 1 to 20');
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PgTestTargetError(connection, 'not a valid URL');
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new PgTestTargetError(connection, 'must be a postgresql:// URL');
  }
  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new PgTestTargetError(connection, 'host must be localhost');
  }
  if ((url.port || PG_TEST_PORT) !== PG_TEST_PORT) {
    throw new PgTestTargetError(connection, `port must be ${PG_TEST_PORT}`);
  }
  if (url.pathname !== `/${PG_TEST_DATABASE}`) {
    throw new PgTestTargetError(connection, `database must be ${PG_TEST_DATABASE}`);
  }
  if (url.hash) {
    throw new PgTestTargetError(connection, 'must not contain a fragment');
  }
  for (const [key, val] of Array.from(url.searchParams.entries())) {
    if (key !== 'schema' || val !== 'public') {
      throw new PgTestTargetError(connection, 'only the parameter schema=public is allowed');
    }
  }
  let login: string;
  try {
    login = loginOf(url);
  } catch {
    throw new PgTestTargetError(connection, 'login must be a plain lower-case identifier');
  }
  if (!login) {
    throw new PgTestTargetError(connection, 'a login name is required');
  }
  if (!LOGIN_IDENTIFIER.test(login)) {
    throw new PgTestTargetError(connection, 'login must be a plain lower-case identifier');
  }
  if (connection === 'owner') {
    if (RESERVED_NAMES.has(login)) {
      throw new PgTestTargetError(connection, 'the owner login must not be postgres or an RBAC test/group role');
    }
  } else if (login !== TEST_LOGINS[connection]) {
    throw new PgTestTargetError(connection, `login must be ${TEST_LOGINS[connection]}`);
  }
  const normalized = new URL(url.href);
  normalized.search = '';
  normalized.searchParams.set('schema', 'public');
  normalized.searchParams.set('connection_limit', String(limit));
  return normalized.href;
}

export type PgTestEnv = Record<string, string | undefined>;
export type PgTestTargets = Partial<Record<PgTestConnection, string>>;

/** Validated, normalized URLs for every connection whose variable is set. */
export function pgTestTargets(env: PgTestEnv = process.env): PgTestTargets {
  const targets: PgTestTargets = {};
  for (const connection of Object.keys(PG_TEST_ENV) as PgTestConnection[]) {
    const value = env[PG_TEST_ENV[connection]];
    if (value) targets[connection] = checkPgTestUrl(connection, value);
  }
  if (targets.owner && targets.app && loginOf(new URL(targets.owner)) === loginOf(new URL(targets.app))) {
    throw new PgTestTargetError('app', 'must use a different login from the owner');
  }
  return targets;
}

/** node:test `skip` value: false when every listed connection is configured. */
export function pgTestSkip(env: PgTestEnv, needed: PgTestConnection[]): string | false {
  const missing = needed.filter((c) => !env[PG_TEST_ENV[c]]);
  return missing.length ? `${missing.map((c) => PG_TEST_ENV[c]).join(', ')} not set (opt-in real PostgreSQL tests)` : false;
}

type SessionRow = { db: string; session_user: string; current_user: string; port: number | null; superuser: string };

/**
 * Connects and proves the session is the intended one before returning the client. On any
 * mismatch the client is disconnected and PgTestTargetError is thrown. `normalizedUrl` must come
 * from checkPgTestUrl (it is re-validated here).
 */
export async function connectPgTest(connection: PgTestConnection, normalizedUrl: string): Promise<PrismaClient> {
  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    throw new PgTestTargetError(connection, 'not a valid URL');
  }
  const limit = Number(parsed.searchParams.get('connection_limit') ?? '5');
  parsed.searchParams.delete('connection_limit');
  const checked = checkPgTestUrl(connection, parsed.href, { connectionLimit: limit });
  const expectedLogin = loginOf(new URL(checked));
  const client = new PrismaClient({ datasources: { db: { url: checked } } });
  try {
    const [s] = await client.$queryRawUnsafe<SessionRow[]>(
      `SELECT current_database() AS db, session_user::text AS session_user, current_user::text AS current_user,
              inet_server_port() AS port, current_setting('is_superuser') AS superuser`,
    );
    if (s.db !== PG_TEST_DATABASE) throw new PgTestTargetError(connection, 'connected to an unexpected database');
    if (s.session_user !== expectedLogin || s.current_user !== expectedLogin) {
      throw new PgTestTargetError(connection, 'session user does not match the expected login');
    }
    if (s.port !== null && String(s.port) !== PG_TEST_PORT) throw new PgTestTargetError(connection, 'unexpected server port');
    if (s.superuser !== 'off') throw new PgTestTargetError(connection, 'tests must not run as a superuser');
    return client;
  } catch (err) {
    await client.$disconnect();
    if (err instanceof PgTestTargetError) throw err;
    // Driver errors can echo connection details; replace them with a fixed message.
    throw new PgTestTargetError(connection, 'could not connect or verify the session');
  }
}

/**
 * Checks the role layout created by scripts/db/rbac-test-roles.sql, as seen from any session.
 * Returns human-readable problems (empty when the layout is exactly as reviewed).
 */
export async function roleTopologyProblems(client: PrismaClient, ownerLogin: string): Promise<string[]> {
  quoteIdent(ownerLogin);
  const problems: string[] = [];
  const names = [...RBAC_TEST_ROLE_NAMES];
  const roles = await client.$queryRawUnsafe<
    { rolname: string; login: boolean; dangerous: boolean; expires: boolean }[]
  >(
    `SELECT rolname, rolcanlogin AS login,
            (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AS dangerous,
            (rolvaliduntil IS NOT NULL AND rolvaliduntil > now() AND rolvaliduntil <> 'infinity') AS expires
     FROM pg_roles WHERE rolname = ANY($1::text[])`,
    names,
  );
  const byName = new Map(roles.map((r) => [r.rolname, r]));
  for (const name of names) {
    const r = byName.get(name);
    if (!r) {
      problems.push(`role ${name} does not exist`);
      continue;
    }
    if (r.dangerous) problems.push(`role ${name} has superuser/createdb/createrole/replication/bypassrls`);
    const isTestLogin = (Object.values(TEST_LOGINS) as string[]).includes(name);
    if (r.login !== isTestLogin) problems.push(`role ${name} must be ${isTestLogin ? 'LOGIN' : 'NOLOGIN'}`);
    if (isTestLogin && !r.expires) problems.push(`test login ${name} must have a future expiry (VALID UNTIL)`);
  }
  if (problems.length) return problems;

  const members = await client.$queryRawUnsafe<
    { role: string; member: string; inherit: boolean; set: boolean; admin: boolean }[]
  >(
    `SELECT r.rolname AS role, m.rolname AS member, am.inherit_option AS inherit, am.set_option AS set,
            am.admin_option AS admin
     FROM pg_auth_members am
     JOIN pg_roles r ON r.oid = am.roleid
     JOIN pg_roles m ON m.oid = am.member
     WHERE r.rolname = ANY($1::text[]) OR m.rolname = ANY($1::text[])`,
    names,
  );
  const expected = [
    { role: RBAC_GROUPS.app, member: TEST_LOGINS.app, inherit: true, set: false, admin: false },
    { role: RBAC_GROUPS.operator, member: TEST_LOGINS.operator, inherit: true, set: false, admin: false },
    { role: RBAC_GROUPS.system, member: ownerLogin, inherit: false, set: true, admin: false },
  ];
  for (const e of expected) {
    const found = members.find((m) => m.role === e.role && m.member === e.member);
    if (!found) problems.push(`${e.member} must be a member of ${e.role}`);
    else if (found.inherit !== e.inherit || found.set !== e.set || found.admin !== e.admin) {
      problems.push(`${e.member} in ${e.role} must have INHERIT ${e.inherit}, SET ${e.set}, ADMIN ${e.admin}`);
    }
  }
  for (const m of members) {
    if (!expected.some((e) => e.role === m.role && e.member === m.member)) {
      problems.push(`unexpected membership: ${m.member} in ${m.role}`);
    }
  }

  const [reach] = await client.$queryRawUnsafe<Record<string, boolean>[]>(
    `SELECT pg_has_role($1, $2, 'MEMBER') AS app_reaches_system,
            pg_has_role($1, $3, 'MEMBER') AS app_reaches_operator,
            pg_has_role($1, $4, 'MEMBER') AS app_reaches_owner,
            pg_has_role($5, $2, 'MEMBER') AS operator_reaches_system,
            pg_has_role($5, $6, 'MEMBER') AS operator_reaches_app,
            pg_has_role($5, $4, 'MEMBER') AS operator_reaches_owner,
            pg_has_role($4, $6, 'MEMBER') AS owner_reaches_app,
            pg_has_role($4, $3, 'MEMBER') AS owner_reaches_operator`,
    TEST_LOGINS.app, RBAC_GROUPS.system, RBAC_GROUPS.operator, ownerLogin, TEST_LOGINS.operator, RBAC_GROUPS.app,
  );
  for (const [k, v] of Object.entries(reach)) if (v) problems.push(`must be false: ${k}`);

  const [own] = await client.$queryRawUnsafe<{ owner: string; super: boolean }[]>(
    `SELECT pg_get_userbyid(d.datdba) AS owner, r.rolsuper AS super
     FROM pg_database d JOIN pg_roles r ON r.rolname = $1 WHERE d.datname = current_database()`,
    ownerLogin,
  );
  if (!own) problems.push('owner login does not exist');
  else {
    if (own.owner !== ownerLogin) problems.push(`${PG_TEST_DATABASE} must be owned by the owner login`);
    if (own.super) problems.push('the owner login must not be a superuser');
  }
  return problems;
}

// ---------- run-scoped fixture ownership and cleanup (Milestone 8.1l) ----------

/** Run identifier: AWFISHUB_PG_TEST_RUN_ID (plain [a-z0-9], 4-12 chars) to group suites, else one per process. */
const RUN_ID_PATTERN = /^[a-z0-9]{4,12}$/;
let processRunId: string | undefined;
export function pgTestRunId(env: PgTestEnv = process.env): string {
  const fromEnv = env.AWFISHUB_PG_TEST_RUN_ID;
  if (fromEnv !== undefined) {
    if (!RUN_ID_PATTERN.test(fromEnv)) throw new Error('refusing AWFISHUB_PG_TEST_RUN_ID: must be 4-12 lower-case letters or digits');
    return fromEnv;
  }
  processRunId ??= randomUUID().replace(/-/g, '').slice(0, 8);
  return processRunId;
}

export type FixtureCleanupFailure = { step: string; error: string };
export type FixtureCleanupReport = {
  suite: string;
  runId: string;
  employees: number;
  departmentsDeleted: number;
  /** Ledger-owned departments that finished retained and inactive: referenced, so kept (already inactive or newly deactivated). */
  departmentsRetained: number;
  /** Ledger-owned departments that were ACTIVE immediately before this cleanup and were deactivated by it. */
  departmentsNewlyDeactivated: number;
  revoked: Record<string, number>;
  tokensRevoked: number;
  remaining: { activeAssignments: number; liveTokens: number; notInactive: number; departments: number };
  failures: FixtureCleanupFailure[];
  /** Exact id of the cleanup Founder for this cleanup (null when none was needed); it is INACTIVE once cleanup succeeds. */
  cleanupFounder: string | null;
};

/** A fixed error description: SQLSTATE / Prisma code and the class name only (never data or connection details). */
function describe(err: unknown): string {
  const e = err as { code?: unknown; meta?: { code?: unknown }; name?: unknown } | null;
  const code = e?.meta?.code ?? e?.code;
  return `${typeof e?.name === 'string' ? e.name : 'Error'}${code ? ` (${String(code)})` : ''}`;
}

/** Statements usable inside a transaction (the interactive-transaction client has these, not $transaction). */
type TxSql = Pick<PrismaClient, '$executeRawUnsafe' | '$queryRawUnsafe'>;
type Sqlish = TxSql & Pick<PrismaClient, '$transaction'>;

/**
 * Crash-safety checkpoints inside the cleanup Founder's transaction (test seam). Throwing at one of them aborts the whole
 * transaction, exactly as a process death does (PostgreSQL rolls back an uncommitted transaction whose session ends).
 */
export type FounderCheckpoint = 'before-founder-created' | 'after-founder-created' | 'mid-assignment-revocation' | 'after-assignments-revoked' | 'before-founder-retired';
export type FixtureCleanupOptions = { checkpoint?: (point: FounderCheckpoint) => Promise<void> };

const CLEANUP_TX = { timeout: 60_000, maxWait: 10_000 } as const;

/**
 * Explicit, run-scoped ownership of committed fixtures. A suite records every Employee and Department it creates (exact
 * ids), registering each id BEFORE its INSERT so a lost response cannot orphan a committed row. Cleanup touches ONLY
 * recorded ids, never a prefix, never another suite or run. Employees cannot be deleted (H3) and RBAC/audit rows are
 * permanent history, so cleanup:
 *   1. creates a cleanup Founder and revokes every still-unrevoked role assignment, permission grant, bundle grant and
 *      department grant HELD BY a recorded employee, as ONE transaction with the Founder's own creation and retirement
 *      (so the Founder never persists ACTIVE: see `founderRevocations`). Protected FOUNDER roles and every other protected
 *      role go through the database's reviewed system procedure (revokedById NULL);
 *   2. revokes every live AccountLinkToken of a recorded employee (revokedAt);
 *   3. sets recorded employees INACTIVE and unlinks them (authUserId NULL);
 *   4. for each recorded department, in its own transaction: locks the row, counts every referencing row (Employee,
 *      Task, SalesTarget, DepartmentAccessGrant), deletes it only when nothing references it, otherwise deactivates it
 *      and clears its head. Referencing rows are never modified.
 * Every step is isolated: a failure is recorded (SQLSTATE / class only) and the next step still runs. `remaining` is
 * re-read from the database; a failed step always leaves a failure in the report, so the report can never be clean.
 */
export class PgFixtureLedger {
  readonly runId: string;
  private readonly employeeIds = new Set<string>();
  private readonly departmentIds = new Set<string>();

  constructor(readonly suite: string, runId: string = pgTestRunId()) {
    if (!/^[a-z0-9-]{2,32}$/.test(suite)) throw new Error('refusing: suite name must be [a-z0-9-]');
    this.runId = runId;
  }

  /** employeeId / code text traceable to the run: `${prefix}${runId}-${8 hex}` (prefix keeps the suite's convention). */
  code(prefix: string): string {
    return `${prefix}${this.runId}-${randomUUID().slice(0, 8)}`;
  }

  /** Register an exact employee id. Call BEFORE the INSERT: cleanup tolerates an id whose INSERT never succeeded. */
  trackEmployee(id: string): string {
    this.employeeIds.add(id);
    return id;
  }

  /** Register an exact department id. Call BEFORE the INSERT, for the same reason as trackEmployee. */
  trackDepartment(id: string): string {
    this.departmentIds.add(id);
    return id;
  }

  get employees(): readonly string[] {
    return Array.from(this.employeeIds);
  }

  get departments(): readonly string[] {
    return Array.from(this.departmentIds);
  }

  async cleanup(db: Sqlish, options: FixtureCleanupOptions = {}): Promise<FixtureCleanupReport> {
    const failures: FixtureCleanupFailure[] = [];
    const revoked: Record<string, number> = {};
    const reason = `pg test cleanup ${this.suite} run ${this.runId}`;
    const step = async <T>(name: string, fn: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await fn();
      } catch (err) {
        failures.push({ step: name, error: describe(err) });
        return undefined;
      }
    };
    const ids = this.employees; // fixtures only: captured before any cleanup Founder joins the ledger
    let founderId: string | null = null;
    let tokensRevoked = 0;
    let departmentsDeleted = 0;
    let departmentsRetained = 0;
    let departmentsNewlyDeactivated = 0;

    if (ids.length > 0) {
      const pending = await step('count pending assignments', async () => {
        const [r] = await db.$queryRawUnsafe<{ n: number }[]>(
          `SELECT ((SELECT count(*) FROM public."EmployeeRole" x JOIN public."Role" r ON r."id" = x."roleId" WHERE NOT r."isProtected" AND x."revokedAt" IS NULL AND x."employeeId" = ANY($1::uuid[]))
                 + (SELECT count(*) FROM public."EmployeePermissionGrant" x WHERE x."revokedAt" IS NULL AND x."employeeId" = ANY($1::uuid[]))
                 + (SELECT count(*) FROM public."EmployeeBundleGrant" x WHERE x."revokedAt" IS NULL AND x."employeeId" = ANY($1::uuid[]))
                 + (SELECT count(*) FROM public."DepartmentAccessGrant" x WHERE x."revokedAt" IS NULL AND x."employeeId" = ANY($1::uuid[])))::int AS n`,
          ids,
        );
        return r.n;
      });
      if (pending !== undefined && pending > 0) {
        // Pre-registered like every fixture id, so the verify step covers it even if its transaction rolls back.
        founderId = this.trackEmployee(randomUUID());
        const counts = await step('revoke non-protected rows through the cleanup founder', () =>
          db.$transaction((tx) => founderRevocations(tx, founderId as string, ids, reason, this.runId, options), CLEANUP_TX));
        if (counts) Object.assign(revoked, counts);
      }
      // Protected roles, including the Founder's own FOUNDER assignment, go through the system procedure (revokedById NULL).
      revoked.protectedRoles = (await step('revoke protected roles (system procedure)', () => db.$executeRawUnsafe(
        `UPDATE public."EmployeeRole" x SET "revokedAt" = now(), "revokedById" = NULL, "revokeReason" = $2
         FROM public."Role" r WHERE r."id" = x."roleId" AND r."isProtected" AND x."revokedAt" IS NULL AND x."employeeId" = ANY($1::uuid[])`,
        this.employees, `${reason} (system procedure)`))) ?? 0;
      tokensRevoked = (await step('revoke live link tokens', () => db.$executeRawUnsafe(
        `UPDATE public."AccountLinkToken" SET "revokedAt" = now()
         WHERE "usedAt" IS NULL AND "revokedAt" IS NULL AND "employeeId" = ANY($1::uuid[])`,
        this.employees))) ?? 0;
      await step('deactivate and unlink employees', () => db.$executeRawUnsafe(
        `UPDATE public."Employee" SET "status" = 'INACTIVE', "authUserId" = NULL
         WHERE "id" = ANY($1::uuid[]) AND ("status" <> 'INACTIVE' OR "authUserId" IS NOT NULL)`,
        this.employees));
    }

    for (const id of this.departments) {
      const outcome = await step('retire department', () => db.$transaction(async (tx) => {
        const locked = await tx.$queryRawUnsafe<{ id: string; isActive: boolean }[]>(
          `SELECT "id", "isActive" FROM public."Department" WHERE "id" = $1::uuid FOR UPDATE`, id);
        if (locked.length === 0) return 'absent' as const;
        // The row lock is taken first: a concurrent INSERT/UPDATE that would reference this department needs
        // FOR KEY SHARE on it (the foreign-key check), so it waits until this transaction ends. The counts below
        // therefore cannot be outdated by a reference committed between the check and the delete.
        const [refs] = await tx.$queryRawUnsafe<{ n: number }[]>(
          `SELECT ((SELECT count(*) FROM public."Employee" WHERE "departmentId" = $1::uuid)
                 + (SELECT count(*) FROM public."Task" WHERE "departmentId" = $1::uuid)
                 + (SELECT count(*) FROM public."SalesTarget" WHERE "departmentId" = $1::uuid)
                 + (SELECT count(*) FROM public."DepartmentAccessGrant" WHERE "departmentId" = $1::uuid))::int AS n`, id);
        if (refs.n === 0) {
          await tx.$executeRawUnsafe(`DELETE FROM public."Department" WHERE "id" = $1::uuid`, id);
          return 'deleted' as const;
        }
        await tx.$executeRawUnsafe(
          `UPDATE public."Department" SET "isActive" = false, "headOfDepartmentId" = NULL WHERE "id" = $1::uuid`, id);
        // isActive was read under the row lock above, so this is the exact before-state of this cleanup.
        return locked[0].isActive ? ('newly' as const) : ('already' as const);
      }, CLEANUP_TX));
      if (outcome === 'deleted') departmentsDeleted++;
      if (outcome === 'newly' || outcome === 'already') departmentsRetained++;
      if (outcome === 'newly') departmentsNewlyDeactivated++;
    }

    const remaining = { activeAssignments: 0, liveTokens: 0, notInactive: 0, departments: 0 };
    await step('verify', async () => {
      const [r] = await db.$queryRawUnsafe<{ a: number; t: number; e: number; d: number }[]>(
        `SELECT ((SELECT count(*) FROM public."EmployeeRole" WHERE "revokedAt" IS NULL AND "employeeId" = ANY($1::uuid[]))
               + (SELECT count(*) FROM public."EmployeePermissionGrant" WHERE "revokedAt" IS NULL AND "employeeId" = ANY($1::uuid[]))
               + (SELECT count(*) FROM public."EmployeeBundleGrant" WHERE "revokedAt" IS NULL AND "employeeId" = ANY($1::uuid[]))
               + (SELECT count(*) FROM public."DepartmentAccessGrant" WHERE "revokedAt" IS NULL AND "employeeId" = ANY($1::uuid[])))::int AS a,
              (SELECT count(*) FROM public."AccountLinkToken" WHERE "usedAt" IS NULL AND "revokedAt" IS NULL AND "employeeId" = ANY($1::uuid[]))::int AS t,
              (SELECT count(*) FROM public."Employee" WHERE "id" = ANY($1::uuid[]) AND ("status" <> 'INACTIVE' OR "authUserId" IS NOT NULL))::int AS e,
              (SELECT count(*) FROM public."Department" WHERE "id" = ANY($2::uuid[]) AND "isActive")::int AS d`,
        ids, this.departments,
      );
      Object.assign(remaining, { activeAssignments: r.a, liveTokens: r.t, notInactive: r.e, departments: r.d });
    });
    return {
      suite: this.suite, runId: this.runId, employees: this.employees.length, departmentsDeleted, departmentsRetained, departmentsNewlyDeactivated,
      revoked, tokensRevoked, remaining, failures, cleanupFounder: founderId,
    };
  }
}

/**
 * Crash-safe lifecycle of the cleanup Founder, as ONE transaction: create the Founder (ACTIVE, FOUNDER through the system
 * procedure), use it to revoke the fixtures' non-protected assignments and grants, revoke its own FOUNDER assignment through
 * the system procedure, and deactivate and unlink it. Either all of it commits or none of it does. A crash at any point
 * before COMMIT rolls back the Founder, its authority and the revocations together, so no crash can leave an ACTIVE
 * Founder behind. A crash after COMMIT leaves the Founder already INACTIVE with no live assignment. The Founder's id is
 * an exact, pre-registered id; no prefix is matched and no existing employee is ever adopted or granted authority.
 */
async function founderRevocations(
  tx: TxSql, founderId: string, targets: readonly string[], reason: string, runId: string, options: FixtureCleanupOptions,
): Promise<Record<string, number>> {
  await options.checkpoint?.('before-founder-created');
  const t = founderId.slice(0, 8);
  await tx.$executeRawUnsafe(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "status", "isDemo", "identityVerifiedAt", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', 'ACTIVE', false, now(), now())`,
    founderId, `RBT-CLN-${runId}-${t}`, `PG cleanup ${t}`, `rbt-cln-${runId}-${t}@example.test`,
  );
  await tx.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, r."id", NULL, $3, now() - interval '1 second' FROM public."Role" r WHERE r."code" = 'FOUNDER'`,
    randomUUID(), founderId, `${reason} (system procedure)`,
  );
  await options.checkpoint?.('after-founder-created');
  const counts: Record<string, number> = {};
  // Wave A (A0-1): system-assigned roles (ADMIN, MEDIA) are revoked only through the owner-run procedure, with the
  // cleanup Founder as the approver and a test approval reference. Absent before Wave A: then nothing is flagged.
  counts.systemRoles = await revokeSystemRoles(tx, founderId, targets, reason);
  counts.roles = await tx.$executeRawUnsafe(
    `UPDATE public."EmployeeRole" x SET "revokedAt" = now(), "revokedById" = $2::uuid, "revokeReason" = $3
     FROM public."Role" r WHERE r."id" = x."roleId" AND NOT r."isProtected"
       AND NOT coalesce((to_jsonb(r) ->> 'systemAssignOnly')::boolean, false)
       AND x."revokedAt" IS NULL AND x."employeeId" = ANY($1::uuid[])`,
    targets, founderId, reason);
  await options.checkpoint?.('mid-assignment-revocation');
  for (const table of ['EmployeePermissionGrant', 'EmployeeBundleGrant', 'DepartmentAccessGrant'] as const) {
    counts[table] = await tx.$executeRawUnsafe(
      `UPDATE public."${table}" SET "revokedAt" = now(), "revokedById" = $2::uuid, "revokeReason" = $3
       WHERE "revokedAt" IS NULL AND "employeeId" = ANY($1::uuid[])`,
      targets, founderId, reason);
  }
  await options.checkpoint?.('after-assignments-revoked');
  await options.checkpoint?.('before-founder-retired');
  await tx.$executeRawUnsafe(
    `UPDATE public."EmployeeRole" x SET "revokedAt" = now(), "revokedById" = NULL, "revokeReason" = $2
     FROM public."Role" r WHERE r."id" = x."roleId" AND r."isProtected" AND x."revokedAt" IS NULL AND x."employeeId" = $1::uuid`,
    founderId, `${reason} (system procedure: cleanup founder retired)`);
  await tx.$executeRawUnsafe(
    `UPDATE public."Employee" SET "status" = 'INACTIVE', "authUserId" = NULL WHERE "id" = $1::uuid`, founderId);
  return counts;
}

// ---------------------------------------------------------------------------------------------------
// Wave A (A0-1): system-assigned roles in fixtures
// ---------------------------------------------------------------------------------------------------

const SYSTEM_ROLE_CHANGE = 'public.awfishub_system_role_change(text,uuid,text,text,uuid,text,text)';

/** A unique, well-formed test approval reference (FA-9999-<digits>): never a real Founder approval. */
export function testApprovalRef(): string {
  const digits = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 10).toString()).join('');
  return `FA-9999-${Date.now()}${digits}`;
}

/** Is `roleCode` system-assigned on this database (Wave A applied and Role.systemAssignOnly set)? */
export async function isSystemAssignedRole(db: TxSql, roleCode: string): Promise<boolean> {
  const [r] = await db.$queryRawUnsafe<{ flagged: boolean }[]>(
    `SELECT coalesce((to_jsonb(r) ->> 'systemAssignOnly')::boolean, false)
            AND to_regprocedure($2) IS NOT NULL AS flagged
     FROM public."Role" r WHERE r."code" = $1`, roleCode, SYSTEM_ROLE_CHANGE);
  return r?.flagged === true;
}

/**
 * Fixture role assignment as the OWNER: system-assigned roles go through the owner-run procedure (Founder approver =
 * `founderId`, test approval reference); every other role is inserted directly as before (validFrom one second back).
 */
export async function ownerAssignRole(db: TxSql, employeeId: string, roleCode: string, founderId: string, reason: string): Promise<void> {
  if (await isSystemAssignedRole(db, roleCode)) {
    await db.$queryRawUnsafe(
      `SELECT public.awfishub_system_role_change('ASSIGN', $1::uuid, $2, $3, $4::uuid, 'pg test fixture (owner session)', $5)::text AS id`,
      employeeId, roleCode, testApprovalRef(), founderId, reason);
    return;
  }
  await db.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, r."id", $3::uuid, $5, now() - interval '1 second' FROM public."Role" r WHERE r."code" = $4`,
    randomUUID(), employeeId, founderId, roleCode, reason);
}

/** Revokes every active system-assigned role of `targets` through the procedure. Returns the number revoked. */
async function revokeSystemRoles(tx: TxSql, founderId: string, targets: readonly string[], reason: string): Promise<number> {
  const [p] = await tx.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT to_regprocedure($1) IS NOT NULL AS ok`, SYSTEM_ROLE_CHANGE);
  if (!p?.ok) return 0;
  const rows = await tx.$queryRawUnsafe<{ employeeId: string; code: string }[]>(
    `SELECT x."employeeId"::text AS "employeeId", r."code" AS code
     FROM public."EmployeeRole" x JOIN public."Role" r ON r."id" = x."roleId"
     WHERE coalesce((to_jsonb(r) ->> 'systemAssignOnly')::boolean, false) AND x."revokedAt" IS NULL AND x."employeeId" = ANY($1::uuid[])`,
    targets);
  for (const row of rows) {
    await tx.$queryRawUnsafe(
      `SELECT public.awfishub_system_role_change('REVOKE', $1::uuid, $2, $3, $4::uuid, 'pg test cleanup (owner session)', $5)::text AS id`,
      row.employeeId, row.code, testApprovalRef(), founderId, reason);
  }
  return rows.length;
}

/** Throws (after cleanup has run) if anything owned by the run is still active: reported separately from test failures. */
export function assertFixturesClean(report: FixtureCleanupReport): void {
  const r = report.remaining;
  if (report.failures.length || r.activeAssignments || r.liveTokens || r.notInactive || r.departments) {
    throw new Error(`fixture cleanup incomplete for ${report.suite} run ${report.runId}: ${JSON.stringify({ remaining: r, failures: report.failures })}`);
  }
}

// ---------- ownership and shared dependencies ----------

/** Catalogues with an owner column, checked in the connected database. */
export const OWNER_CATALOGS: readonly { catalog: string; owner: string }[] = [
  { catalog: 'pg_class', owner: 'relowner' }, // tables, views, sequences, indexes, materialized views
  { catalog: 'pg_proc', owner: 'proowner' }, // functions, procedures, aggregates
  { catalog: 'pg_namespace', owner: 'nspowner' }, // schemas
  { catalog: 'pg_type', owner: 'typowner' }, // types, domains
  { catalog: 'pg_collation', owner: 'collowner' },
  { catalog: 'pg_conversion', owner: 'conowner' },
  { catalog: 'pg_operator', owner: 'oprowner' },
  { catalog: 'pg_opclass', owner: 'opcowner' },
  { catalog: 'pg_opfamily', owner: 'opfowner' },
  { catalog: 'pg_ts_config', owner: 'cfgowner' },
  { catalog: 'pg_ts_dict', owner: 'dictowner' },
  { catalog: 'pg_extension', owner: 'extowner' },
  { catalog: 'pg_foreign_data_wrapper', owner: 'fdwowner' },
  { catalog: 'pg_foreign_server', owner: 'srvowner' },
  { catalog: 'pg_event_trigger', owner: 'evtowner' },
  { catalog: 'pg_publication', owner: 'pubowner' },
  { catalog: 'pg_statistic_ext', owner: 'stxowner' },
  { catalog: 'pg_largeobject_metadata', owner: 'lomowner' },
  { catalog: 'pg_default_acl', owner: 'defaclrole' }, // default privileges set by the role
  { catalog: 'pg_database', owner: 'datdba' }, // cluster-wide
  { catalog: 'pg_tablespace', owner: 'spcowner' }, // cluster-wide
];

export type OwnedObjectRow = { role: string; catalog: string; n: number };

/** Objects owned by each listed role in the connected database (plus databases and tablespaces). */
export async function ownedObjects(client: PrismaClient, roles: readonly string[]): Promise<OwnedObjectRow[]> {
  roles.forEach(quoteIdent);
  const parts = OWNER_CATALOGS.map(
    ({ catalog, owner }) =>
      `SELECT r.rolname AS role, '${catalog}' AS catalog, count(*)::int AS n
       FROM pg_catalog.${catalog} c JOIN pg_roles r ON r.oid = c.${owner}
       WHERE r.rolname = ANY($1::text[]) GROUP BY r.rolname`,
  );
  return client.$queryRawUnsafe<OwnedObjectRow[]>(parts.join('\nUNION ALL\n'), [...roles]);
}

/**
 * Ownership rules: the test logins, awfishub_app and awfishub_operator own nothing; the system
 * role may own functions only (the H2 procedure). Returns problems (empty when compliant).
 */
export function ownershipProblems(rows: readonly OwnedObjectRow[]): string[] {
  return rows
    .filter((r) => r.n > 0 && !(r.role === RBAC_GROUPS.system && r.catalog === 'pg_proc'))
    .map((r) => `${r.role} owns ${r.n} object(s) in ${r.catalog}`);
}

export type SharedDependencyRow = {
  role: string;
  deptype: string; // o = owner, a = ACL entry, r = policy, i = initial privileges
  database: string; // '(shared)' for cluster-wide objects
  in_current_db: boolean;
  catalog: string;
  n: number;
};

/** pg_shdepend entries (cluster-wide, every database) that reference the listed roles. */
export async function sharedDependencies(client: PrismaClient, roles: readonly string[]): Promise<SharedDependencyRow[]> {
  roles.forEach(quoteIdent);
  return client.$queryRawUnsafe<SharedDependencyRow[]>(
    `SELECT r.rolname AS role, d.deptype::text AS deptype, coalesce(db.datname, '(shared)') AS database,
            (d.dbid = (SELECT oid FROM pg_database WHERE datname = current_database())) AS in_current_db,
            d.classid::regclass::text AS catalog, count(*)::int AS n
     FROM pg_shdepend d
     JOIN pg_roles r ON d.refclassid = 'pg_authid'::regclass AND r.oid = d.refobjid
     LEFT JOIN pg_database db ON db.oid = d.dbid
     WHERE r.rolname = ANY($1::text[])
     GROUP BY r.rolname, d.deptype, db.datname, d.dbid, d.classid
     ORDER BY 1, 2, 3, 5`,
    [...roles],
  );
}

/**
 * Shared-dependency rules:
 *   - the test logins have no entries anywhere (privileges go to the groups, never to logins);
 *   - no RBAC role has any entry outside the disposable test database (nothing in awfishub_dev,
 *     postgres or any other database, and nothing cluster-wide);
 *   - awfishub_app and awfishub_operator never own anything (privileges only);
 *   - awfishub_rbac_system may own objects only inside the test database (H2 procedure).
 */
export function sharedDependencyProblems(rows: readonly SharedDependencyRow[]): string[] {
  const problems: string[] = [];
  const logins = Object.values(TEST_LOGINS) as string[];
  for (const r of rows) {
    const where = `${r.n} ${r.catalog} entr${r.n === 1 ? 'y' : 'ies'} (type ${r.deptype}) in ${r.database}`;
    if (logins.includes(r.role)) problems.push(`test login ${r.role} has ${where}`);
    else if (!r.in_current_db) problems.push(`${r.role} has ${where} outside ${PG_TEST_DATABASE}`);
    else if (r.deptype === 'o' && r.role !== RBAC_GROUPS.system) problems.push(`${r.role} owns objects: ${where}`);
  }
  return problems;
}

// ---------------------------------------------------------------------------------------------------
// Database baselines: every suite states which migration baseline it was written for and fails clearly otherwise
// ---------------------------------------------------------------------------------------------------

/**
 * The reviewed migration baselines, by the number of migration directories they contain (in name order):
 *   original-11  20261204124326_init .. 20261208100000_hierarchy_manage_permission (the G3/H-series test database)
 *   phase-9.1    + G3 (2), G5 (1), founder identity follow-up (1) and Phase 9.1 (4) = 19
 *   wave-a       + Wave A (5) = 24 (pre-A-FIX-1)
 *   wave-a-fix1  + 20261212150000_wave_a_fix1 = 25
 *   wave-a-fix1-history + 20261212160000_wave_a_fix1_history_integrity = 26
 *   admin-delegation-policy + 20261213100000_admin_delegation_policy = 27
 *   admin-minimal-catalogue + 20261213110000_admin_minimal_catalogue = 28
 * A database counts as a baseline only if its applied, finished, not-rolled-back _prisma_migrations rows are EXACTLY the
 * first N migration directory names: no extra, missing, failed or out-of-order migration.
 */
export const PG_BASELINES = { 'original-11': 11, 'phase-9.1': 19, 'wave-a': 24, 'wave-a-fix1': 25, 'wave-a-fix1-history': 26, 'admin-delegation-policy': 27, 'admin-minimal-catalogue': 28, 'sales-batch1': 45, 'sales-batch2': 46, 'sales-batch3': 47 } as const;
export type PgBaseline = keyof typeof PG_BASELINES;
export type AppliedMigrationMetadata = { name: string; checksum: string | null; ok: boolean; rolledBack?: boolean };

/** Classifies an applied-migration list against the migration directory names. Pure (offline-tested). */
export function classifyPgBaseline(applied: readonly string[], directories: readonly string[]): PgBaseline | null {
  const dirs = [...directories].sort();
  const sorted = [...applied].sort();
  if (new Set(sorted).size !== sorted.length) return null;
  for (const [name, n] of Object.entries(PG_BASELINES) as [PgBaseline, number][]) {
    if (dirs.length >= n && sorted.length === n && sorted.every((m, i) => m === dirs[i])) return name;
  }
  return null;
}

/** Prisma records the SHA-256 digest of the migration.sql UTF-8 bytes as lowercase hexadecimal. */
export function prismaMigrationChecksum(sql: string | Uint8Array): string {
  return createHash('sha256').update(sql).digest('hex');
}

export function repositoryMigrationChecksums(root: string = process.cwd()): Map<string, string> {
  const base = path.join(root, 'prisma', 'migrations');
  return new Map(migrationDirectories(root).map((name) => [name, prismaMigrationChecksum(readFileSync(path.join(base, name, 'migration.sql')))]));
}

/** Pure metadata comparison: names, count, state and repository checksum must all match. */
export function classifyPgBaselineMetadata(
  applied: readonly AppliedMigrationMetadata[],
  directories: readonly string[],
  checksums: ReadonlyMap<string, string>,
): PgBaseline | null {
  if (applied.some((r) => !r.ok || !r.checksum || checksums.get(r.name) !== r.checksum)) return null;
  return classifyPgBaseline(applied.map((r) => r.name), directories);
}

/** The migration directory names of this checkout (prisma/migrations/<name>/migration.sql). */
export function migrationDirectories(root: string = process.cwd()): string[] {
  const base = path.join(root, 'prisma', 'migrations');
  return readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.join(base, d.name, 'migration.sql')))
    .map((d) => d.name).sort();
}

/**
 * Reads the owner's _prisma_migrations and throws a clear error unless the database is exactly one of `accepted`.
 * Call from before() with the OWNER client: a wrong baseline fails the whole suite with this message instead of
 * producing misleading assertion failures.
 */
export async function requirePgBaseline(owner: TxSql, suite: string, accepted: readonly PgBaseline[]): Promise<PgBaseline> {
  const rows = await owner.$queryRawUnsafe<{ name: string; checksum: string | null; ok: boolean; rolledBack: boolean }[]>(
    `SELECT migration_name AS name, checksum, (finished_at IS NOT NULL AND rolled_back_at IS NULL) AS ok,
            (rolled_back_at IS NOT NULL) AS "rolledBack"
     FROM public._prisma_migrations ORDER BY migration_name`);
  const unresolved = rows.filter((r) => !r.ok && !r.rolledBack);
  const rollbacks = rows.filter((r) => r.rolledBack);
  const allowedRollbacks = accepted.some((name) => name === 'sales-batch1' || name === 'sales-batch2' || name === 'sales-batch3') ? ['20261224100000_counselor_batch2_operations'] : [];
  const unexpectedRollback = rollbacks.length !== allowedRollbacks.length || rollbacks.some((r) => !allowedRollbacks.includes(r.name) || !r.checksum || !/^[0-9a-f]{64}$/i.test(r.checksum));
  const bad = [...unresolved, ...rows.filter((r) => !r.rolledBack && !r.checksum)].map((r) => r.name);
  const successful = rows.filter((r) => r.ok);
  const found = bad.length || unexpectedRollback ? null : classifyPgBaselineMetadata(successful, migrationDirectories(), repositoryMigrationChecksums());
  if (!found || !accepted.includes(found)) {
    throw new Error(
      `${suite}: wrong database baseline. This suite needs ${accepted.join(' or ')} ` +
      `(${accepted.map((b) => `${PG_BASELINES[b]} migrations`).join(' / ')}); the database has ${rows.length} migration rows` +
      (bad.length ? ` including ${bad.length} unresolved or missing-checksum row(s) (${bad.join(', ')})` : '') +
      (unexpectedRollback ? ` including unexpected rollback history (${rollbacks.map((r) => r.name).join(', ')})` : '') +
      (found ? ` matching baseline ${found}` : ' matching no reviewed baseline') + '. No test ran.');
  }
  return found;
}
