// Phase A: reusable, fail-closed assertion that a database connection belongs to the expected Supabase project and that
// the database itself is marked as a development environment. For future APPROVED database scripts only.
//
// Library only: this file has no entry point and never connects on import. A caller supplies the connection URL and an
// environment-marker reader (createEnvironmentMarkerReader below, or a test double).
//
// Checks, all of which must pass:
//   1. URL identity   - a Supabase pooler URL (user "<role>.<ref>", host *.pooler.supabase.com) or a direct URL
//                       (host db.<ref>.supabase.co); its project ref must equal the expected ref.
//   2. TLS            - sslmode=require exactly (see TLS below).
//   3. Database marker - public."DeploymentEnvironment" (one row, id 1, owner-written; the runtime may only read it)
//                       must say environment = 'development' and projectRef = the expected ref.
// Connection identities stay separate: assertConnectionPair checks a runtime URL (transaction pooler, 6543,
// pgbouncer=true) and a migration URL (5432) for the same project with DIFFERENT logins.
//
// TLS. sslmode=require means the connection is ENCRYPTED. It does NOT verify the server certificate or its host name, so
// it does not by itself defeat an active man-in-the-middle. Certificate verification needs a trusted root certificate
// (libpq: sslmode=verify-full + sslrootcert; Prisma: sslcert + sslaccept=strict). This helper requires encryption and
// refuses every weaker or unknown mode; it accepts only "require" because that is the value both Prisma and libpq tools
// (pg_dump) interpret identically. Adding certificate verification is a separate, later decision.
//
// Errors. Every message is fixed text plus, where safe, a short error CODE (a 5-character SQLSTATE or a Prisma P-code).
// No URL, credential, login, host or driver message is ever included.

export const EXPECTED_PROJECT_REF = 'dvhunjdjfvowkbtmmvsf';
const PROJECT_REF = /^[a-z0-9]{20}$/;
const REQUIRED_SSLMODE = 'require';

export class ProjectAssertionError extends Error {
  constructor(message: string) {
    super(`Project assertion failed: ${message}`);
    this.name = 'ProjectAssertionError';
  }
}

export type ReadOnlyFailureCategory = 'CONNECTION' | 'TIMEOUT' | 'READ_ONLY_VIOLATION' | 'PERMISSION' | 'QUERY';

/** A redacted database failure: a category and, where it is a recognised code format, the code. Nothing else. */
export class ReadOnlyQueryError extends Error {
  readonly category: ReadOnlyFailureCategory;
  readonly code: string | null;
  constructor(category: ReadOnlyFailureCategory, code: string | null) {
    super(`Read-only query failed: ${category}${code ? ` (${code})` : ''}`);
    this.name = 'ReadOnlyQueryError';
    this.category = category;
    this.code = code;
  }
}

export interface ConnectionIdentity {
  kind: 'pooler' | 'direct';
  projectRef: string;
  port: string;
  login: string; // kept for separation checks only; never printed
}

/** Parses a Supabase PostgreSQL URL into its project identity. Anything else is refused. */
export function parseConnectionIdentity(raw: string | undefined): ConnectionIdentity {
  if (!raw) throw new ProjectAssertionError('connection URL is missing.');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ProjectAssertionError('connection URL is not a valid URL.');
  }
  if (!['postgresql:', 'postgres:'].includes(url.protocol)) throw new ProjectAssertionError('connection URL is not a PostgreSQL URL.');
  if (url.hash) throw new ProjectAssertionError('connection URL must not carry a fragment.');
  // Parameters that could redirect the connection elsewhere are refused outright.
  for (const key of Array.from(url.searchParams.keys())) {
    if (['host', 'hostaddr', 'service', 'options'].includes(key.toLowerCase())) {
      throw new ProjectAssertionError(`connection URL carries the redirecting parameter "${key}".`);
    }
  }
  const sslmodes = url.searchParams.getAll('sslmode');
  if (sslmodes.length === 0) throw new ProjectAssertionError(`connection URL must set sslmode=${REQUIRED_SSLMODE}.`);
  if (sslmodes.length > 1 || sslmodes[0] !== REQUIRED_SSLMODE) {
    throw new ProjectAssertionError(`connection URL sslmode must be exactly ${REQUIRED_SSLMODE} (weaker, repeated or unknown modes are refused).`);
  }
  const host = url.hostname.toLowerCase();
  let login: string;
  try {
    login = decodeURIComponent(url.username);
  } catch {
    throw new ProjectAssertionError('connection URL login is not valid percent-encoding.');
  }
  const port = url.port || '5432';
  if (!login) throw new ProjectAssertionError('connection URL has no login.');

  const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(host);
  const direct = /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(host);
  let projectRef: string;
  if (pooler) {
    // The pooler identifies the project through the login: "<role>.<project ref>".
    const dot = login.lastIndexOf('.');
    projectRef = dot > 0 ? login.slice(dot + 1) : '';
    if (!PROJECT_REF.test(projectRef)) throw new ProjectAssertionError('pooler login does not name a project.');
  } else if (direct) {
    projectRef = direct[1];
  } else {
    throw new ProjectAssertionError('connection host is not a recognised Supabase pooler or direct host.');
  }
  return { kind: pooler ? 'pooler' : 'direct', projectRef, port, login };
}

/** Refuses unless the URL belongs to the expected project (and meets the TLS rule). */
export function assertConnectionProject(raw: string | undefined, expectedRef: string = EXPECTED_PROJECT_REF): ConnectionIdentity {
  if (!PROJECT_REF.test(expectedRef)) throw new ProjectAssertionError('expected project ref is missing or malformed.');
  const identity = parseConnectionIdentity(raw);
  if (identity.projectRef !== expectedRef) throw new ProjectAssertionError('connection belongs to a different Supabase project.');
  return identity;
}

/** Runtime and migration connections: same project, distinct logins, pooled runtime, session/direct migrations. */
export function assertConnectionPair(runtimeRaw: string | undefined, migrationRaw: string | undefined, expectedRef: string = EXPECTED_PROJECT_REF): void {
  const runtime = assertConnectionProject(runtimeRaw, expectedRef);
  const migration = assertConnectionProject(migrationRaw, expectedRef);
  if (runtime.login === migration.login) throw new ProjectAssertionError('runtime and migration connections use the same login.');
  const runtimeUrl = new URL(runtimeRaw as string);
  if (runtime.kind !== 'pooler' || runtime.port !== '6543') throw new ProjectAssertionError('runtime connection is not the transaction pooler (port 6543).');
  if (runtimeUrl.searchParams.get('pgbouncer') !== 'true') throw new ProjectAssertionError('runtime connection lacks pgbouncer=true.');
  if (migration.port !== '5432') throw new ProjectAssertionError('migration connection is not on port 5432.');
}

export type EnvironmentRow = { id: number; environment: string; projectRef: string };
/** Reads the DeploymentEnvironment rows. The only database read this module performs. */
export type EnvironmentMarkerReader = () => Promise<unknown[]>;

/** The one fixed statement this module ever runs. Callers cannot supply SQL. */
export const ENVIRONMENT_SQL = 'SELECT "id", "environment", "projectRef" FROM public."DeploymentEnvironment"';

/** Pure check of the DeploymentEnvironment rows. */
export function checkEnvironmentRows(rows: unknown[], expectedRef: string = EXPECTED_PROJECT_REF): void {
  if (rows.length === 0) throw new ProjectAssertionError('the database has no DeploymentEnvironment record.');
  if (rows.length !== 1) throw new ProjectAssertionError('the database has more than one DeploymentEnvironment record.');
  const row = rows[0] as Partial<EnvironmentRow>;
  if (row.environment !== 'development') throw new ProjectAssertionError('the database is not marked as a development environment.');
  if (row.projectRef !== expectedRef) throw new ProjectAssertionError('the database marker names a different project.');
}

/** Reads the marker through the supplied reader; any read failure is a refusal (with only its safe category/code). */
export async function assertDatabaseEnvironment(read: EnvironmentMarkerReader, expectedRef: string = EXPECTED_PROJECT_REF): Promise<void> {
  let rows: unknown[];
  try {
    rows = await read();
  } catch (e) {
    const safe = e instanceof ReadOnlyQueryError ? e : redactDatabaseError(e);
    throw new ProjectAssertionError(`the DeploymentEnvironment record could not be read (${safe.category}${safe.code ? ` ${safe.code}` : ''}).`);
  }
  if (!Array.isArray(rows)) throw new ProjectAssertionError('the DeploymentEnvironment query returned no rows array.');
  checkEnvironmentRows(rows, expectedRef);
}

/** Both checks: the URL names the expected project, and the database it reaches says so too. */
export async function assertProject(raw: string | undefined, read: EnvironmentMarkerReader, expectedRef: string = EXPECTED_PROJECT_REF): Promise<ConnectionIdentity> {
  const identity = assertConnectionProject(raw, expectedRef);
  await assertDatabaseEnvironment(read, expectedRef);
  return identity;
}

// ---------- Read-only execution ----------

const SQLSTATE = /^[0-9A-Z]{5}$/;
const PRISMA_CODE = /^P[0-9]{4}$/;

/** Maps any thrown value to a category and a code of a recognised format. The original message is discarded. */
export function redactDatabaseError(e: unknown): ReadOnlyQueryError {
  const candidates: unknown[] = [];
  if (e && typeof e === 'object') {
    const o = e as { name?: unknown; code?: unknown; errorCode?: unknown; meta?: { code?: unknown } };
    candidates.push(o.meta?.code, o.code);
    if (o.name === 'PrismaClientInitializationError' && typeof o.errorCode === 'string' && PRISMA_CODE.test(o.errorCode)) {
      candidates.push(o.errorCode);
    }
  }
  const code = (candidates.find((c) => typeof c === 'string' && (SQLSTATE.test(c) || PRISMA_CODE.test(c))) as string | undefined) ?? null;
  let category: ReadOnlyFailureCategory = 'QUERY';
  if (code === '25006') category = 'READ_ONLY_VIOLATION';
  else if (code === '42501') category = 'PERMISSION';
  else if (code === '57014' || code === 'P1008' || code === 'P2028') category = 'TIMEOUT';
  else if (code !== null && (/^08/.test(code) || /^P10(0[0-3]|1[0-7])$/.test(code))) category = 'CONNECTION';
  else if (e && typeof e === 'object' && (e as { name?: unknown }).name === 'PrismaClientInitializationError') category = 'CONNECTION';
  return new ReadOnlyQueryError(category, code);
}

/** The minimal client surface used here (a PrismaClient satisfies it; tests use a double). */
export interface ReadOnlyTxClient {
  $executeRawUnsafe(sql: string): Promise<unknown>;
  $queryRawUnsafe<T = unknown>(sql: string): Promise<T>;
}
export interface ReadOnlyClient {
  $transaction<T>(fn: (tx: ReadOnlyTxClient) => Promise<T>, options: { timeout: number; maxWait: number }): Promise<T>;
}

export const TIMEOUT_MS = { min: 1_000, max: 30_000, default: 10_000 } as const;

export function boundedTimeout(ms: number | undefined): number {
  if (ms === undefined) return TIMEOUT_MS.default;
  if (!Number.isInteger(ms) || ms < TIMEOUT_MS.min || ms > TIMEOUT_MS.max) {
    throw new ProjectAssertionError(`timeout must be an integer between ${TIMEOUT_MS.min} and ${TIMEOUT_MS.max} ms.`);
  }
  return ms;
}

class Rollback extends Error {}

/**
 * Runs ENVIRONMENT_SQL inside a transaction whose FIRST statement is SET TRANSACTION READ ONLY, and always ends it by
 * throwing, so the transaction is rolled back on success and on failure alike. Any database error leaves as a redacted
 * ReadOnlyQueryError.
 */
export async function readEnvironmentMarker(client: ReadOnlyClient, timeoutMs?: number): Promise<unknown[]> {
  const timeout = boundedTimeout(timeoutMs);
  let rows: unknown[] | undefined;
  try {
    await client.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      rows = await tx.$queryRawUnsafe<unknown[]>(ENVIRONMENT_SQL);
      throw new Rollback();
    }, { timeout, maxWait: timeout });
  } catch (e) {
    if (!(e instanceof Rollback)) throw redactDatabaseError(e);
  }
  if (!Array.isArray(rows)) throw new ReadOnlyQueryError('QUERY', null);
  return rows;
}

/**
 * An EnvironmentMarkerReader over a real Prisma client for `raw`. Not used by the tests; never called on import.
 * The URL is checked (project + TLS) before any client is created.
 */
export function createEnvironmentMarkerReader(raw: string, options: { expectedRef?: string; timeoutMs?: number } = {}): { read: EnvironmentMarkerReader; close: () => Promise<void> } {
  assertConnectionProject(raw, options.expectedRef ?? EXPECTED_PROJECT_REF);
  const timeout = boundedTimeout(options.timeoutMs);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PrismaClient } = require('@prisma/client') as typeof import('@prisma/client');
  let prisma: InstanceType<typeof PrismaClient>;
  try {
    prisma = new PrismaClient({ datasourceUrl: raw, log: [] });
  } catch (e) {
    throw redactDatabaseError(e);
  }
  return {
    read: () => readEnvironmentMarker(prisma as unknown as ReadOnlyClient, timeout),
    close: async () => {
      try {
        await prisma.$disconnect();
      } catch (e) {
        throw redactDatabaseError(e);
      }
    },
  };
}
