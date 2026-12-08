// Run: node --import tsx --test src/lib/bootstrap-founder.test.ts
// Offline: the database lookups and token issuing are injected fakes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { checkLocalDatabase, parseBootstrapArgs, runBootstrap, type BootstrapDeps } from './bootstrap-founder';
import type { IssueResult } from './account-linking';

const AUTH_ID = randomUUID();
const FOUNDER = { id: randomUUID(), employeeId: 'ML-F01', name: 'Founder Name', role: 'FOUNDER' };
const LOCAL = 'postgresql://user:secret-pw@localhost:5432/awfishub_dev?schema=public';
const TOKEN = `awl_${'B'.repeat(43)}`;

function harness(overrides: Partial<BootstrapDeps> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const lookups: unknown[] = [];
  const issued: unknown[] = [];
  const deps: BootstrapDeps = {
    env: { DATABASE_URL: LOCAL, DIRECT_URL: LOCAL },
    findEmployee: async (ref) => {
      lookups.push(ref);
      return FOUNDER;
    },
    issueBootstrap: async (input): Promise<IssueResult> => {
      issued.push(input);
      return { ok: true, token: TOKEN, tokenId: randomUUID(), expiresAt: new Date('2026-12-04T12:30:00.000Z') };
    },
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    ...overrides,
  };
  return { deps, out, err, lookups, issued };
}

test('args: employee code or uuid plus a UUID Auth user id; strict flags', () => {
  assert.deepEqual(parseBootstrapArgs(['--employee', 'ML-F01', '--auth-user-id', AUTH_ID.toUpperCase()]), {
    ok: true,
    args: { employee: 'ML-F01', authUserId: AUTH_ID, appUrl: 'http://localhost:3000' },
  });
  const custom = parseBootstrapArgs(['--employee', 'ML-F01', '--auth-user-id', AUTH_ID, '--app-url', 'https://hub.example.com/some/path']);
  assert.ok(custom.ok && custom.args.appUrl === 'https://hub.example.com');
  for (const argv of [
    [],
    ['--employee', 'ML-F01'],
    ['--employee', 'ML-F01', '--auth-user-id', 'not-a-uuid'],
    ['--employee', '--auth-user-id', AUTH_ID],
    ['--employee', 'ML-F01', '--auth-user-id', AUTH_ID, '--force'],
    ['--employee', 'ML-F01', '--employee', 'ML-F02', '--auth-user-id', AUTH_ID],
    ['--employee', 'ML-F01', '--auth-user-id', AUTH_ID, '--app-url', 'javascript:alert(1)'],
  ]) {
    assert.equal(parseBootstrapArgs(argv).ok, false, argv.join(' '));
  }
});

test('local guard: only databases on this machine; never production', () => {
  assert.deepEqual(checkLocalDatabase({ DATABASE_URL: LOCAL }), { ok: true });
  assert.deepEqual(checkLocalDatabase({ DATABASE_URL: 'postgres://u:p@127.0.0.1/db', DIRECT_URL: 'postgresql://u:p@[::1]:5432/db' }), { ok: true });
  for (const env of [
    {},
    { DATABASE_URL: 'not a url' },
    { DATABASE_URL: 'mysql://u:p@localhost/db' },
    { DATABASE_URL: 'postgresql://u:p@db.abcdefgh.supabase.co:5432/postgres' },
    { DATABASE_URL: 'postgresql://u:p@aws-0-eu-west-1.pooler.supabase.com:6543/postgres' },
    { DATABASE_URL: 'postgresql://u:p@10.0.0.5:5432/db' },
    { DATABASE_URL: LOCAL, DIRECT_URL: 'postgresql://u:p@db.example.com:5432/db' },
    { DATABASE_URL: LOCAL, NODE_ENV: 'production' },
  ]) {
    const result = checkLocalDatabase(env);
    assert.equal(result.ok, false, JSON.stringify(env));
    assert.ok(!result.ok && !result.error.includes('secret') && !result.error.includes('u:p'), 'URL never echoed');
  }
});

test('run: refuses a remote database before any lookup or token is issued', async () => {
  const h = harness({ env: { DATABASE_URL: 'postgresql://u:secret@db.x.supabase.co:5432/postgres' } });
  assert.equal(await runBootstrap(['--employee', 'ML-F01', '--auth-user-id', AUTH_ID], h.deps), 3);
  assert.equal(h.lookups.length + h.issued.length, 0);
  assert.equal(h.out.length, 0);
  assert.ok(!h.err.join('\n').includes('secret'));
});

test('run: issues a BOOTSTRAP token bound to the Auth user and prints the fragment link once', async () => {
  const h = harness();
  assert.equal(await runBootstrap(['--employee', 'ML-F01', '--auth-user-id', AUTH_ID], h.deps), 0);
  assert.deepEqual(h.lookups, [{ employeeId: 'ML-F01' }]);
  assert.deepEqual(h.issued, [{ employeeId: FOUNDER.id, expectedAuthUserId: AUTH_ID }]);
  const printed = h.out.join('\n');
  assert.equal(printed.split(TOKEN).length - 1, 1, 'token printed exactly once');
  assert.ok(printed.includes(`http://localhost:3000/link#token=${TOKEN}`));
  assert.equal(h.err.length, 0);

  const byUuid = harness();
  await runBootstrap(['--employee', FOUNDER.id, '--auth-user-id', AUTH_ID], byUuid.deps);
  assert.deepEqual(byUuid.lookups, [{ id: FOUNDER.id }]);
});

test('run: unknown employee and core refusals print a message, never a token', async () => {
  const missing = harness({ findEmployee: async () => null });
  assert.equal(await runBootstrap(['--employee', 'ML-X99', '--auth-user-id', AUTH_ID], missing.deps), 4);
  for (const code of ['BOOTSTRAP_COMPLETED', 'NOT_FOUNDER', 'ALREADY_LINKED', 'AUTH_USER_ALREADY_LINKED'] as const) {
    const h = harness({ issueBootstrap: async () => ({ ok: false, code }) });
    assert.equal(await runBootstrap(['--employee', 'ML-F01', '--auth-user-id', AUTH_ID], h.deps), 5);
    assert.equal(h.out.length, 0);
    assert.equal(h.err.length, 1);
  }
  const bad = harness();
  assert.equal(await runBootstrap(['--employee', 'ML-F01'], bad.deps), 2);
  assert.equal(bad.lookups.length, 0);
});
