// Run: node --import tsx --test src/lib/seed-guard.test.ts
// Phase A: the prisma/seed.ts target guard fails closed. Offline: pure functions, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { checkSeedOptIn, checkSeedTarget, resolveSeedTarget } from './seed-guard';

const LOCAL = 'postgresql://awfishub_dev:pw@localhost:5432/awfishub_dev?schema=public';
const ok = (env: Parameters<typeof checkSeedTarget>[0]) => checkSeedTarget({ ALLOW_LOCAL_SEED: '1', ...env });
const refused = (env: Parameters<typeof checkSeedTarget>[0], why: RegExp) => {
  const r = ok(env);
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.reason, why);
    assert.doesNotMatch(r.reason, /pw|postgres(ql)?:\/\//); // never echoes the URL or credentials
  }
};

test('local URL with explicit opt-in is accepted', () => {
  for (const url of [LOCAL, 'postgres://awfishub_dev:pw@127.0.0.1/awfishub_dev', 'postgresql://awfishub_dev:pw@[::1]:5432/awfishub_dev']) {
    const r = ok({ DATABASE_URL: url });
    assert.equal(r.ok, true, url.replace(/:pw@/, ':***@'));
  }
});

test('no opt-in, or any other opt-in value, is refused', () => {
  for (const v of [undefined, '', '0', 'true', 'yes', '1 ']) {
    assert.equal(checkSeedTarget({ ALLOW_LOCAL_SEED: v, DATABASE_URL: LOCAL }).ok, false);
    assert.equal(checkSeedOptIn({ ALLOW_LOCAL_SEED: v }).ok, false);
  }
});

test('NODE_ENV=production is refused even with opt-in', () => {
  refused({ NODE_ENV: 'production', DATABASE_URL: LOCAL }, /production/);
});

test('Supabase direct and pooler URLs are refused', () => {
  refused({ DATABASE_URL: 'postgresql://postgres:pw@db.abcdefghijklmnopqrst.supabase.co:5432/postgres' }, /hosted/);
  refused({ DATABASE_URL: 'postgresql://awfishub_runtime.abcdefghijklmnopqrst:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true' }, /hosted/);
  refused({ DATABASE_URL: 'postgresql://u:pw@some-pooler.example.com:6543/awfishub_dev' }, /hosted/);
});

test('missing and malformed URLs are refused', () => {
  refused({}, /not set/);
  refused({ DATABASE_URL: '' }, /not set/);
  refused({ DATABASE_URL: 'not a url' }, /not a valid URL/);
  refused({ DATABASE_URL: 'mysql://awfishub_dev:pw@localhost:5432/awfishub_dev' }, /not a PostgreSQL URL/);
});

test('ambiguous or unexpected targets are refused', () => {
  refused({ DATABASE_URL: 'postgresql://awfishub_dev:pw@db.example.com:5432/awfishub_dev' }, /not localhost/);
  refused({ DATABASE_URL: 'postgresql://awfishub_dev:pw@localhost.example.com/awfishub_dev' }, /not localhost/);
  refused({ DATABASE_URL: 'postgresql://awfishub_dev:pw@0.0.0.0/awfishub_dev' }, /not localhost/);
  refused({ DATABASE_URL: 'postgresql://awfishub_dev:pw@localhost:6543/awfishub_dev' }, /port/);
  refused({ DATABASE_URL: 'postgresql://awfishub_dev:pw@localhost/postgres' }, /database/);
  refused({ DATABASE_URL: 'postgresql://postgres:pw@localhost/awfishub_dev' }, /user/);
  refused({ DATABASE_URL: `${LOCAL}&host=db.example.com` }, /query parameter/);
  refused({ DATABASE_URL: 'postgresql://awfishub_dev:pw@localhost/awfishub_dev?sslmode=disable' }, /query parameter/);
  refused({ DATABASE_URL: `${LOCAL}#x` }, /fragment/);
});

test('malformed percent-encoding in the login is a plain refusal, not an exception', () => {
  refused({ DATABASE_URL: 'postgresql://awfishub%E0%A4%A:pw@localhost/awfishub_dev' }, /percent-encoding/);
});

// A-1: behaviour of the ordered decision. The loader simulates process.loadEnvFile (it fills only unset keys).
const loaderOf = (env: Record<string, string | undefined>, fileValues: Record<string, string>) => {
  let calls = 0;
  const load = () => {
    calls += 1;
    for (const [k, v] of Object.entries(fileValues)) if (env[k] === undefined) env[k] = v;
  };
  return { load, calls: () => calls };
};

test('A-1: an environment file cannot supply the opt-in, and is not even loaded without it', () => {
  const env: Record<string, string | undefined> = {};
  const loader = loaderOf(env, { ALLOW_LOCAL_SEED: '1', DATABASE_URL: LOCAL });
  const r = resolveSeedTarget(env, loader.load);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /ALLOW_LOCAL_SEED=1/);
  assert.equal(loader.calls(), 0);
  assert.equal(env.ALLOW_LOCAL_SEED, undefined);
});

test('A-1: the production check is repeated after the environment file is loaded', () => {
  const env: Record<string, string | undefined> = { ALLOW_LOCAL_SEED: '1' };
  const loader = loaderOf(env, { NODE_ENV: 'production', DATABASE_URL: LOCAL });
  const r = resolveSeedTarget(env, loader.load);
  assert.equal(loader.calls(), 1);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, /production/);
});

test('A-1: a shell opt-in plus a local URL from the file is accepted, and every target rule still applies', () => {
  const env: Record<string, string | undefined> = { ALLOW_LOCAL_SEED: '1' };
  const good = resolveSeedTarget(env, loaderOf(env, { DATABASE_URL: LOCAL }).load);
  assert.equal(good.ok, true);
  if (good.ok) assert.equal(good.url, LOCAL);
  const env2: Record<string, string | undefined> = { ALLOW_LOCAL_SEED: '1' };
  const bad = resolveSeedTarget(env2, loaderOf(env2, { DATABASE_URL: 'postgresql://awfishub_dev:pw@db.x.supabase.co:5432/awfishub_dev' }).load);
  assert.equal(bad.ok, false);
});

test('prisma/seed.ts decides through resolveSeedTarget before creating the Prisma client', () => {
  const src = readFileSync(path.join(__dirname, '..', '..', 'prisma', 'seed.ts'), 'utf8');
  const decide = src.indexOf('resolveSeedTarget(process.env');
  const client = src.indexOf('new PrismaClient({ datasourceUrl: resolveLocalSeedUrl() })');
  assert.ok(decide > 0 && client > decide);
  assert.doesNotMatch(src, /checkSeedTarget\(|checkSeedOptIn\(/); // no second, divergent decision path
  assert.doesNotMatch(src, /deleteMany|\$executeRaw(Unsafe)?\(\s*['`"]\s*(TRUNCATE|DELETE)/i);
});
