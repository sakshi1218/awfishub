// Run: node --import tsx --test scripts/db/assert-project.test.ts
// Phase A: the project / environment assertion fails closed. Offline: injected doubles, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ENVIRONMENT_SQL, EXPECTED_PROJECT_REF, ProjectAssertionError, ReadOnlyQueryError, TIMEOUT_MS, assertConnectionPair,
  assertConnectionProject, assertDatabaseEnvironment, assertProject, boundedTimeout, checkEnvironmentRows,
  readEnvironmentMarker, redactDatabaseError, type EnvironmentMarkerReader, type ReadOnlyClient, type ReadOnlyTxClient,
} from './assert-project';

const REF = EXPECTED_PROJECT_REF;
const OTHER = 'abcdefghijklmnopqrst';
const POOL = 'aws-0-ap-southeast-1.pooler.supabase.com';
const runtime = (ref = REF, tls = 'sslmode=require') => `postgresql://awfishub_runtime.${ref}:pw@${POOL}:6543/postgres?pgbouncer=true&connection_limit=1&${tls}`;
const migration = (ref = REF, tls = 'sslmode=require') => `postgresql://awfishub_owner.${ref}:pw@${POOL}:5432/postgres?${tls}`;
const direct = (ref = REF) => `postgresql://postgres:pw@db.${ref}.supabase.co:5432/postgres?sslmode=require`;
const rows = (r: unknown[]): EnvironmentMarkerReader => async () => r;
const DEV = [{ id: 1, environment: 'development', projectRef: REF }];
const SECRETS = /pw|hunter2|supabase\.com|supabase\.co|awfishub_(runtime|owner)|postgres(ql)?:\/\/|evil\.example/;

const refuses = async (fn: () => unknown, why: RegExp) => {
  await assert.rejects(async () => fn(), (e: unknown) => {
    assert.ok(e instanceof ProjectAssertionError, String(e));
    assert.match(e.message, why);
    assert.doesNotMatch(e.message, SECRETS);
    return true;
  });
};

test('the expected project ref is the confirmed development project', () => {
  assert.equal(REF, 'dvhunjdjfvowkbtmmvsf');
});

test('correct project identifier is accepted (pooler and direct URLs)', async () => {
  assert.equal(assertConnectionProject(runtime()).projectRef, REF);
  assert.equal(assertConnectionProject(migration()).kind, 'pooler');
  assert.equal(assertConnectionProject(direct()).kind, 'direct');
  const identity = await assertProject(runtime(), rows(DEV));
  assert.equal(identity.projectRef, REF);
});

test('incorrect project identifier is refused', async () => {
  await refuses(() => assertConnectionProject(runtime(OTHER)), /different Supabase project/);
  await refuses(() => assertConnectionProject(direct(OTHER)), /different Supabase project/);
  await refuses(() => assertProject(runtime(), rows([{ id: 1, environment: 'development', projectRef: OTHER }])), /different project/);
});

test('missing or unrecognisable project identifier is refused', async () => {
  await refuses(() => assertConnectionProject(undefined), /missing/);
  await refuses(() => assertConnectionProject(''), /missing/);
  await refuses(() => assertConnectionProject('not a url'), /not a valid URL/);
  await refuses(() => assertConnectionProject(`postgresql://awfishub_runtime:pw@${POOL}:6543/postgres?sslmode=require`), /does not name a project/);
  await refuses(() => assertConnectionProject('postgresql://awfishub_dev:pw@localhost:5432/awfishub_dev?sslmode=require'), /not a recognised Supabase/);
  await refuses(() => assertConnectionProject(`postgresql://u.${REF}:pw@${POOL}.evil.example:6543/postgres?sslmode=require`), /not a recognised Supabase/);
  await refuses(() => assertConnectionProject(`${runtime()}&host=elsewhere`), /redirecting parameter/);
  await refuses(() => assertConnectionProject(runtime(), ''), /expected project ref/);
});

test('A-2: TLS must be exactly sslmode=require on every Supabase connection', async () => {
  const noTls = `postgresql://awfishub_owner.${REF}:pw@${POOL}:5432/postgres`;
  await refuses(() => assertConnectionProject(noTls), /must set sslmode=require/);
  for (const mode of ['disable', 'allow', 'prefer', 'REQUIRE', 'verify-full', 'bogus', '']) {
    await refuses(() => assertConnectionProject(migration(REF, `sslmode=${mode}`)), /sslmode must be exactly require/);
    await refuses(() => assertConnectionProject(runtime(REF, `sslmode=${mode}`)), /sslmode must be exactly require/);
  }
  await refuses(() => assertConnectionProject(migration(REF, 'sslmode=require&sslmode=disable')), /sslmode must be exactly require/);
  await refuses(() => assertConnectionPair(runtime(), migration(REF, 'sslmode=disable')), /sslmode/);
  await refuses(() => assertConnectionPair(runtime(REF, 'x=1'), migration()), /sslmode/);
  assert.equal(assertConnectionProject(migration()).projectRef, REF);
});

test('A-5: malformed percent-encoding in a runtime or migration login is a ProjectAssertionError', async () => {
  const bad = (port: number) => `postgresql://awfishub%E0%A4%A.${REF}:hunter2@${POOL}:${port}/postgres?sslmode=require`;
  await refuses(() => assertConnectionProject(bad(6543)), /not valid percent-encoding/);
  await refuses(() => assertConnectionPair(bad(6543), migration()), /not valid percent-encoding/);
  await refuses(() => assertConnectionPair(runtime(), bad(5432)), /not valid percent-encoding/);
});

test('non-development environment is refused', async () => {
  await refuses(() => assertDatabaseEnvironment(rows([{ id: 1, environment: 'production', projectRef: REF }])), /not marked as a development/);
  await refuses(() => assertProject(runtime(), rows([{ id: 1, environment: 'Development', projectRef: REF }])), /not marked as a development/);
});

test('missing or duplicated environment record is refused', async () => {
  await refuses(() => assertDatabaseEnvironment(rows([])), /no DeploymentEnvironment record/);
  await refuses(() => assertDatabaseEnvironment(rows([...DEV, ...DEV])), /more than one/);
  assert.throws(() => checkEnvironmentRows([{}]), ProjectAssertionError);
});

test('database query failure is refused without echoing the driver message', async () => {
  const failing: EnvironmentMarkerReader = async () => { throw Object.assign(new Error(`connect failed for ${runtime()} password=hunter2`), { code: 'P1001' }); };
  await refuses(() => assertDatabaseEnvironment(failing), /could not be read \(CONNECTION P1001\)/);
  await refuses(() => assertProject(runtime(), failing), /could not be read/);
});

test('a Prisma initialization failure keeps its driver code through the read-only marker guard', async () => {
  const error = Object.assign(new Error(`TLS failure for ${direct()}`), {
    name: 'PrismaClientInitializationError',
    errorCode: 'P1011',
  });
  const client: ReadOnlyClient = {
    async $transaction() { throw error; },
  };
  await refuses(() => assertProject(direct(), () => readEnvironmentMarker(client)), /could not be read \(CONNECTION P1011\)/);
});

test('the URL check runs before any query', async () => {
  let queried = false;
  const spy: EnvironmentMarkerReader = async () => { queried = true; return DEV; };
  await refuses(() => assertProject(runtime(OTHER), spy), /different Supabase project/);
  await refuses(() => assertProject(migration(REF, 'sslmode=disable'), spy), /sslmode/);
  assert.equal(queried, false);
});

test('runtime and migration connections must stay separate', async () => {
  assertConnectionPair(runtime(), migration());
  await refuses(() => assertConnectionPair(runtime(), runtime().replace(':6543', ':5432').replace('pgbouncer=true&connection_limit=1&', '')), /same login/);
  await refuses(() => assertConnectionPair(migration(), runtime()), /same login|transaction pooler/);
  await refuses(() => assertConnectionPair(runtime().replace('pgbouncer=true&', ''), migration()), /pgbouncer=true/);
  await refuses(() => assertConnectionPair(runtime(), migration(OTHER)), /different Supabase project/);
});

// ---------- A-3 / A-4: read-only execution against a transaction double ----------

/** A transaction double with PostgreSQL-like outcomes: commit when the callback resolves, rollback when it throws. */
function fakeDb(behaviour: { onQuery?: (sql: string) => unknown; onSet?: () => void } = {}) {
  const log = { statements: [] as string[], commits: 0, rollbacks: 0, options: [] as unknown[] };
  const tx: ReadOnlyTxClient = {
    async $executeRawUnsafe(sql) { log.statements.push(sql); behaviour.onSet?.(); return 0; },
    async $queryRawUnsafe<T>(sql: string) { log.statements.push(sql); return (behaviour.onQuery ? behaviour.onQuery(sql) : DEV) as T; },
  };
  const client: ReadOnlyClient = {
    async $transaction(fn, options) {
      log.options.push(options);
      try {
        const r = await fn(tx);
        log.commits += 1;
        return r;
      } catch (e) {
        log.rollbacks += 1;
        throw e;
      }
    },
  };
  return { client, log };
}

test('A-3: success returns the rows, runs only the fixed statements, and is rolled back (never committed)', async () => {
  const { client, log } = fakeDb();
  const result = await readEnvironmentMarker(client);
  assert.deepEqual(result, DEV);
  assert.deepEqual(log.statements, ['SET TRANSACTION READ ONLY', ENVIRONMENT_SQL]);
  assert.equal(log.commits, 0);
  assert.equal(log.rollbacks, 1);
  assert.deepEqual(log.options, [{ timeout: TIMEOUT_MS.default, maxWait: TIMEOUT_MS.default }]);
});

test('A-3: a query failure is rolled back and surfaces only a redacted category and code', async () => {
  const { client, log } = fakeDb({ onQuery: () => { throw Object.assign(new Error('relation does not exist at postgresql://awfishub_owner.x:hunter2@h:5432/postgres'), { code: 'P2010', meta: { code: '42P01' } }); } });
  await assert.rejects(readEnvironmentMarker(client), (e: unknown) => {
    assert.ok(e instanceof ReadOnlyQueryError);
    assert.equal(e.category, 'QUERY');
    assert.equal(e.code, '42P01');
    assert.doesNotMatch(e.message, SECRETS);
    return true;
  });
  assert.equal(log.commits, 0);
  assert.equal(log.rollbacks, 1);
});

test('A-3: a write refused by the read-only transaction (25006) is reported as READ_ONLY_VIOLATION and rolled back', async () => {
  const { client, log } = fakeDb({ onQuery: () => { throw Object.assign(new Error('cannot execute INSERT in a read-only transaction'), { code: 'P2010', meta: { code: '25006' } }); } });
  await assert.rejects(readEnvironmentMarker(client), (e: unknown) => e instanceof ReadOnlyQueryError && e.category === 'READ_ONLY_VIOLATION' && e.code === '25006');
  assert.equal(log.commits, 0);
});

test('A-3: a failure of SET TRANSACTION READ ONLY stops before the query', async () => {
  const { client, log } = fakeDb({ onSet: () => { throw Object.assign(new Error('server closed the connection unexpectedly host=db.x.supabase.co'), { code: 'P1017' }); } });
  await assert.rejects(readEnvironmentMarker(client), (e: unknown) => e instanceof ReadOnlyQueryError && e.category === 'CONNECTION');
  assert.deepEqual(log.statements, ['SET TRANSACTION READ ONLY']);
  assert.equal(log.commits, 0);
});

test('A-3: the timeout is bounded and configurable', async () => {
  assert.equal(boundedTimeout(undefined), TIMEOUT_MS.default);
  assert.equal(boundedTimeout(TIMEOUT_MS.min), TIMEOUT_MS.min);
  assert.equal(boundedTimeout(TIMEOUT_MS.max), TIMEOUT_MS.max);
  for (const bad of [0, 999, 30_001, 1.5, Number.NaN, -1]) assert.throws(() => boundedTimeout(bad), ProjectAssertionError);
  const { client, log } = fakeDb();
  await readEnvironmentMarker(client, 2_000);
  assert.deepEqual(log.options, [{ timeout: 2_000, maxWait: 2_000 }]);
  await assert.rejects(readEnvironmentMarker(client, 60_000), ProjectAssertionError);
});

test('A-4: redaction keeps only safe categories and codes, never messages or unknown fields', () => {
  const cases: Array<[unknown, string, string | null]> = [
    [Object.assign(new Error('Can\'t reach database server at `aws-0.pooler.supabase.com:5432` with password hunter2'), { code: 'P1001' }), 'CONNECTION', 'P1001'],
    [Object.assign(new Error('timeout'), { code: 'P2028' }), 'TIMEOUT', 'P2028'],
    [Object.assign(new Error('x'), { code: 'P2010', meta: { code: '42501' } }), 'PERMISSION', '42501'],
    [Object.assign(new Error('x'), { code: 'postgresql://u:hunter2@h/db' }), 'QUERY', null],
    [Object.assign(new Error('init failed postgresql://u:hunter2@h/db'), { name: 'PrismaClientInitializationError' }), 'CONNECTION', null],
    [Object.assign(new Error('init'), { name: 'PrismaClientInitializationError', errorCode: 'P1001' }), 'CONNECTION', 'P1001'],
    [Object.assign(new Error('init'), { name: 'PrismaClientInitializationError', errorCode: 'postgresql://u:hunter2@h/db' }), 'CONNECTION', null],
    ['postgresql://u:hunter2@h/db', 'QUERY', null],
    [null, 'QUERY', null],
  ];
  for (const [input, category, code] of cases) {
    const r = redactDatabaseError(input);
    assert.equal(r.category, category);
    assert.equal(r.code, code);
    assert.doesNotMatch(r.message, SECRETS);
    assert.deepEqual(Object.keys(r).sort(), ['category', 'code', 'name']); // nothing else is carried along
    assert.equal(r.name, 'ReadOnlyQueryError');
    assert.equal(r.cause, undefined);
  }
});
