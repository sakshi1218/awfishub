// Run: node --import tsx --test src/lib/auth-core.test.ts
// Fully offline: Supabase and Prisma are replaced by injected fakes. No network, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  AUTH_EMPLOYEE_SELECT,
  AUTH_ERRORS,
  resolveAuthenticatedEmployee,
  type AuthDeps,
  type AuthEmployee,
} from './auth-core';
import { getSupabasePublicConfig, isPrivilegedSupabaseKey } from './supabase/config';

const AUTH_ID = '6f1c2b8e-4d3a-4f5e-9a7b-1c2d3e4f5a6b';
const OTHER_AUTH_ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

const employee: AuthEmployee = {
  id: '11111111-2222-4333-8444-555555555555',
  employeeId: 'EMP-001',
  name: 'Test Employee',
  designation: 'Engineer',
  role: 'EMPLOYEE',
  status: 'ACTIVE',
  departmentId: null,
};

const lookups: string[] = [];
const directory = new Map<string, AuthEmployee>([[AUTH_ID, employee]]);
const findByAuthUserId = async (authUserId: string) => {
  lookups.push(authUserId);
  return directory.get(authUserId) ?? null;
};

const deps = (getVerifiedUser: AuthDeps['getVerifiedUser'], find = findByAuthUserId): AuthDeps => ({
  getVerifiedUser,
  findEmployeeByAuthUserId: find,
});

const userResult = (id: string, email = 'test.employee@example.com') =>
  async () => ({ user: { id, email }, error: null });

test('missing Supabase configuration fails closed (503) without touching the database', async () => {
  lookups.length = 0;
  const r = await resolveAuthenticatedEmployee(deps(null));
  assert.deepEqual(r, { ok: false, status: 503, error: 'Authentication is temporarily unavailable.' });
  assert.equal(lookups.length, 0);
});

test('no session returns 401', async () => {
  const r = await resolveAuthenticatedEmployee(
    deps(async () => ({ user: null, error: { name: 'AuthSessionMissingError', status: 400 } })),
  );
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.status, 401);
});

test('no user and no error returns 401', async () => {
  const r = await resolveAuthenticatedEmployee(deps(async () => ({ user: null, error: null })));
  assert.equal(!r.ok && r.status, 401);
});

test('invalid or expired session (Auth API 401/403) is rejected with 401', async () => {
  for (const status of [401, 403]) {
    const r = await resolveAuthenticatedEmployee(
      deps(async () => ({ user: null, error: { name: 'AuthApiError', status } })),
    );
    assert.equal(!r.ok && r.status, 401);
  }
});

test('a user id that is not a UUID is rejected before any database lookup', async () => {
  lookups.length = 0;
  const r = await resolveAuthenticatedEmployee(deps(userResult('not-a-uuid')));
  assert.equal(!r.ok && r.status, 401);
  assert.equal(lookups.length, 0);
});

test('Auth server unreachable or throwing fails closed with 503', async () => {
  const retryable = await resolveAuthenticatedEmployee(
    deps(async () => ({ user: null, error: { name: 'AuthRetryableFetchError', status: 0 } })),
  );
  assert.equal(!retryable.ok && retryable.status, 503);
  const thrown = await resolveAuthenticatedEmployee(deps(async () => { throw new Error('boom'); }));
  assert.equal(!thrown.ok && thrown.status, 503);
});

test('authenticated user without an Employee mapping is rejected with 403', async () => {
  const r = await resolveAuthenticatedEmployee(deps(userResult(OTHER_AUTH_ID)));
  assert.deepEqual(r, { ok: false, status: 403, error: 'Your account is not linked to an active employee profile.' });
});

test('inactive employee is rejected with 403', async () => {
  const inactive = async () => ({ ...employee, status: 'INACTIVE' });
  const r = await resolveAuthenticatedEmployee(deps(userResult(AUTH_ID), inactive));
  assert.equal(!r.ok && r.status, 403);
});

test('database error during mapping lookup fails closed with 503', async () => {
  const r = await resolveAuthenticatedEmployee(
    deps(userResult(AUTH_ID), async () => { throw new Error('db down'); }),
  );
  assert.equal(!r.ok && r.status, 503);
});

// Regression (6J-3): a Prisma client that cannot initialize (e.g. a stale non-PostgreSQL
// DATABASE_URL) throws without an error code. It must fail closed as 503, never as 401/403.
test('Prisma initialization failure (no error code) fails closed with 503, not 401/403', async () => {
  class PrismaClientInitializationError extends Error {
    errorCode = undefined;
  }
  const r = await resolveAuthenticatedEmployee(
    deps(userResult(AUTH_ID), async () => { throw new PrismaClientInitializationError('init failed'); }),
  );
  assert.deepEqual(r, { ok: false, status: 503, error: AUTH_ERRORS.unavailable });
});

test('Supabase 5xx is a service error (503); 4xx is an invalid session (401)', async () => {
  const withStatus = (status: number) =>
    resolveAuthenticatedEmployee(deps(async () => ({ user: null, error: { name: 'AuthApiError', status } })));
  for (const status of [500, 502, 503, 504]) assert.equal(((await withStatus(status)) as { status: number }).status, 503, String(status));
  for (const status of [400, 401, 403]) assert.equal(((await withStatus(status)) as { status: number }).status, 401, String(status));
});

test('valid mapping returns the correct employee, looked up by auth user id only', async () => {
  lookups.length = 0;
  const r = await resolveAuthenticatedEmployee(deps(userResult(AUTH_ID)));
  assert.deepEqual(r, { ok: true, user: { id: AUTH_ID }, employee });
  assert.deepEqual(lookups, [AUTH_ID]);
});

test('email is never used as a fallback identity', async () => {
  lookups.length = 0;
  // The session email matches nothing by id; an email-based fallback would be a lookup by email.
  const r = await resolveAuthenticatedEmployee(deps(userResult(OTHER_AUTH_ID, 'test.employee@example.com')));
  assert.equal(!r.ok && r.status, 403);
  assert.deepEqual(lookups, [OTHER_AUTH_ID]);
  // The success result carries no email, and the employee select excludes email and contact data.
  assert.ok(!('email' in AUTH_EMPLOYEE_SELECT));
  assert.ok(!('phone' in AUTH_EMPLOYEE_SELECT));
  // Static check: the production wiring queries Employee by authUserId and never by email.
  const authSource = readFileSync(path.join(__dirname, 'auth.ts'), 'utf8');
  assert.match(authSource, /where:\s*\{\s*authUserId\s*\}/);
  assert.doesNotMatch(authSource, /email/i);
});

test('Supabase config: missing values fail closed', () => {
  assert.equal(getSupabasePublicConfig({}), null);
  assert.equal(getSupabasePublicConfig({ NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co' }), null);
  assert.equal(getSupabasePublicConfig({ NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_x' }), null);
});

test('Supabase config: invalid or insecure URL fails closed', () => {
  const key = 'sb_publishable_example';
  assert.equal(getSupabasePublicConfig({ NEXT_PUBLIC_SUPABASE_URL: 'not a url', NEXT_PUBLIC_SUPABASE_ANON_KEY: key }), null);
  assert.equal(getSupabasePublicConfig({ NEXT_PUBLIC_SUPABASE_URL: 'http://x.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: key }), null);
  assert.deepEqual(
    getSupabasePublicConfig({ NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: key }),
    { url: 'https://x.supabase.co', anonKey: key },
  );
  assert.ok(getSupabasePublicConfig({ NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321', NEXT_PUBLIC_SUPABASE_ANON_KEY: key }));
});

test('service-role / secret keys are refused; only public keys are needed', () => {
  const jwt = (role: string) =>
    ['e30', Buffer.from(JSON.stringify({ role })).toString('base64url'), 'sig'].join('.');
  assert.equal(isPrivilegedSupabaseKey('sb_secret_example'), true);
  assert.equal(isPrivilegedSupabaseKey(jwt('service_role')), true);
  assert.equal(isPrivilegedSupabaseKey(jwt('anon')), false);
  assert.equal(isPrivilegedSupabaseKey('sb_publishable_example'), false);
  const url = 'https://x.supabase.co';
  assert.equal(getSupabasePublicConfig({ NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: jwt('service_role') }), null);
  assert.equal(getSupabasePublicConfig({ NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_secret_x' }), null);
  // No source file in the auth foundation reads a service-role variable.
  for (const file of ['auth.ts', 'auth-core.ts', 'supabase/config.ts', 'supabase/server.ts']) {
    assert.doesNotMatch(readFileSync(path.join(__dirname, file), 'utf8'), /SERVICE_ROLE|SUPABASE_SECRET/);
  }
});

test('no legacy Founder gate: the auth layer exports no Employee.role check, and its sources never compare role to FOUNDER', async () => {
  // The removed requireFounderRole/requireFounder/resolveCurrentFounder trusted Employee.role. Founder authorization is
  // RBAC-only (rbac_is_founder + authz-core); identity resolution itself never looks at the role.
  const core = await import('./auth-core');
  for (const name of ['requireFounderRole', 'requireFounder', 'resolveCurrentFounder']) assert.equal(name in core, false, name);
  assert.equal('founderOnly' in AUTH_ERRORS, false);
  const strip = (s: string) => s.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const file of ['auth.ts', 'auth-core.ts']) {
    const src = strip(readFileSync(path.join(__dirname, file), 'utf8'));
    assert.doesNotMatch(src, /requireFounderRole|requireFounder\b|resolveCurrentFounder/, file);
    assert.doesNotMatch(src, /\.role\s*[!=]==?\s*['"]FOUNDER['"]|['"]FOUNDER['"]\s*[!=]==?\s*\w+\.role/, file);
  }
  const resolved = await resolveAuthenticatedEmployee({
    getVerifiedUser: async () => ({ user: { id: AUTH_ID }, error: null }),
    findEmployeeByAuthUserId: async () => ({ ...employee, role: 'FOUNDER' }),
  });
  assert.ok(resolved.ok, 'a legacy FOUNDER role neither blocks nor elevates identity resolution');
});
