// Run: node --import tsx --test src/lib/current-identity.test.ts
// Phase 8.3: GET /api/me returns the REAL signed-in identity and RBAC capabilities. Offline: identity and RBAC data
// feed the real authz-core; no Next.js request is involved, which is the point (the handler reads no request input).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { handleCurrentIdentity } from './current-identity';
import { AUTH_ERRORS, type AuthEmployee, type AuthResolution } from './auth-core';
import type { RawActorData, RawHolding } from './authz-core';

const ID = '22222222-2222-4222-8222-222222222222';
const DEPT = '33333333-3333-4333-8333-333333333333';
const employee = (over: Partial<AuthEmployee> = {}): AuthEmployee => ({
  id: ID, employeeId: 'ML-E01', name: 'Asha', designation: 'Staff', role: 'EMPLOYEE', status: 'ACTIVE', departmentId: DEPT, ...over,
});
const hold = (permission: string, scope: string, source: RawHolding['source'], sourceCode: string | null): RawHolding => ({ source, sourceCode, permission, scope, isSensitive: false });
const data = (over: Partial<RawActorData> = {}): RawActorData => ({
  actor: { id: ID, status: 'ACTIVE', isDemo: false, identityVerified: true },
  roles: [], bundles: [], holdings: [], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] }, ...over,
});
const ok = (e = employee()): AuthResolution => ({ ok: true, user: { id: '44444444-4444-4444-8444-444444444444' }, employee: e });

async function me(resolution: AuthResolution | Error, actorData: RawActorData | Error = data()) {
  const loads: string[] = [];
  const response = await handleCurrentIdentity({
    resolve: async () => { if (resolution instanceof Error) throw resolution; return resolution; },
    loadActorData: async (id) => { loads.push(id); if (actorData instanceof Error) throw actorData; return actorData; },
    log: () => {},
  });
  return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json(), loads };
}

// ---------- roles ----------
const ROLE_CASES: Array<[string, Partial<RawActorData>, { isFounder: boolean; roles: string[]; bundles?: string[]; capability?: [string, string[]] }]> = [
  ['Founder', { roles: [{ code: 'FOUNDER', isProtected: true }], holdings: [hold('employees.manage', 'ORG', 'role', 'FOUNDER')] }, { isFounder: true, roles: ['FOUNDER'], capability: ['employees.manage', ['ORG']] }],
  ['Admin', { roles: [{ code: 'ADMIN', isProtected: false }], holdings: [hold('departments.manage', 'ORG', 'role', 'ADMIN')] }, { isFounder: false, roles: ['ADMIN'], capability: ['departments.manage', ['ORG']] }],
  ['Elevated Director', { roles: [{ code: 'DIRECTOR', isProtected: false }], bundles: [{ code: 'ELEVATED_DIRECTOR', isProtected: true }], holdings: [hold('hierarchy.manage', 'ORG', 'bundle', 'ELEVATED_DIRECTOR')] }, { isFounder: false, roles: ['DIRECTOR'], bundles: ['ELEVATED_DIRECTOR'], capability: ['hierarchy.manage', ['ORG']] }],
  ['HR', { roles: [{ code: 'HR', isProtected: false }], holdings: [hold('employees.manage', 'ORG', 'role', 'HR')] }, { isFounder: false, roles: ['HR'], capability: ['employees.manage', ['ORG']] }],
  ['Finance (role holds nothing by itself)', { roles: [{ code: 'FINANCE', isProtected: false }] }, { isFounder: false, roles: ['FINANCE'] }],
  ['Employee', { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [hold('employees.view', 'OWN', 'role', 'EMPLOYEE')] }, { isFounder: false, roles: ['EMPLOYEE'], capability: ['employees.view', ['OWN']] }],
];

for (const [name, over, expected] of ROLE_CASES) {
  test(`/api/me: ${name}: identity and capabilities come from the verified session and RBAC`, async () => {
    const r = await me(ok(), data(over));
    assert.equal(r.status, 200);
    assert.equal(r.cache, 'private, no-store');
    assert.equal(r.body.authenticated, true);
    assert.equal(r.body.isFounder, expected.isFounder);
    assert.deepEqual(r.body.roles, expected.roles);
    assert.deepEqual(r.body.bundles, expected.bundles ?? []);
    if (expected.capability) assert.deepEqual(r.body.capabilities[expected.capability[0]], expected.capability[1]);
    else assert.deepEqual(r.body.capabilities, {});
    assert.deepEqual(r.loads, [ID], 'RBAC data is loaded for the session employee only');
    assert.deepEqual(Object.keys(r.body.employee).sort(), ['departmentId', 'designation', 'employeeId', 'id', 'name', 'status']);
  });
}

test('/api/me: legacy Employee.role = FOUNDER with no RBAC role is NOT a Founder and holds nothing; role is not returned', async () => {
  const r = await me(ok(employee({ role: 'FOUNDER' })), data());
  assert.equal(r.status, 200);
  assert.equal(r.body.isFounder, false);
  assert.deepEqual(r.body.roles, []);
  assert.deepEqual(r.body.capabilities, {});
  assert.ok(!('role' in r.body.employee), 'the legacy role is never exposed as authority');
  assert.ok(!JSON.stringify(r.body).includes('"FOUNDER"'));
});

test('/api/me: a revoked role is simply absent (the loader returns active assignments only): no capability survives', async () => {
  const r = await me(ok(), data({ roles: [] }));
  assert.deepEqual([r.body.roles, r.body.capabilities, r.body.isFounder], [[], {}, false]);
});

test('/api/me: department grants are listed per permission and department', async () => {
  const r = await me(ok(), data({ departmentGrants: [{ permission: 'employees.manage', departmentId: DEPT }] }));
  assert.deepEqual(r.body.departmentGrants, { 'employees.manage': [DEPT] });
});

test('/api/me: a demo or unverified account is not eligible and receives no capabilities', async () => {
  const r = await me(ok(), data({ actor: { id: ID, status: 'ACTIVE', isDemo: true, identityVerified: true } }));
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.eligible, r.body.isFounder, r.body.capabilities], [false, false, {}]);
});

// ---------- failures ----------
test('/api/me: missing or invalid session is 401 (unauthenticated) and loads no RBAC data', async () => {
  const r = await me({ ok: false, status: 401, error: AUTH_ERRORS.unauthenticated });
  assert.deepEqual([r.status, r.body, r.loads.length], [401, { authenticated: false, error: AUTH_ERRORS.unauthenticated }, 0]);
});

test('/api/me: a session not linked to an employee, or an INACTIVE employee, is 403 with no identity', async () => {
  const unlinked = await me({ ok: false, status: 403, error: AUTH_ERRORS.noEmployee });
  assert.deepEqual([unlinked.status, unlinked.body.authenticated, unlinked.body.employee], [403, true, undefined]);
  const inactive = await me(ok(employee({ status: 'ON_LEAVE' })), data({ actor: { id: ID, status: 'INACTIVE', isDemo: false, identityVerified: true } }));
  assert.equal(inactive.status, 403);
  assert.equal(inactive.body.employee, undefined);
});

test('/api/me: auth or RBAC outages and inconsistent data fail closed as 503 (no partial identity)', async () => {
  for (const r of [
    await me(new Error('auth down')),
    await me({ ok: false, status: 503, error: AUTH_ERRORS.unavailable }),
    await me(ok(), new Error('db down')),
    await me(ok(), data({ actor: { id: '55555555-5555-4555-8555-555555555555', status: 'ACTIVE', isDemo: false, identityVerified: true } })),
    await me(ok(), data({ holdings: [hold('employees.manage', 'ORG', 'role', 'FOUNDER')] })), // holding without its role
  ]) {
    assert.equal(r.status, 503);
    assert.equal(r.body.employee, undefined);
    assert.equal(r.body.error, AUTH_ERRORS.unavailable);
  }
});

test('/api/me route: takes no request input at all (no params, query, headers or body can choose the identity)', () => {
  const src = readFileSync(path.resolve(__dirname, '..', 'app', 'api', 'me', 'route.ts'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.match(src, /export async function GET\(\)/);
  assert.doesNotMatch(src, /request|searchParams|headers\(|cookies\(/);
  assert.match(src, /resolve: resolveCurrentEmployee/);
});
