// Run: node --import tsx --test src/lib/demo-environment.test.ts
// Phase 8.3 G5 (offline): demo identities act only where the DATABASE is marked development; every doubt fails closed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { demoIdentityAllowed, DEVELOPMENT_SQL, hasDemoCode, hasDemoEmail, isDemoIdentity, loadIsDevelopment } from './demo-identity';
import { AUTH_ERRORS, resolveAuthenticatedEmployee, type AuthDeps, type AuthEmployee } from './auth-core';
import { loadActorContext, type RawActorData } from './authz-core';
import { tdsAccessLevel } from './tds-authz';
import { issueLinkToken, redeemLinkToken } from './account-linking';
import { createFakeDb } from './account-linking.fake';

// ---------- markers ----------

test('markers: demo markers stay restricted except the exact Pooja founder employee identity', () => {
  assert.equal(hasDemoCode('DEMO-F01'), true);
  assert.equal(hasDemoCode('demo-e01'), true);
  assert.equal(hasDemoCode('ML-F01'), false);
  assert.equal(hasDemoCode(undefined), false);
  assert.equal(hasDemoEmail('Founder@AWFISHUB.test'), true);
  assert.equal(hasDemoEmail('founder@awfishub.test.example.com'), false);
  assert.equal(hasDemoEmail('founder@awfishub.com'), false);
  assert.equal(isDemoIdentity({ employeeId: 'DEMO-F01', email: 'x@mindlyft.example' }), true, 'mixed counts as demo');
  assert.equal(isDemoIdentity({ employeeId: 'ML-E07', email: 'x@awfishub.test' }), true, 'mixed counts as demo');
  assert.equal(isDemoIdentity({ employeeId: 'ML-F01', email: 'founder@awfishub.test' }), false, 'approved real founder identity');
  assert.equal(isDemoIdentity({ employeeId: 'DEMO-F01', email: 'founder@awfishub.test' }), true, 'demo employee code remains authoritative');
  assert.equal(isDemoIdentity({ employeeId: 'ML-F02', email: 'founder@awfishub.test' }), true, 'exception is tied to Pooja employee code');
  assert.equal(isDemoIdentity({ employeeId: 'ML-E07', email: 'ravi@mindlyft.example' }), false);
});

test('decision: non-demo always allowed; DEMO-* identities require development; test-domain-only identities remain denied', () => {
  const demo = { employeeId: 'DEMO-F01', email: 'founder@awfishub.test' };
  assert.equal(demoIdentityAllowed({ employeeId: 'ML-F01', email: 'f@mindlyft.example' }, false), true);
  assert.equal(demoIdentityAllowed(demo, true), true);
  for (const dev of [false, undefined, null, 'true', 1, {}]) assert.equal(demoIdentityAllowed(demo, dev), false, String(dev));
  assert.equal(demoIdentityAllowed({ employeeId: 'DEMO-F01', email: 'f@mindlyft.example' }, true), true, 'a Founder-corrected DEMO email remains development-only');
  assert.equal(demoIdentityAllowed({ employeeId: 'ML-F09', email: 'f@awfishub.test' }, true), false, 'test email without code');
  assert.equal(demoIdentityAllowed({ employeeId: 'ML-F01', email: 'founder@awfishub.test' }, false), true, 'real founder identity works outside development');
});

test('loadIsDevelopment: only exactly one row with development === true; errors and odd values fail closed', async () => {
  const db = (result: unknown, fail = false) => ({
    $queryRawUnsafe: async <T>(sql: string): Promise<T> => {
      assert.equal(sql, DEVELOPMENT_SQL);
      if (fail) throw new Error('function public.awfishub_is_development() does not exist');
      return result as T;
    },
  });
  assert.equal(await loadIsDevelopment(db([{ development: true }])), true);
  assert.equal(await loadIsDevelopment(db([{ development: false }])), false);
  assert.equal(await loadIsDevelopment(db([{ development: 'true' }])), false);
  assert.equal(await loadIsDevelopment(db([])), false);
  assert.equal(await loadIsDevelopment(db([{ development: true }, { development: true }])), false);
  assert.equal(await loadIsDevelopment(db(null)), false);
  assert.equal(await loadIsDevelopment(db(undefined, true)), false, 'missing function (before the G5 migration)');
});

// ---------- identity resolution (every API route) ----------

const AUTH_ID = randomUUID();
const emp = (employeeId: string): AuthEmployee => ({ id: randomUUID(), employeeId, name: 'N', designation: 'D', role: 'EMPLOYEE', status: 'ACTIVE', departmentId: null });
const authDeps = (employee: AuthEmployee, isDevelopmentEnvironment?: AuthDeps['isDevelopmentEnvironment']) => {
  const calls = { env: 0 };
  const deps: AuthDeps = {
    getVerifiedUser: async () => ({ user: { id: AUTH_ID }, error: null }),
    findEmployeeByAuthUserId: async () => employee,
    ...(isDevelopmentEnvironment ? { isDevelopmentEnvironment: async () => { calls.env++; return isDevelopmentEnvironment(); } } : {}),
  };
  return { deps, calls };
};

test('auth: a DEMO- employee is refused (403) when the marker is absent, production, the check is missing or throws', async () => {
  const demo = emp('DEMO-F01');
  for (const env of [undefined, async () => false, async () => { throw new Error('db down'); }, async () => 'true' as unknown as boolean]) {
    const r = await resolveAuthenticatedEmployee(authDeps(demo, env).deps);
    assert.deepEqual(r, { ok: false, status: 403, error: AUTH_ERRORS.demoOutsideDevelopment });
  }
});

test('auth: a DEMO- employee is accepted only when the database reports development', async () => {
  const r = await resolveAuthenticatedEmployee(authDeps(emp('DEMO-E01'), async () => true).deps);
  assert.equal(r.ok, true);
});

test('auth: normal employees never trigger the environment query and are unaffected (even if it would fail)', async () => {
  const { deps, calls } = authDeps(emp('ML-F01'), async () => { throw new Error('must not be called'); });
  const r = await resolveAuthenticatedEmployee(deps);
  assert.equal(r.ok, true);
  assert.equal(calls.env, 0);
});

// ---------- RBAC actor context ----------

const ACTOR = randomUUID();
const actorData = (actor: Partial<RawActorData['actor']>, founder = false): RawActorData => ({
  actor: { id: ACTOR, status: 'ACTIVE', isDemo: false, identityVerified: true, ...actor },
  roles: founder ? [{ code: 'FOUNDER', isProtected: true }] : [{ code: 'EMPLOYEE', isProtected: false }],
  bundles: [],
  holdings: [{ source: 'role', sourceCode: founder ? 'FOUNDER' : 'EMPLOYEE', permission: 'employees.view', scope: founder ? 'ORG' : 'OWN', isSensitive: false }],
  departmentGrants: [],
  relations: { directReportIds: [], reportingTreeIds: [] },
});

test('RBAC: a demo identity outside development is refused (403) even as a Founder; inside development it works normally', () => {
  for (const developmentEnvironment of [false, undefined]) {
    assert.deepEqual(loadActorContext(ACTOR, actorData({ demoIdentity: true, developmentEnvironment }, true)),
      { ok: false, status: 403, error: 'Your employee record is not verified for access.' });
  }
  const r = loadActorContext(ACTOR, actorData({ demoIdentity: true, developmentEnvironment: true }, true));
  assert.ok(r.ok && r.ctx.eligible && r.ctx.isFounder);
});

test('RBAC: malformed demo flag fails closed; non-demo actors and legacy data (no flag) are unchanged', () => {
  const odd = loadActorContext(ACTOR, actorData({ demoIdentity: 'no' as unknown as boolean, developmentEnvironment: false }));
  assert.equal(odd.ok, false);
  const normal = loadActorContext(ACTOR, actorData({ demoIdentity: false }, true));
  assert.ok(normal.ok && normal.ctx.eligible && normal.ctx.isFounder, 'a real Founder is unaffected');
  const legacy = loadActorContext(ACTOR, actorData({}));
  assert.ok(legacy.ok && legacy.ctx.eligible);
  // isDemo (UI demo) rules unchanged: still ineligible even in development.
  const uiDemo = loadActorContext(ACTOR, { ...actorData({ isDemo: true, identityVerified: false, demoIdentity: true, developmentEnvironment: true }), roles: [], holdings: [] });
  assert.ok(uiDemo.ok && !uiDemo.ctx.eligible);
});

// ---------- TDS ----------

test('TDS: a demo identity never has TDS access, even as an RBAC Founder or with a grant; others unchanged', () => {
  assert.equal(tdsAccessLevel({ status: 'ACTIVE', isFounder: true, grant: null, demoIdentity: true }), null);
  assert.equal(tdsAccessLevel({ status: 'ACTIVE', isFounder: false, grant: 'MANAGE', demoIdentity: true }), null);
  assert.equal(tdsAccessLevel({ status: 'ACTIVE', isFounder: true, grant: null, demoIdentity: null as unknown as boolean }), null, 'odd flag denies');
  assert.equal(tdsAccessLevel({ status: 'ACTIVE', isFounder: true, grant: null, demoIdentity: false }), 'ADMIN');
  assert.equal(tdsAccessLevel({ status: 'ACTIVE', isFounder: false, grant: 'VIEW', demoIdentity: false }), 'VIEW');
});

// ---------- account linking ----------

const FOUNDER = randomUUID();
const DEMO = randomUUID();
const linkEmployees = () => [
  { id: FOUNDER, employeeId: 'ML-F01', email: 'founder@mindlyft.example', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: randomUUID(), rbacFounder: true },
  { id: DEMO, employeeId: 'DEMO-E01', email: 'employee@awfishub.test', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: null },
];
const invite = (db: Parameters<typeof issueLinkToken>[0]) => issueLinkToken(db, { purpose: 'INVITE', employeeId: DEMO, issuedById: FOUNDER, ipAddress: null });

test('linking: inviting a demo identity is FORBIDDEN unless the database is marked development', async () => {
  const off = createFakeDb(linkEmployees());
  assert.deepEqual(await invite(off.db), { ok: false, code: 'FORBIDDEN' });
  assert.equal(off.state.tokens.length, 0);
  const missing = createFakeDb(linkEmployees());
  missing.hooks.failDevelopment = true;
  await assert.rejects(invite(missing.db), /awfishub_is_development/, 'missing function: the transaction fails (closed)');
  assert.equal(missing.state.tokens.length, 0);
  const on = createFakeDb(linkEmployees());
  on.hooks.development = true;
  assert.equal((await invite(on.db)).ok, true);
});

test('linking: redeeming a demo invitation is refused if the marker was removed in between', async () => {
  const fake = createFakeDb(linkEmployees());
  fake.hooks.development = true;
  const issued = await invite(fake.db);
  assert.ok(issued.ok);
  fake.hooks.development = false;
  const r = await redeemLinkToken(fake.db, {
    token: (issued as { token: string }).token,
    authUser: { id: randomUUID(), email: 'employee@awfishub.test', emailConfirmedAt: '2026-12-01T00:00:00Z' },
    ipAddress: null,
  });
  assert.deepEqual(r, { ok: false, code: 'INVALID_OR_EXPIRED', reason: 'DEMO_OUTSIDE_DEVELOPMENT' });
  assert.equal(fake.state.employees.find((e) => e.id === DEMO)!.authUserId, null, 'not linked');
});

test('linking: a normal invitation never asks for the environment', async () => {
  const fake = createFakeDb([...linkEmployees(), { id: randomUUID(), employeeId: 'ML-E09', email: 'e9@mindlyft.example', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: null }]);
  fake.hooks.failDevelopment = true; // would throw if asked
  const target = fake.state.employees.find((e) => e.employeeId === 'ML-E09')!;
  const r = await issueLinkToken(fake.db, { purpose: 'INVITE', employeeId: target.id, issuedById: FOUNDER, ipAddress: null });
  assert.equal(r.ok, true);
});

// ---------- source guards ----------

test('guard: the environment decision never comes from NODE_ENV or process.env in the G5 paths', () => {
  const root = path.resolve(__dirname);
  const strip = (s: string) => s.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const f of ['demo-identity.ts', 'auth-core.ts', 'authz-core.ts', 'authz-data.ts', 'tds-authz.ts', 'account-linking.ts']) {
    assert.doesNotMatch(strip(readFileSync(path.join(root, f), 'utf8')), /process\.env|NODE_ENV/, f);
  }
});
