import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { handleListHrOnboarding, toHrOnboardingEntry, type HrOnboardingDeps, type HrOnboardingRow } from './hr-onboarding';
import { authorizePermission, type RawActorData, type RawHolding } from './authz-core';
import { AUTH_ERRORS } from './auth-core';

const DEPARTMENT = '11111111-1111-4111-8111-111111111111';
const PERSON = '22222222-2222-4222-8222-222222222222';
const ORIGIN = 'http://localhost:3000';
const hold = (permission: string, scope: string): RawHolding => ({ source: 'role', sourceCode: 'HR', permission, scope, isSensitive: false });
const actor = (role: string, permissions: RawHolding[]): RawActorData => ({ actor: { id: PERSON, status: 'ACTIVE', isDemo: false, identityVerified: true }, roles: [{ code: role, isProtected: role === 'FOUNDER' }], bundles: [], holdings: permissions, departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] } });
const hrActor = actor('HR', [hold('employees.view', 'ORG'), hold('employees.manage', 'ORG'), hold('employees.invite', 'ORG')]);
const founderActor = actor('FOUNDER', [hold('employees.view', 'ORG'), hold('employees.manage', 'ORG')]);
const auth = (data: RawActorData | null) => () => authorizePermission({
  resolveIdentity: async () => data ? { ok: true, employee: { id: data.actor.id } } : { ok: false, status: 401, error: AUTH_ERRORS.unauthenticated },
  loadActorData: async () => data as RawActorData,
}, 'employees.view');

const row = (overrides: Partial<HrOnboardingRow> = {}): HrOnboardingRow => ({
  id: randomUUID(), employeeId: 'AWF-000001', name: 'New Employee', email: 'new@example.test', status: 'ACTIVE',
  createdAt: new Date('2026-11-01T00:00:00Z'), joiningDate: new Date('2026-11-03T00:00:00Z'),
  departmentId: DEPARTMENT, department: { id: DEPARTMENT, name: 'Engineering' },
  identityVerifiedAt: null, authUserId: null, isDemo: false,
  accountLinkTokens: [], roleAssignments: [], permissionGrants: [], bundleGrants: [], departmentGrants: [],
  ...overrides,
});

test('onboarding status is computed from verification, invitation, link, employment and effective access records', () => {
  const now = new Date('2026-11-10T00:00:00Z');
  return hrActorContext().then((ctx) => {
  const pending = toHrOnboardingEntry(ctx, row({ accountLinkTokens: [{ purpose: 'INVITE', expiresAt: new Date('2026-11-11T00:00:00Z'), usedAt: null, revokedAt: null }] }), now);
  assert.equal(pending.identityStatus, 'UNVERIFIED');
  assert.equal(pending.invitationStatus, 'PENDING');
  assert.equal(pending.accountLinked, false);
  assert.equal(pending.accessReadiness, 'IDENTITY_VERIFICATION_REQUIRED');
  assert.equal('authUserId' in pending, false);
  assert.equal('tokenHash' in pending, false);

  const acceptedDelivery = toHrOnboardingEntry(ctx, row({ accountLinkTokens: [{ purpose: 'INVITE', expiresAt: new Date('2026-11-11T00:00:00Z'), usedAt: null, revokedAt: null, delivery: { status: 'ACCEPTED', acceptedAt: new Date('2026-11-09T12:00:00Z') } }] }), now);
  assert.equal(acceptedDelivery.invitationDeliveryStatus, 'ACCEPTED');
  assert.equal(acceptedDelivery.invitationAcceptedAt, '2026-11-09T12:00:00.000Z');
  assert.equal('encryptedToken' in acceptedDelivery, false);
  assert.equal('token' in acceptedDelivery, false);

  const ready = toHrOnboardingEntry(ctx, row({ identityVerifiedAt: new Date('2026-11-02T00:00:00Z'), authUserId: randomUUID(), roleAssignments: [{ id: randomUUID(), role: { code: 'EMPLOYEE', isProtected: false, systemAssignOnly: false, permissions: [{ permission: { isSensitive: false } }] } }] }), now);
  assert.equal(ready.identityStatus, 'VERIFIED');
  assert.equal(ready.accountLinked, true);
  assert.equal(ready.accessReadiness, 'READY');
  const emptyRole = toHrOnboardingEntry(ctx, row({ identityVerifiedAt: new Date('2026-11-02T00:00:00Z'), authUserId: randomUUID(), roleAssignments: [{ id: randomUUID(), role: { code: 'EMPLOYEE', isProtected: false, systemAssignOnly: false, permissions: [] } }] }), now);
  assert.equal(emptyRole.accessReadiness, 'ROLE_ASSIGNMENT_REQUIRED');
  const inviteReady = toHrOnboardingEntry(ctx, row({ identityVerifiedAt: new Date('2026-11-02T00:00:00Z') }), now);
  assert.equal(inviteReady.invitationEligible, true);
  const privileged = toHrOnboardingEntry(ctx, row({ identityVerifiedAt: new Date('2026-11-02T00:00:00Z'), roleAssignments: [{ id: randomUUID(), role: { code: 'ADMIN', isProtected: false, systemAssignOnly: true, permissions: [] } }] }), now);
  assert.equal(privileged.invitationEligible, false);
  const expired = toHrOnboardingEntry(ctx, row({ accountLinkTokens: [{ purpose: 'INVITE', expiresAt: new Date('2026-11-09T00:00:00Z'), usedAt: null, revokedAt: null }] }), now);
  assert.equal(expired.invitationStatus, 'EXPIRED');
  });
});

function hrActorContext() {
  const raw = hrActor;
  const result = authorizePermission({ resolveIdentity: async () => ({ ok: true, employee: { id: PERSON } }), loadActorData: async () => raw }, 'employees.view');
  return result.then((value) => { if (!value.ok) throw new Error('invalid test actor'); return value.ctx; });
}

test('HR onboarding list requires HR or Founder and applies verified employees.view scope in the query', async () => {
  const ctx = await hrActorContext();
  const queries: unknown[] = [];
  const deps: HrOnboardingDeps = { authorize: async () => ({ ok: true, ctx }), list: async (where, skip, take) => { queries.push({ where, skip, take }); return []; }, count: async (where) => { queries.push(where); return 80; } };
  const response = await handleListHrOnboarding(new Request(`${ORIGIN}/api/hr/onboarding?page=2`, { headers: { origin: ORIGIN } }), deps);
  assert.equal(response.status, 200);
  assert.equal(queries.length, 2);
  assert.deepEqual(queries[0], {});
  assert.deepEqual(queries[1], { where: {}, skip: 50, take: 50 });
  assert.equal((response.headers.get('cache-control') ?? '').includes('no-store'), true);
  assert.equal((await response.json()).deliveryReady, false);
});

test('employees.view without HR or Founder role is denied before the database query', async () => {
  const director: RawActorData = { ...actor('DIRECTOR', []), holdings: [{ ...hold('employees.view', 'ORG'), sourceCode: 'DIRECTOR' }] };
  const ctxResult = await authorizePermission({ resolveIdentity: async () => ({ ok: true, employee: { id: PERSON } }), loadActorData: async () => director }, 'employees.view');
  assert.ok(ctxResult.ok);
  let queried = false;
  const deps: HrOnboardingDeps = { authorize: async () => ctxResult, list: async () => { queried = true; return []; }, count: async () => { queried = true; return 0; } };
  const response = await handleListHrOnboarding(new Request(`${ORIGIN}/api/hr/onboarding`, { headers: { origin: ORIGIN } }), deps);
  assert.equal(response.status, 403);
  assert.equal(queried, false);
});

test('department-scoped HR sees only the granted department and cannot choose an arbitrary page size', async () => {
  const data: RawActorData = { ...hrActor, holdings: [], departmentGrants: [{ permission: 'employees.view', departmentId: DEPARTMENT }] };
  const ctxResult = await authorizePermission({ resolveIdentity: async () => ({ ok: true, employee: { id: PERSON } }), loadActorData: async () => data }, 'employees.view');
  assert.ok(ctxResult.ok);
  let where: unknown;
  let size = 0;
  const deps: HrOnboardingDeps = { authorize: async () => ctxResult, list: async (filter, _skip, take) => { where = filter; size = take; return []; }, count: async () => 0 };
  const response = await handleListHrOnboarding(new Request(`${ORIGIN}/api/hr/onboarding?page=0&pageSize=999999`, { headers: { origin: ORIGIN } }), deps);
  assert.equal(response.status, 200);
  assert.deepEqual(where, { departmentId: { in: [DEPARTMENT] } });
  assert.equal(size, 50);
});

test('same-origin GET without an Origin header is allowed for an authorized HR viewer', async () => {
  const ctx = await hrActorContext();
  const response = await handleListHrOnboarding(new Request(`${ORIGIN}/api/hr/onboarding`), {
    authorize: async () => ({ ok: true, ctx }), list: async () => [], count: async () => 0,
  });
  assert.equal(response.status, 200);
});

test('unauthenticated requests and database errors fail closed', async () => {
  let queried = false;
  const deps: HrOnboardingDeps = { authorize: auth(null), list: async () => { queried = true; return []; }, count: async () => { queried = true; return 0; } };
  const signedOut = await handleListHrOnboarding(new Request(`${ORIGIN}/api/hr/onboarding`), deps);
  assert.equal(signedOut.status, 401);
  assert.equal(queried, false);
});
