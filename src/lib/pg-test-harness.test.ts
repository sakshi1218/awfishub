// Offline tests for the real-PostgreSQL test harness guards and the role-bootstrap scripts.
// No database connection is made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  checkPgTestUrl,
  connectPgTest,
  ownerLoginOf,
  ownershipProblems,
  pgTestSkip,
  pgTestTargets,
  quoteIdent,
  sharedDependencyProblems,
  PgTestTargetError,
  PG_TEST_ENV,
  classifyPgBaselineMetadata,
  prismaMigrationChecksum,
  OWNER_CATALOGS,
  type PgTestConnection,
  type SharedDependencyRow,
} from './pg-test-harness';

test('Prisma migration checksums use SHA-256 of migration SQL bytes and metadata rejects mismatches', () => {
  const checksum = prismaMigrationChecksum('migration SQL');
  assert.equal(checksum, 'f57e3f3397d99c3b2c3a73314be3edffbf503773918bedf6b2a8327694948ed2');
  const dirs = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'];
  const checksums = new Map(dirs.map((name) => [name, prismaMigrationChecksum(name)]));
  const rows = dirs.map((name) => ({ name, checksum: checksums.get(name)!, ok: true }));
  assert.equal(classifyPgBaselineMetadata(rows, dirs, checksums), 'original-11');
  assert.equal(classifyPgBaselineMetadata(rows.map((r) => r.name === 'k' ? { ...r, checksum: 'wrong' } : r), dirs, checksums), null);
  assert.equal(classifyPgBaselineMetadata(rows.map((r) => r.name === 'k' ? { ...r, checksum: null } : r), dirs, checksums), null);
  assert.equal(classifyPgBaselineMetadata(rows.map((r) => r.name === 'k' ? { ...r, ok: false } : r), dirs, checksums), null);
});

const SECRET = 'S3cr3t-Pa55word';
const url = (login: string, rest = 'localhost:5432/awfishub_migration_check') => `postgresql://${login}:${SECRET}@${rest}`;
const OWNER = url('awfishub_dev');
const APP = url('awfishub_t_app');
const OPERATOR = url('awfishub_t_operator');

function rejects(connection: PgTestConnection, value: string, rule: RegExp) {
  assert.throws(
    () => checkPgTestUrl(connection, value),
    (err: unknown) => {
      assert.ok(err instanceof PgTestTargetError);
      const msg = (err as Error).message;
      assert.match(msg, rule);
      assert.ok(!msg.includes(SECRET), 'error must not contain the password');
      assert.ok(!msg.includes('@'), 'error must not contain the URL');
      assert.ok(msg.includes(PG_TEST_ENV[connection]), 'error names the environment variable');
      return true;
    },
  );
}

test('accepts the allow-listed database for each connection and normalizes parameters', () => {
  for (const [c, v] of [['owner', OWNER], ['app', APP], ['operator', OPERATOR]] as const) {
    const n = new URL(checkPgTestUrl(c, v));
    assert.equal(n.pathname, '/awfishub_migration_check');
    assert.equal(n.searchParams.get('schema'), 'public');
    assert.equal(n.searchParams.get('connection_limit'), '5');
  }
  assert.ok(checkPgTestUrl('owner', url('awfishub_dev', '127.0.0.1/awfishub_migration_check?schema=public')));
  assert.ok(checkPgTestUrl('app', url('awfishub_t_app', '[::1]:5432/awfishub_migration_check')));
});

test('refuses every database other than awfishub_migration_check', () => {
  for (const db of ['awfishub_dev', 'postgres', 'awfishub_shadow_check', 'awfishub_migration_check2', 'Awfishub_migration_check', '']) {
    rejects('owner', url('awfishub_dev', `localhost:5432/${db}`), /database must be awfishub_migration_check/);
  }
  rejects('owner', url('awfishub_dev', 'localhost:5432/awfishub_migration_check/x'), /database must be/);
  rejects('owner', url('awfishub_dev', 'localhost:5432/awfishub_migration%5Fcheck'), /database must be/);
});

test('refuses non-local hosts, other ports and pooler or Supabase targets', () => {
  rejects('owner', url('awfishub_dev', 'db.abcd.supabase.co:5432/awfishub_migration_check'), /host must be localhost/);
  rejects('owner', url('awfishub_dev', 'aws-0-ap-south-1.pooler.supabase.com:6543/awfishub_migration_check'), /host must be localhost/);
  rejects('owner', url('awfishub_dev', '127.0.0.2:5432/awfishub_migration_check'), /host must be localhost/);
  rejects('owner', url('awfishub_dev', 'localhost.evil.test:5432/awfishub_migration_check'), /host must be localhost/);
  rejects('owner', url('awfishub_dev', 'localhost:6543/awfishub_migration_check'), /port must be 5432/);
  rejects('owner', `mysql://awfishub_dev:${SECRET}@localhost:5432/awfishub_migration_check`, /postgresql:\/\/ URL/);
  rejects('owner', 'not a url', /not a valid URL/);
});

test('refuses parameters that could redirect or alter the session', () => {
  for (const q of ['host=db.example.com', 'options=-c%20role%3Dpostgres', 'sslmode=disable', 'schema=private', 'pgbouncer=true', 'schema=public&host=x', 'connection_limit=99']) {
    rejects('owner', url('awfishub_dev', `localhost:5432/awfishub_migration_check?${q}`), /only the parameter schema=public/);
  }
  rejects('owner', url('awfishub_dev', 'localhost:5432/awfishub_migration_check#x'), /fragment/);
});

test('each connection must use its own login', () => {
  rejects('app', OWNER, /login must be awfishub_t_app/);
  rejects('app', OPERATOR, /login must be awfishub_t_app/);
  rejects('operator', APP, /login must be awfishub_t_operator/);
  for (const login of ['postgres', 'awfishub_app', 'awfishub_rbac_system', 'awfishub_operator', 'awfishub_t_app', 'awfishub_t_operator']) {
    rejects('owner', url(login), /owner login must not be/);
  }
  rejects('owner', `postgresql://localhost:5432/awfishub_migration_check`, /login name is required/);
});

test('owner login must be a plain lower-case identifier before it is ever used in SQL', () => {
  for (const login of ['Owner', 'a%22b', 'x%3Bdrop', 'x%20y', 'x-y', '1owner', 'own%27er', 'a'.repeat(64), '%C3%A9t%C3%A9', '%E0%A4%A']) {
    rejects('owner', url(login), /plain lower-case identifier/);
  }
  assert.ok(checkPgTestUrl('owner', url('_owner_1')));
  assert.ok(checkPgTestUrl('owner', url('a'.repeat(63))));
  assert.equal(ownerLoginOf(checkPgTestUrl('owner', OWNER)), 'awfishub_dev');
  assert.throws(() => ownerLoginOf(`postgresql://Bad%22Name:${SECRET}@localhost:5432/awfishub_migration_check`), PgTestTargetError);
});

test('quoteIdent accepts only plain identifiers', () => {
  assert.equal(quoteIdent('awfishub_rbac_system'), '"awfishub_rbac_system"');
  for (const bad of ['a"b', 'x; DROP ROLE y', 'Upper', '', 'a b', 'x--', 'a'.repeat(64)]) {
    assert.throws(() => quoteIdent(bad), /not a plain PostgreSQL identifier/);
  }
});

test('connection limit is bounded', () => {
  assert.equal(new URL(checkPgTestUrl('owner', OWNER, { connectionLimit: 20 })).searchParams.get('connection_limit'), '20');
  for (const n of [0, 21, 2.5, Number.NaN]) {
    assert.throws(() => checkPgTestUrl('owner', OWNER, { connectionLimit: n }), /connection limit/);
  }
});

test('connectPgTest re-validates the URL before creating any client', async () => {
  for (const bad of [
    url('awfishub_dev', 'localhost:5432/awfishub_dev?schema=public&connection_limit=5'),
    url('postgres', 'localhost:5432/awfishub_migration_check?schema=public&connection_limit=5'),
    url('awfishub_dev', 'localhost:5432/awfishub_migration_check?schema=public&connection_limit=5&host=x'),
    url('awfishub_dev', 'localhost:5432/awfishub_migration_check?schema=public&connection_limit=50'),
    'not a url',
  ]) {
    await assert.rejects(connectPgTest('owner', bad), (err: unknown) => {
      assert.ok(err instanceof PgTestTargetError);
      assert.ok(!(err as Error).message.includes(SECRET));
      return true;
    });
  }
});

test('pgTestTargets validates only what is set; pgTestSkip names the missing variables', () => {
  assert.deepEqual(pgTestTargets({}), {});
  const t = pgTestTargets({ AWFISHUB_PG_TEST_URL: OWNER, AWFISHUB_PG_TEST_APP_URL: APP });
  assert.ok(t.owner && t.app && !t.operator);
  assert.throws(() => pgTestTargets({ AWFISHUB_PG_TEST_APP_URL: url('awfishub_dev', 'localhost:5432/awfishub_dev') }), PgTestTargetError);
  assert.equal(pgTestSkip({ AWFISHUB_PG_TEST_URL: OWNER }, ['owner']), false);
  const reason = pgTestSkip({ AWFISHUB_PG_TEST_URL: OWNER }, ['owner', 'app', 'operator']);
  assert.ok(typeof reason === 'string' && reason.includes('AWFISHUB_PG_TEST_APP_URL') && reason.includes('AWFISHUB_PG_TEST_OPERATOR_URL'));
  assert.ok(!String(reason).includes(SECRET));
});

// ---------- ownership and pg_shdepend rules (pure) ----------

test('ownership check covers relations, functions, schemas, types and the other owner catalogues', () => {
  const catalogs = OWNER_CATALOGS.map((c) => c.catalog);
  for (const c of ['pg_class', 'pg_proc', 'pg_namespace', 'pg_type', 'pg_operator', 'pg_collation', 'pg_extension',
    'pg_foreign_server', 'pg_event_trigger', 'pg_publication', 'pg_largeobject_metadata', 'pg_default_acl', 'pg_database', 'pg_tablespace']) {
    assert.ok(catalogs.includes(c), `${c} is checked`);
  }
  assert.deepEqual(ownershipProblems([]), []);
  assert.deepEqual(ownershipProblems([{ role: 'awfishub_rbac_system', catalog: 'pg_proc', n: 1 }]), [], 'system may own the H2 function');
  for (const row of [
    { role: 'awfishub_rbac_system', catalog: 'pg_class', n: 1 },
    { role: 'awfishub_rbac_system', catalog: 'pg_namespace', n: 1 },
    { role: 'awfishub_app', catalog: 'pg_proc', n: 1 },
    { role: 'awfishub_app', catalog: 'pg_type', n: 2 },
    { role: 'awfishub_operator', catalog: 'pg_default_acl', n: 1 },
    { role: 'awfishub_t_app', catalog: 'pg_class', n: 1 },
    { role: 'awfishub_t_operator', catalog: 'pg_database', n: 1 },
  ]) {
    assert.equal(ownershipProblems([row]).length, 1, `${row.role} in ${row.catalog} is a problem`);
  }
});

test('pg_shdepend rules: logins have nothing anywhere; no role has anything outside the test database', () => {
  const row = (over: Partial<SharedDependencyRow>): SharedDependencyRow => ({
    role: 'awfishub_app', deptype: 'a', database: 'awfishub_migration_check', in_current_db: true, catalog: 'pg_class', n: 3, ...over,
  });
  assert.deepEqual(sharedDependencyProblems([]), []);
  assert.deepEqual(sharedDependencyProblems([row({}), row({ role: 'awfishub_operator', catalog: 'pg_proc' })]), [], 'privileges in the test database are allowed (H1/H2)');
  assert.deepEqual(sharedDependencyProblems([row({ role: 'awfishub_rbac_system', deptype: 'o', catalog: 'pg_proc', n: 1 })]), []);
  const bad = [
    row({ role: 'awfishub_t_app' }),
    row({ role: 'awfishub_t_operator', deptype: 'o' }),
    row({ database: 'awfishub_dev', in_current_db: false }),
    row({ role: 'awfishub_rbac_system', deptype: 'o', database: 'awfishub_dev', in_current_db: false }),
    row({ database: '(shared)', in_current_db: false, catalog: 'pg_database' }),
    row({ deptype: 'o' }),
    row({ role: 'awfishub_operator', deptype: 'o' }),
  ];
  for (const r of bad) assert.equal(sharedDependencyProblems([r]).length, 1, JSON.stringify(r));
});

// ---------- role-bootstrap scripts (static review checks; not a substitute for running them) ----------

const root = process.cwd();
const sqlOf = (file: string) =>
  readFileSync(path.join(root, 'scripts', 'db', file), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*--.*$/, '').replace(/\s--\s.*$/, ''))
    .join('\n');

test('bootstrap script: no passwords, no dangerous attributes, guarded target', () => {
  const sql = sqlOf('rbac-test-roles.sql');
  assert.doesNotMatch(sql, /\bPASSWORD\b/i, 'no password is set or stored');
  assert.doesNotMatch(sql, /(?<!NO)\b(SUPERUSER|BYPASSRLS|CREATEDB|CREATEROLE|REPLICATION)\b/, 'only NO* attributes are set');
  assert.doesNotMatch(sql, /\b(GRANT|REVOKE)\b[^;]*\bON\b/i, 'no object privileges are granted or revoked');
  assert.doesNotMatch(sql, /\\c(onnect)?\b|awfishub_dev\b/, 'never switches database or names the dev database');
  assert.match(sql, /current_database\(\) = 'postgres'/);
  assert.match(sql, /server_version_num'\)::int >= 160000/);
  assert.match(sql, /:'owner_role' ~ '\^\[a-z_\]\[a-z0-9_\]\{0,62\}\$'/, 'owner identifier validated');
  assert.match(sql, /GRANT awfishub_rbac_system TO :"owner_role"\s+WITH INHERIT FALSE, SET TRUE;/);
  assert.match(sql, /GRANT awfishub_app\s+TO awfishub_t_app\s+WITH INHERIT TRUE,\s+SET FALSE;/);
  assert.match(sql, /GRANT awfishub_operator\s+TO awfishub_t_operator WITH INHERIT TRUE,\s+SET FALSE;/);
});

test('bootstrap script: refuses existing roles and never adopts or alters them', () => {
  const sql = sqlOf('rbac-test-roles.sql');
  assert.match(sql, /AS any_role_exists/);
  assert.match(sql, /\\if :any_role_exists\s+DO \$\$ BEGIN RAISE EXCEPTION/);
  assert.doesNotMatch(sql, /\bALTER ROLE\b/, 'existing roles are never modified');
  assert.doesNotMatch(sql, /\\if :create_/, 'no conditional creation (no adoption path)');
  const created = Array.from(sql.matchAll(/CREATE ROLE (\w+)\s+(NO)?LOGIN\b/g)).map((m) => `${m[1]}:${m[2] ? 'nologin' : 'login'}`);
  assert.deepEqual(created.sort(), [
    'awfishub_app:nologin', 'awfishub_operator:nologin', 'awfishub_rbac_system:nologin',
    'awfishub_t_app:login', 'awfishub_t_operator:login',
  ]);
});

test('bootstrap script: test logins require a validated, bounded expiry', () => {
  const sql = sqlOf('rbac-test-roles.sql');
  assert.match(sql, /\\if :\{\?test_login_expiry\}/);
  assert.match(sql, /:'test_login_expiry' ~ '\^\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$'/);
  assert.match(sql, /pg_input_is_valid\(:'test_login_expiry', 'date'\)/);
  assert.match(sql, /\(:'test_login_expiry'\)::date > current_date/);
  assert.match(sql, /\(:'test_login_expiry'\)::date <= current_date \+ 90/);
  for (const login of ['awfishub_t_app', 'awfishub_t_operator']) {
    assert.match(sql, new RegExp(`CREATE ROLE ${login}\\s+LOGIN[^;]*VALID UNTIL :'test_login_expiry';`));
  }
  // format check runs before the date is parsed; the date is parsed before it is compared
  assert.ok(sql.indexOf('expiry_format_ok') < sql.indexOf('pg_input_is_valid'));
  assert.ok(sql.indexOf('pg_input_is_valid') < sql.indexOf("(:'test_login_expiry')::date > current_date"));
});

test('bootstrap script: pg_shdepend checked before creation and before commit; all changes in one transaction', () => {
  const sql = sqlOf('rbac-test-roles.sql');
  const begin = sql.indexOf('BEGIN;');
  const commit = sql.indexOf('COMMIT;');
  assert.ok(begin > 0 && commit > begin);
  assert.equal(sql.split('BEGIN;').length - 1, 1);
  assert.equal(sql.split('COMMIT;').length - 1, 1);
  const shdepend = Array.from(sql.matchAll(/pg_shdepend/g)).map((m) => m.index ?? -1);
  assert.ok(shdepend.some((i) => i < begin), 'checked before any role is created');
  assert.ok(shdepend.some((i) => i > begin && i < commit), 'checked again inside the transaction');
  for (const m of Array.from(sql.matchAll(/\b(CREATE ROLE|GRANT)\b/g))) {
    assert.ok((m.index ?? -1) > begin && (m.index ?? -1) < commit, `${m[1]} runs inside the transaction`);
  }
  const verify = sql.indexOf('AS topology_ok');
  assert.ok(verify > begin && verify < commit);
  assert.match(sql, /\\if :topology_ok\s+\\else\s+DO \$\$ BEGIN RAISE EXCEPTION/);
  assert.match(sql, /= ARRAY\['awfishub_t_app'\]/, 'exact members of awfishub_app');
  assert.match(sql, /= ARRAY\['awfishub_t_operator'\]/, 'exact members of awfishub_operator');
});

test('drop script removes only the two test logins, after disabling login and all safety checks', () => {
  const sql = sqlOf('rbac-test-roles-drop.sql');
  const dropped = Array.from(sql.matchAll(/DROP ROLE IF EXISTS (\w+);/g)).map((m) => m[1]);
  assert.deepEqual(dropped.sort(), ['awfishub_t_app', 'awfishub_t_operator']);
  assert.equal((sql.match(/\bDROP\b/g) ?? []).length, 2);
  const altered = Array.from(sql.matchAll(/ALTER ROLE (\w+) ([^;]*);/g)).map((m) => `${m[1]}:${m[2]}`);
  assert.deepEqual(altered.sort(), ['awfishub_t_app:NOLOGIN', 'awfishub_t_operator:NOLOGIN']);
  assert.doesNotMatch(sql, /(ALTER|DROP) ROLE (IF EXISTS )?awfishub_(app|rbac_system|operator)\b/, 'group roles untouched');
  assert.doesNotMatch(sql, /pg_terminate_backend|pg_cancel_backend/, 'never terminates sessions');
  assert.match(sql, /current_database\(\) = 'postgres'/);
  const nologin = sql.indexOf('NOLOGIN');
  const firstDrop = sql.indexOf('DROP ROLE');
  const sessions = sql.indexOf('AS has_sessions');
  const begin = sql.indexOf('BEGIN;');
  assert.ok(nologin < sessions && sessions < begin && begin < firstDrop, 'disable login, then check sessions, then drop');
  assert.ok(sql.indexOf('pg_shdepend') < nologin, 'dependencies reported first');
  assert.match(sql, /\\if :has_sessions\s+DO \$\$ BEGIN RAISE EXCEPTION/);
  assert.match(sql, /\\if :has_dependencies\s+DO \$\$ BEGIN RAISE EXCEPTION/);
  assert.match(sql, /\\if :has_members\s+DO \$\$ BEGIN RAISE EXCEPTION/);
  const recheck = sql.slice(begin, firstDrop);
  assert.match(recheck, /pg_stat_activity/);
  assert.match(recheck, /pg_shdepend/);
  assert.match(recheck, /\\if :still_safe/);
});

test('login re-creation script: only the two logins, groups untouched, refuses unsafe existing state', () => {
  const sql = sqlOf('rbac-test-logins-recreate.sql');
  assert.doesNotMatch(sql, /\bPASSWORD\b/i, 'no password is set or stored');
  assert.doesNotMatch(sql, /(?<!NO)\b(SUPERUSER|BYPASSRLS|CREATEDB|CREATEROLE|REPLICATION)\b/, 'only NO* attributes are set');
  assert.doesNotMatch(sql, /\b(GRANT|REVOKE)\b[^;]*\bON\b/i, 'no object privileges are granted or revoked');
  assert.doesNotMatch(sql, /\\c(onnect)?\b|awfishub_dev\b/, 'never switches database or names the dev database');
  assert.doesNotMatch(sql, /\b(ALTER|DROP) ROLE\b/, 'existing roles are never modified or removed');
  const created = Array.from(sql.matchAll(/CREATE ROLE (\w+)\s+(NO)?LOGIN\b/g)).map((m) => `${m[1]}:${m[2] ? 'nologin' : 'login'}`);
  assert.deepEqual(created.sort(), ['awfishub_t_app:login', 'awfishub_t_operator:login']);
  const grants = Array.from(sql.matchAll(/GRANT (\w+)\s+TO (\w+)\s+WITH ([^;]*);/g)).map((m) => `${m[1]}>${m[2]}:${m[3]}`);
  assert.deepEqual(grants.sort(), ['awfishub_app>awfishub_t_app:INHERIT TRUE, SET FALSE', 'awfishub_operator>awfishub_t_operator:INHERIT TRUE, SET FALSE']);
  for (const login of ['awfishub_t_app', 'awfishub_t_operator']) {
    assert.match(sql, new RegExp(`CREATE ROLE ${login}\\s+LOGIN[^;]*VALID UNTIL :'test_login_expiry';`));
  }
  assert.match(sql, /current_database\(\) = 'postgres'/);
  assert.match(sql, /pg_input_is_valid\(:'test_login_expiry', 'date'\)/);
  assert.match(sql, /\(:'test_login_expiry'\)::date <= current_date \+ 90/);
  assert.match(sql, /\\if :logins_absent\s+\\else\s+DO \$\$ BEGIN RAISE EXCEPTION/);
  assert.match(sql, /\\if :groups_ok\s+\\else\s+DO \$\$ BEGIN RAISE EXCEPTION/);
  assert.match(sql, /\\if :memberships_ok\s+\\else\s+DO \$\$ BEGIN RAISE EXCEPTION/);
  assert.match(sql, /\\if :dependencies_ok\s+\\else\s+DO \$\$ BEGIN RAISE EXCEPTION/);
  assert.match(sql, /d\.dbid IS DISTINCT FROM \(SELECT oid FROM pg_database WHERE datname = 'awfishub_migration_check'\)/,
    'group privileges anywhere but the disposable test database refuse re-creation');
  const begin = sql.indexOf('BEGIN;');
  const commit = sql.indexOf('COMMIT;');
  assert.ok(sql.indexOf('AS dependencies_ok') < begin, 'preconditions are checked before anything is created');
  for (const m of Array.from(sql.matchAll(/\b(CREATE ROLE|GRANT)\b/g))) {
    assert.ok((m.index ?? -1) > begin && (m.index ?? -1) < commit, `${m[1]} runs inside the transaction`);
  }
  assert.ok(sql.indexOf('AS topology_ok') > begin && sql.indexOf('AS topology_ok') < commit);
  assert.match(sql, /\\if :topology_ok\s+\\else\s+DO \$\$ BEGIN RAISE EXCEPTION/);
  assert.ok(sql.indexOf('\\if :topology_ok') > sql.indexOf('AS topology_ok') && sql.indexOf('\\if :topology_ok') < commit,
    'the final check raises before COMMIT');

  // every precondition is repeated inside the transaction (H0-DB review correction)
  const tx = sql.slice(begin, commit);
  const pre = sql.slice(0, begin);
  const both: [RegExp, string][] = [
    [/rolname IN \('awfishub_app', 'awfishub_rbac_system', 'awfishub_operator'\)\s+AND NOT rolcanlogin AND NOT \(rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls\)\) = 3/,
      'the three groups exist, NOLOGIN, no dangerous attributes'],
    [/m\.member IN \('awfishub_app'::regrole, 'awfishub_rbac_system'::regrole, 'awfishub_operator'::regrole\)\)/, 'groups are members of nothing'],
    [/m\.roleid = 'awfishub_rbac_system'::regrole\s+AND m\.member = \(:'owner_role'\)::regrole AND m\.set_option AND NOT m\.inherit_option AND NOT m\.admin_option/,
      'owner membership in the system role'],
    [/ARRAY\[\(:'owner_role'\)::regrole::text\]/, 'the owner is the only member of the system role'],
    [/d\.dbid IS DISTINCT FROM \(SELECT oid FROM pg_database WHERE datname = 'awfishub_migration_check'\)/, 'no group dependency outside the test database'],
    [/d\.deptype = 'o'/, 'app/operator own nothing (pg_shdepend ownership)'],
    [/pg_database/, 'database ownership'],
    [/pg_tablespace/, 'tablespace ownership'],
  ];
  for (const [re, what] of both) {
    assert.match(pre, re, `before the transaction: ${what}`);
    assert.match(tx, re, `inside the transaction: ${what}`);
  }
  assert.match(tx, /rolname = :'owner_role' AND rolcanlogin AND NOT rolsuper/, 'owner restrictions re-checked');
  assert.match(tx, /datdba IN \([^)]*'awfishub_t_app'::regrole, 'awfishub_t_operator'::regrole\)/, 'no database owned by the new logins');
  assert.match(tx, /spcowner IN \([^)]*'awfishub_t_app'::regrole, 'awfishub_t_operator'::regrole\)/, 'no tablespace owned by the new logins');
  assert.match(tx, /d\.refobjid IN \('awfishub_t_app'::regrole, 'awfishub_t_operator'::regrole\)\)/, 'new logins have no dependency anywhere');
  assert.match(tx, /= ARRAY\['awfishub_t_app'\]/, 'exact members of awfishub_app');
  assert.match(tx, /= ARRAY\['awfishub_t_operator'\]/, 'exact members of awfishub_operator');
  assert.match(tx, /rolvaliduntil = \(:'test_login_expiry'\)::date::timestamptz/, 'expiry re-checked');
  // the disposable test database must exist, checked before the transaction and again inside it
  const dbExists = /EXISTS \(SELECT 1 FROM pg_database WHERE datname = 'awfishub_migration_check' AND NOT datistemplate\)/;
  assert.match(pre, dbExists, 'test database existence checked before the transaction');
  assert.match(tx, dbExists, 'test database existence re-checked inside the transaction');
  assert.match(pre, /AS test_db_exists\s+\\gset\s+\\if :test_db_exists\s+\\else\s+DO \$\$ BEGIN RAISE EXCEPTION/);
  assert.match(tx, /AS test_db_still_exists\s+\\gset\s+\\if :test_db_still_exists\s+\\else\s+DO \$\$ BEGIN RAISE EXCEPTION/);
  assert.ok(pre.indexOf('AS test_db_exists') < pre.indexOf('AS dependencies_ok'), 'checked before the OID comparisons that depend on it');
  const stillIdx = sql.indexOf('\\if :test_db_still_exists');
  assert.ok(stillIdx > begin && stillIdx < commit, 'in-transaction existence check raises before COMMIT');
  // the original bootstrap still refuses existing names
  assert.match(sqlOf('rbac-test-roles.sql'), /\\if :any_role_exists\s+DO \$\$ BEGIN RAISE EXCEPTION/);
});

// ---------- 8.1l: run-scoped fixture ledger (offline: a recording fake executes nothing) ----------

test('8.1l ledger: run id from AWFISHUB_PG_TEST_RUN_ID is validated; codes are traceable to the run', async () => {
  const { pgTestRunId, PgFixtureLedger } = await import('./pg-test-harness');
  assert.equal(pgTestRunId({ AWFISHUB_PG_TEST_RUN_ID: 'run42ab' }), 'run42ab');
  for (const bad of ['', 'abc', 'UPPER1', 'has-dash', 'x'.repeat(13), "a'; drop"]) {
    assert.throws(() => pgTestRunId({ AWFISHUB_PG_TEST_RUN_ID: bad }), /AWFISHUB_PG_TEST_RUN_ID/);
  }
  assert.match(pgTestRunId({}), /^[a-f0-9]{8}$/);
  assert.equal(pgTestRunId({}), pgTestRunId({}), 'one id per process');
  const ledger = new PgFixtureLedger('suite-a', 'run42ab');
  assert.match(ledger.code('RBT-AL-'), /^RBT-AL-run42ab-[0-9a-f]{8}$/);
  assert.throws(() => new PgFixtureLedger('Bad Suite'), /suite name/);
});

type Call = { sql: string; values: unknown[] };
type RecorderOpts = {
  pending?: number; refs?: number; pendingThrows?: boolean; failOn?: RegExp;
  /** The department's isActive value as read under the lock (default: ACTIVE). */
  wasActive?: boolean;
};
/** A recording fake: executes nothing, answers the queries the ledger reads, and marks BEGIN / COMMIT / ROLLBACK. */
function recorder(opts: RecorderOpts = {}) {
  const calls: Call[] = [];
  const failure = () => Object.assign(new Error('boom: secret detail'), { code: 'P2010', meta: { code: '23514' } });
  const run = (sql: string, values: unknown[]) => {
    calls.push({ sql, values });
    if (opts.failOn?.test(sql)) throw failure();
  };
  type Fake = {
    $executeRawUnsafe: (sql: string, ...values: unknown[]) => Promise<number>;
    $queryRawUnsafe: (sql: string, ...values: unknown[]) => Promise<unknown[]>;
    $transaction: <T>(fn: (tx: Fake) => Promise<T>) => Promise<T>;
  };
  const db: Fake = {
    $executeRawUnsafe: async (sql: string, ...values: unknown[]) => {
      run(sql, values);
      return 1;
    },
    $queryRawUnsafe: async (sql: string, ...values: unknown[]) => {
      run(sql, values);
      if (/FOR UPDATE/.test(sql)) return [{ id: values[0], isActive: opts.wasActive ?? true }];
      if (/"departmentId" = \$1::uuid\)/.test(sql)) return [{ n: opts.refs ?? 0 }];
      if (/AS n$/.test(sql.trim())) {
        if (opts.pendingThrows) throw failure();
        return [{ n: opts.pending ?? 0 }];
      }
      return [{ a: 0, t: 0, e: 0, d: 0 }];
    },
    $transaction: async <T>(fn: (tx: Fake) => Promise<T>) => {
      calls.push({ sql: 'BEGIN', values: [] });
      try {
        const out = await fn(db);
        calls.push({ sql: 'COMMIT', values: [] });
        return out;
      } catch (err) {
        calls.push({ sql: 'ROLLBACK', values: [] });
        throw err;
      }
    },
  };
  return { calls, db };
}

const E1 = '11111111-1111-4111-8111-111111111111';
const D1 = '22222222-2222-4222-8222-222222222222';

test('8.1l ledger: cleanup touches exactly the recorded ids, deletes nothing but recorded departments, never uses a prefix', async () => {
  const { PgFixtureLedger } = await import('./pg-test-harness');
  const ledger = new PgFixtureLedger('suite-a', 'run42ab');
  const e1 = ledger.trackEmployee(E1);
  ledger.trackDepartment(D1);
  const r = recorder({ pending: 2 });
  const report = await ledger.cleanup(r.db as never);
  assert.deepEqual(report.failures, []);
  for (const c of r.calls) {
    assert.doesNotMatch(c.sql, /\bLIKE\b/, 'no prefix matching');
    if (/^\s*DELETE/.test(c.sql)) assert.match(c.sql, /^DELETE FROM public."Department" WHERE "id" = \$1::uuid$/);
    for (const v of c.values) if (Array.isArray(v)) for (const id of v) assert.ok(ledger.employees.includes(id) || ledger.departments.includes(id), 'only recorded ids');
  }
  assert.ok(report.cleanupFounder && ledger.employees.includes(report.cleanupFounder), 'the cleanup founder is recorded');
  assert.equal(ledger.employees.length, 2);
  assert.ok(ledger.employees.includes(e1));
  const order = r.calls.map((c) => c.sql.replace(/\s+/g, ' '));
  const idx = (re: RegExp) => order.findIndex((o) => re.test(o));
  assert.ok(idx(/UPDATE public."EmployeeRole" x SET "revokedAt" = now\(\), "revokedById" = \$2/) < idx(/"revokedById" = NULL/), 'non-protected before protected');
  assert.ok(idx(/"revokedById" = NULL/) < idx(/UPDATE public."Employee" SET "status"/), 'revocations before deactivation');
});

test('8.1l ledger: a failing step is recorded (code only, no message) and later steps still run', async () => {
  const { PgFixtureLedger, assertFixturesClean } = await import('./pg-test-harness');
  const ledger = new PgFixtureLedger('suite-b', 'run42ab');
  ledger.trackEmployee(E1);
  ledger.trackDepartment(D1);
  const r = recorder({ failOn: /AccountLinkToken" SET/, refs: 1 });
  const report = await ledger.cleanup(r.db as never);
  assert.deepEqual(report.failures, [{ step: 'revoke live link tokens', error: 'Error (23514)' }]);
  assert.equal(JSON.stringify(report).includes('secret'), false);
  assert.ok(r.calls.some((c) => /UPDATE public."Employee" SET "status"/.test(c.sql)), 'deactivation still ran');
  assert.equal(report.departmentsNewlyDeactivated, 1);
  assert.throws(() => assertFixturesClean(report), /fixture cleanup incomplete for suite-b run run42ab/);
  const clean = await new PgFixtureLedger('suite-c', 'run42ab').cleanup(recorder().db as never);
  assert.doesNotThrow(() => assertFixturesClean(clean));
});

// ---------- Repair A (offline): department deletion is guarded by a locked, fresh reference check ----------

test('8.1l repair A: a referenced department is never deleted; the row is locked before the count; referencing rows are not written', async () => {
  const { PgFixtureLedger, assertFixturesClean } = await import('./pg-test-harness');
  const ledger = new PgFixtureLedger('suite-dept', 'run42ab');
  ledger.trackDepartment(D1);
  const r = recorder({ refs: 3 });
  const report = await ledger.cleanup(r.db as never);
  assert.deepEqual(report.failures, []);
  assert.equal(report.departmentsDeleted, 0);
  assert.equal(report.departmentsNewlyDeactivated, 1);
  assert.doesNotThrow(() => assertFixturesClean(report));
  assert.equal(r.calls.some((c) => /DELETE FROM/.test(c.sql)), false, 'no delete when referenced');
  const begin = r.calls.findIndex((c) => c.sql === 'BEGIN');
  const commit = r.calls.findIndex((c) => c.sql === 'COMMIT');
  const lock = r.calls.findIndex((c) => /FOR UPDATE/.test(c.sql));
  const count = r.calls.findIndex((c) => /"Task" WHERE "departmentId"/.test(c.sql));
  assert.ok(begin >= 0 && begin < lock && lock < count && count < commit, 'lock, then count, inside one transaction');
  assert.equal(r.calls.some((c) => /UPDATE public\."(Employee|Task|SalesTarget)"/.test(c.sql)), false, 'referencing rows untouched');
  assert.equal(r.calls.some((c) => /SET "departmentId"/.test(c.sql)), false);
  const retain = r.calls.find((c) => /UPDATE public."Department" SET "isActive" = false/.test(c.sql));
  assert.ok(retain && /"headOfDepartmentId" = NULL/.test(retain.sql), 'retained department is deactivated and its head cleared');
});

test('8.1l repair A: an unreferenced department is deleted inside the locked transaction', async () => {
  const { PgFixtureLedger } = await import('./pg-test-harness');
  const ledger = new PgFixtureLedger('suite-dept2', 'run42ab');
  ledger.trackDepartment(D1);
  const r = recorder({ refs: 0 });
  const report = await ledger.cleanup(r.db as never);
  assert.equal(report.departmentsDeleted, 1);
  assert.equal(report.departmentsNewlyDeactivated, 0);
  const del = r.calls.findIndex((c) => /^DELETE FROM public."Department"/.test(c.sql));
  assert.ok(del > r.calls.findIndex((c) => /FOR UPDATE/.test(c.sql)), 'the delete follows the lock');
});

// ---------- Repair C (offline): the cleanup Founder lives and dies inside one transaction ----------

test('8.1l repair C: the cleanup Founder is created, used and retired inside the same transaction, and committed together', async () => {
  const { PgFixtureLedger } = await import('./pg-test-harness');
  const ledger = new PgFixtureLedger('suite-f', 'run42ab');
  ledger.trackEmployee(E1);
  const r = recorder({ pending: 1 });
  const report = await ledger.cleanup(r.db as never);
  assert.deepEqual(report.failures, []);
  const begin = r.calls.findIndex((c) => c.sql === 'BEGIN');
  const commit = r.calls.findIndex((c) => c.sql === 'COMMIT');
  const created = r.calls.findIndex((c) => /INSERT INTO public."Employee"/.test(c.sql));
  const retired = r.calls.findIndex((c) => /UPDATE public."Employee" SET "status" = 'INACTIVE', "authUserId" = NULL WHERE "id" = \$1::uuid/.test(c.sql));
  assert.ok(begin < created && created < retired && retired < commit, 'create, use and retire inside one transaction');
  assert.equal(report.cleanupFounder, r.calls[created].values[0], 'the report names the exact founder id');
  assert.ok(r.calls.every((c) => !/^\s*INSERT INTO public."Employee"/.test(c.sql) || c.values[0] === report.cleanupFounder));
});

test('8.1l repair C: a fault inside the Founder transaction rolls the whole founder lifecycle back and is reported', async () => {
  const { PgFixtureLedger, assertFixturesClean } = await import('./pg-test-harness');
  const ledger = new PgFixtureLedger('suite-f2', 'run42ab');
  ledger.trackEmployee(E1);
  const r = recorder({ pending: 1 });
  const report = await ledger.cleanup(r.db as never, {
    checkpoint: async (point) => { if (point === 'mid-assignment-revocation') throw new Error('simulated abort'); },
  });
  assert.deepEqual(report.failures, [{ step: 'revoke non-protected rows through the cleanup founder', error: 'Error' }]);
  assert.ok(r.calls.some((c) => c.sql === 'ROLLBACK'), 'the founder transaction is rolled back');
  assert.equal(r.calls.some((c) => c.sql === 'COMMIT'), false, 'nothing from the founder transaction is committed');
  assert.throws(() => assertFixturesClean(report));
});

// ---------- Repair E (offline): a failed pending-count is reported, never a clean result ----------

test('8.1l repair E: when the pending-count query fails, the report carries the failure and is not clean', async () => {
  const { PgFixtureLedger, assertFixturesClean } = await import('./pg-test-harness');
  const ledger = new PgFixtureLedger('suite-e', 'run42ab');
  ledger.trackEmployee(E1);
  const report = await ledger.cleanup(recorder({ pendingThrows: true }).db as never);
  assert.deepEqual(report.failures[0], { step: 'count pending assignments', error: 'Error (23514)' });
  assert.throws(() => assertFixturesClean(report), /fixture cleanup incomplete/);
});

// ---------- Repair D (offline): a registered id whose INSERT never succeeded is tolerated ----------

test('8.1l repair D: a registered employee id with no row is tolerated by cleanup and does not make the report unclean', async () => {
  const { PgFixtureLedger, assertFixturesClean } = await import('./pg-test-harness');
  const ledger = new PgFixtureLedger('suite-d', 'run42ab');
  ledger.trackEmployee(E1);
  const report = await ledger.cleanup(recorder({ pending: 0 }).db as never);
  assert.deepEqual(report.failures, []);
  assert.doesNotThrow(() => assertFixturesClean(report));
});

const D2 = '33333333-3333-4333-8333-333333333333';
// ---------- Correction 2 (offline): department counters are exact transitions for this ledger ----------

test('8.1l counters: an ACTIVE referenced department is retained (+1) and newly deactivated (+1)', async () => {
  const { PgFixtureLedger } = await import('./pg-test-harness');
  const ledger = new PgFixtureLedger('suite-cnt1', 'run42ab');
  ledger.trackDepartment(D1);
  const report = await ledger.cleanup(recorder({ refs: 2, wasActive: true }).db as never);
  assert.equal(report.departmentsRetained, 1);
  assert.equal(report.departmentsNewlyDeactivated, 1);
  assert.equal(report.departmentsDeleted, 0);
});

test('8.1l counters: an already-inactive referenced department is retained (+1) but not newly deactivated (+0)', async () => {
  const { PgFixtureLedger } = await import('./pg-test-harness');
  const ledger = new PgFixtureLedger('suite-cnt2', 'run42ab');
  ledger.trackDepartment(D1);
  const report = await ledger.cleanup(recorder({ refs: 2, wasActive: false }).db as never);
  assert.equal(report.departmentsRetained, 1);
  assert.equal(report.departmentsNewlyDeactivated, 0);
  assert.equal(report.departmentsDeleted, 0);
});

test('8.1l counters: an unreferenced department is deleted (+1 deleted) and is not counted as retained', async () => {
  const { PgFixtureLedger } = await import('./pg-test-harness');
  const ledger = new PgFixtureLedger('suite-cnt3', 'run42ab');
  ledger.trackDepartment(D1);
  const report = await ledger.cleanup(recorder({ refs: 0 }).db as never);
  assert.equal(report.departmentsDeleted, 1);
  assert.equal(report.departmentsRetained, 0);
  assert.equal(report.departmentsNewlyDeactivated, 0);
});

test('8.1l counters: another ledger\'s department is never counted, and never locked, updated or deleted by this ledger', async () => {
  const { PgFixtureLedger } = await import('./pg-test-harness');
  const mine = new PgFixtureLedger('suite-cnt4', 'run42ab');
  const theirs = new PgFixtureLedger('suite-cnt5', 'run42ab');
  mine.trackDepartment(D1);
  theirs.trackDepartment(D2);
  const r = recorder({ refs: 2, wasActive: true });
  const report = await mine.cleanup(r.db as never);
  assert.equal(report.departmentsRetained, 1);
  assert.equal(report.departmentsNewlyDeactivated, 1);
  assert.equal(r.calls.some((c) => c.values.includes(D2)), false, 'the other ledger\'s department is never touched');
});

test('8.1l counters: a repeated cleanup of the same ledger does not inflate the newly-deactivated count', async () => {
  const { PgFixtureLedger } = await import('./pg-test-harness');
  const ledger = new PgFixtureLedger('suite-cnt6', 'run42ab');
  ledger.trackDepartment(D1);
  const first = await ledger.cleanup(recorder({ refs: 1, wasActive: true }).db as never);
  const second = await ledger.cleanup(recorder({ refs: 1, wasActive: false }).db as never);
  assert.equal(first.departmentsNewlyDeactivated, 1);
  assert.equal(second.departmentsRetained, 1, 'still retained');
  assert.equal(second.departmentsNewlyDeactivated, 0, 'the re-sweep is not a new deactivation');
  assert.equal(first.departmentsNewlyDeactivated + second.departmentsNewlyDeactivated, 1);
});
