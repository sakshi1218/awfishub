import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorizePermission, type RawActorData, type RawHolding } from './authz-core';
import { AUTH_ERRORS } from './auth-core';
import { handleHrInvitationRequest } from './hr-invitation-handler';
import { handleVerifyEmployeeIdentity } from './ops/identity-verification';

const ID = '22222222-2222-4222-8222-222222222222';
const ORIGIN = 'http://localhost:3000';
const hold = (permission: string, scope: string): RawHolding => ({ source: 'role', sourceCode: 'HR', permission, scope, isSensitive: permission === 'employees.invite' });
const raw = (permissions: RawHolding[], role = 'HR'): RawActorData => ({
  actor: { id: ID, status: 'ACTIVE', isDemo: false, identityVerified: true },
  roles: [{ code: role, isProtected: role === 'FOUNDER' }], bundles: [], holdings: permissions.map((permission) => ({ ...permission, sourceCode: role })), departmentGrants: [],
  relations: { directReportIds: [], reportingTreeIds: [] },
});
const ctxFor = async (data: RawActorData) => {
  const result = await authorizePermission({ resolveIdentity: async () => ({ ok: true, employee: { id: ID } }), loadActorData: async () => data }, 'employees.invite');
  if (!result.ok) throw new Error('fixture must authorize');
  return result.ctx;
};

test('HR invite API requires verified HR employees.invite:ORG and returns provider state without a link', async () => {
  const ctx = await ctxFor(raw([hold('employees.invite', 'ORG')]));
  const response = await handleHrInvitationRequest(new Request(`${ORIGIN}/api/hr/onboarding/${ID}/invite`, { method: 'POST', headers: { origin: ORIGIN }, body: JSON.stringify({ email: 'attacker@example.test', token: 'client-token' }) }), ID, { authorize: async () => ({ ok: true, ctx }), deliver: async () => ({ ok: true, status: 'ACCEPTED', recipientEmail: 'verified@example.test', deliveryConfirmed: false }) });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.deliveryStatus, 'ACCEPTED');
  assert.equal(body.recipientEmail, 'verified@example.test');
  assert.equal(body.deliveryConfirmed, false);
  assert.doesNotMatch(JSON.stringify(body), /client-token|\/link|awl_/i);
});

test('HR invite API refuses non-ORG permission, non-HR identities and unverified actors', async () => {
  const limited = await ctxFor(raw([hold('employees.invite', 'OWN')]));
  const nonHr = await ctxFor(raw([hold('employees.invite', 'ORG')], 'DIRECTOR'));
  const unverifiedData = raw([hold('employees.invite', 'ORG')]);
  unverifiedData.actor.identityVerified = false;
  const unverifiedResult = await authorizePermission({ resolveIdentity: async () => ({ ok: true, employee: { id: ID } }), loadActorData: async () => unverifiedData }, 'employees.invite');
  assert.equal(unverifiedResult.ok, false);
  const request = () => new Request(`${ORIGIN}/api/hr/onboarding/${ID}/invite`, { method: 'POST', headers: { origin: ORIGIN } });
  const neverDeliver = async () => { throw new Error('must not deliver'); };
  assert.equal((await handleHrInvitationRequest(request(), ID, { authorize: async () => ({ ok: true, ctx: limited }), deliver: neverDeliver })).status, 403);
  assert.equal((await handleHrInvitationRequest(request(), ID, { authorize: async () => ({ ok: true, ctx: nonHr }), deliver: neverDeliver })).status, 403);
  const unverifiedResponse = await handleHrInvitationRequest(request(), ID, { authorize: async () => unverifiedResult, deliver: neverDeliver });
  assert.equal(unverifiedResponse.status, unverifiedResult.status);
  assert.notEqual(unverifiedResponse.status, 503);
});

test('HR invite API checks same-origin and fails closed when authentication is unavailable', async () => {
  let authCalls = 0;
  const noAuth = { authorize: async () => { authCalls++; return { ok: false as const, status: 401 as const, error: AUTH_ERRORS.unauthenticated }; }, deliver: async () => { throw new Error('must not deliver'); } };
  const originDenied = await handleHrInvitationRequest(new Request(`${ORIGIN}/api/hr/onboarding/${ID}/invite`, { method: 'POST' }), ID, noAuth);
  assert.equal(originDenied.status, 403);
  assert.equal(authCalls, 0);
  const authDenied = await handleHrInvitationRequest(new Request(`${ORIGIN}/api/hr/onboarding/${ID}/invite`, { method: 'POST', headers: { origin: ORIGIN } }), ID, noAuth);
  assert.equal(authDenied.status, 401);
});

test('HR invitation permission does not grant identity-verification authority', async () => {
  const ctx = await ctxFor(raw([hold('employees.invite', 'ORG')]));
  const response = await handleVerifyEmployeeIdentity(new Request(`${ORIGIN}/api/rbac/employees/${ID}/verify-identity`, {
    method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'HR must not verify identity' }),
  }), ID, { authorize: async () => ({ ok: true, ctx }), db: {} as never });
  assert.equal(response.status, 403);
});
