// Run: node --import tsx --test src/lib/account-link-handlers.test.ts
// Offline: identity, Supabase and the linking core are injected fakes. The last test drives the
// real core (src/lib/account-linking.ts) through the handlers with an in-memory store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  getClientIp,
  handleIssueLinkToken,
  handleLinkStatus,
  handleListLinkStatuses,
  handleRedeemLink,
  handleRevokeLinkTokens,
  handleUnlinkEmployee,
  LINK_ERRORS,
  type AdminDeps,
  type IssueDeps,
  type LinkAuthLookup,
  type ListDeps,
  type RedeemDeps,
  type RevokeDeps,
  type StatusDeps,
  type TargetDeps,
  type UnlinkDeps,
} from './account-link-handlers';
import { AUTH_ERRORS } from './auth-core';
import { authorizePermission, loadActorContext, type GrantTarget, type RawActorData, type RawHolding } from './authz-core';
import {
  getLinkStatus,
  hashLinkToken,
  issueLinkToken,
  listLinkStatuses,
  redeemLinkToken,
  revokeLinkTokens,
  unlinkEmployee,
  type LinkingDb,
  type RedeemResult,
} from './account-linking';
import { createFakeDb } from './account-linking.fake';

const ORIGIN = 'http://localhost:3000';
const FOUNDER_ID = randomUUID();
const TARGET = randomUUID();
const AUTH_ID = randomUUID();
const TOKEN = `awl_${'A'.repeat(43)}`;

type Init = { method?: string; body?: string; headers?: Record<string, string> };
const req = (path: string, { method = 'POST', body, headers = {} }: Init = {}) =>
  new Request(`${ORIGIN}${path}`, {
    method,
    body,
    headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers },
  });
const jsonReq = (path: string, payload: unknown, init: Init = {}) => req(path, { ...init, body: JSON.stringify(payload) });
const read = async (response: Response) => ({ status: response.status, body: await response.json(), cache: response.headers.get('cache-control') });

const never = async (): Promise<never> => {
  throw new Error('must not be called');
};

const CROSS_SITE: Record<string, string>[] = [
  { origin: 'https://evil.example' },
  { origin: 'null' },
  { origin: ORIGIN, 'sec-fetch-site': 'cross-site' },
];

// ---------- client IP ----------

test('getClientIp: first forwarded address, validated; junk becomes null', () => {
  const ip = (headers: Record<string, string>) => getClientIp(new Request(ORIGIN, { headers }));
  assert.equal(ip({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }), '203.0.113.9');
  assert.equal(ip({ 'x-forwarded-for': '2001:db8::1' }), '2001:db8::1');
  assert.equal(ip({ 'x-real-ip': '198.51.100.4' }), '198.51.100.4');
  assert.equal(ip({ 'x-forwarded-for': '<script>' }), null);
  assert.equal(ip({ 'x-forwarded-for': '1'.repeat(60) }), null);
  assert.equal(ip({}), null);
});

// ---------- redeem ----------

const lookup = (user: LinkAuthLookup['user'], error: LinkAuthLookup['error'] = null) => async (): Promise<LinkAuthLookup> => ({ user, error });
const confirmedUser = { id: AUTH_ID, email: 'emp@example.test', emailConfirmedAt: '2026-12-01T00:00:00Z' };

test('redeem: success passes the verified user (never request data) and returns no ids', async () => {
  const calls: unknown[] = [];
  const deps: RedeemDeps = {
    getVerifiedUser: lookup(confirmedUser),
    redeem: async (input) => {
      calls.push(input);
      return { ok: true, employeeId: TARGET };
    },
  };
  const response = await handleRedeemLink(
    jsonReq('/api/auth/link', { token: TOKEN, authUserId: randomUUID(), employeeId: randomUUID(), email: 'x@y.z' }, { headers: { 'x-forwarded-for': '203.0.113.5' } }),
    deps,
  );
  assert.deepEqual(await read(response), { status: 200, body: { linked: true }, cache: 'no-store' });
  assert.deepEqual(calls, [{ token: TOKEN, authUser: { id: AUTH_ID, email: 'emp@example.test', emailConfirmedAt: '2026-12-01T00:00:00Z' }, ipAddress: '203.0.113.5' }]);
});

test('redeem: every failure reason gets the same generic 400; already-linked caller gets 409', async () => {
  const reasons = ['MALFORMED_TOKEN', 'UNKNOWN_TOKEN', 'EXPIRED', 'USED', 'REVOKED', 'WRONG_AUTH_USER', 'EMAIL_UNCONFIRMED', 'EMAIL_MISMATCH', 'EMPLOYEE_INACTIVE', 'EMPLOYEE_ALREADY_LINKED', 'CONSUMED_CONCURRENTLY'] as const;
  for (const reason of reasons) {
    const response = await handleRedeemLink(jsonReq('/api/auth/link', { token: TOKEN }), {
      getVerifiedUser: lookup(confirmedUser),
      redeem: async (): Promise<RedeemResult> => ({ ok: false, code: 'INVALID_OR_EXPIRED', reason }),
    });
    const result = await read(response);
    assert.deepEqual(result, { status: 400, body: { error: LINK_ERRORS.invalidLink }, cache: 'no-store' }, reason);
  }
  const linked = await handleRedeemLink(jsonReq('/api/auth/link', { token: TOKEN }), {
    getVerifiedUser: lookup(confirmedUser),
    redeem: async (): Promise<RedeemResult> => ({ ok: false, code: 'CALLER_ALREADY_LINKED' }),
  });
  assert.deepEqual(await read(linked), { status: 409, body: { error: LINK_ERRORS.callerLinked }, cache: 'no-store' });
});

test('redeem: request guards run before Auth or the database', async () => {
  const deps: RedeemDeps = { getVerifiedUser: never, redeem: never };
  for (const headers of CROSS_SITE) {
    assert.equal((await handleRedeemLink(jsonReq('/api/auth/link', { token: TOKEN }, { headers }), deps)).status, 403);
  }
  assert.equal((await handleRedeemLink(jsonReq('/api/auth/link', { token: TOKEN }, { headers: { 'content-type': 'text/plain' } }), deps)).status, 415);
  assert.equal((await handleRedeemLink(req('/api/auth/link', { body: '{"token":' }), deps)).status, 400);
  assert.equal((await handleRedeemLink(req('/api/auth/link', { body: '[]' }), deps)).status, 400);
  assert.equal((await handleRedeemLink(jsonReq('/api/auth/link', { token: 'x'.repeat(5000) }), deps)).status, 413);
  for (const token of [undefined, 42, '', 'x'.repeat(201)]) {
    const r = await read(await handleRedeemLink(jsonReq('/api/auth/link', { token }), deps));
    assert.deepEqual(r.body, { error: LINK_ERRORS.invalidLink });
  }
});

test('redeem: session problems map to 401/503 and never reach the core', async () => {
  const cases: Array<[RedeemDeps['getVerifiedUser'], number]> = [
    [null, 503],
    [never, 503],
    [lookup(null, { name: 'AuthRetryableFetchError' }), 503],
    [lookup(null, { status: 502 }), 503],
    [lookup(null, { name: 'AuthSessionMissingError', status: 400 }), 401],
    [lookup(null), 401],
    [lookup({ id: 'not-a-uuid', email: 'a@b.c', emailConfirmedAt: 'x' }), 401],
  ];
  for (const [getVerifiedUser, status] of cases) {
    assert.equal((await handleRedeemLink(jsonReq('/api/auth/link', { token: TOKEN }), { getVerifiedUser, redeem: never })).status, status);
  }
});

test('redeem: core exceptions become a generic 503 (no error details leak)', async () => {
  const response = await handleRedeemLink(jsonReq('/api/auth/link', { token: TOKEN }), {
    getVerifiedUser: lookup(confirmedUser),
    redeem: async () => {
      throw new Error('connection to server at "db.internal" failed: password authentication failed');
    },
  });
  assert.deepEqual(await read(response), { status: 503, body: { error: LINK_ERRORS.unavailable }, cache: 'no-store' });
});

// ---------- account-link administration (Milestone 8.0: real 7C authorization) ----------
//
// `authorize` is the real 7C authorizePermission(accounts.link.manage) over injected identity and RBAC data, so these
// tests exercise the same decisions as production. Targets come from an injected database lookup.

const ELEVATED_ID = randomUUID();
const FOUNDER_TARGET = randomUUID(); // a second RBAC Founder, as a target
const path = `/api/admin/employees/${TARGET}`;

const holding = (permission: string, source: RawHolding['source'], sourceCode: string | null): RawHolding => ({
  source, sourceCode, permission, scope: 'ORG', isSensitive: permission.startsWith('accounts.') || permission.startsWith('rbac.'),
});
const actorData = (id: string, over: Partial<RawActorData> = {}): RawActorData => ({
  actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true },
  roles: [], bundles: [], holdings: [], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] },
  ...over,
});
const ACTORS: Record<string, RawActorData> = {
  founder: actorData(FOUNDER_ID, { roles: [{ code: 'FOUNDER', isProtected: true }], holdings: [holding('accounts.link.manage', 'role', 'FOUNDER'), holding('employees.manage', 'role', 'FOUNDER')] }),
  elevated: actorData(ELEVATED_ID, {
    roles: [{ code: 'DIRECTOR', isProtected: false }], bundles: [{ code: 'ELEVATED_DIRECTOR', isProtected: true }],
    holdings: [holding('accounts.link.manage', 'bundle', 'ELEVATED_DIRECTOR'), holding('employees.manage', 'bundle', 'ELEVATED_DIRECTOR')],
  }),
  admin: actorData(randomUUID(), { roles: [{ code: 'ADMIN', isProtected: false }], holdings: [holding('rbac.grants.manage', 'role', 'ADMIN'), holding('employees.manage', 'role', 'ADMIN')] }),
  hr: actorData(randomUUID(), { roles: [{ code: 'HR', isProtected: false }], holdings: [holding('employees.manage', 'role', 'HR')] }),
  manager: actorData(randomUUID(), { roles: [{ code: 'MANAGER', isProtected: false }], holdings: [{ ...holding('employees.view', 'role', 'MANAGER'), scope: 'DIRECT_REPORTS' }] }),
  employee: actorData(randomUUID(), { roles: [{ code: 'EMPLOYEE', isProtected: false }], holdings: [{ ...holding('employees.view', 'role', 'EMPLOYEE'), scope: 'OWN' }] }),
  // Legacy Employee.role = 'FOUNDER' with no RBAC role: the RBAC data is empty, so nothing is granted.
  legacyFounder: actorData(randomUUID()),
  demo: actorData(randomUUID(), { actor: { id: '', status: 'ACTIVE', isDemo: true, identityVerified: false } }),
  unverified: actorData(randomUUID(), { actor: { id: '', status: 'ACTIVE', isDemo: false, identityVerified: false } }),
  inactive: actorData(randomUUID(), { actor: { id: '', status: 'INACTIVE', isDemo: false, identityVerified: true } }),
};
for (const d of Object.values(ACTORS)) if (!d.actor.id) d.actor.id = randomUUID();

/** Real 7C decision for the session employee described by `data`. */
const authorizeAs = (data: RawActorData): AdminDeps['authorize'] => () =>
  authorizePermission({ resolveIdentity: async () => ({ ok: true, employee: { id: data.actor.id } }), loadActorData: async () => data }, 'accounts.link.manage');
const identityFails = (status: 401 | 403 | 503, error: string): AdminDeps['authorize'] => () =>
  authorizePermission({ resolveIdentity: async () => ({ ok: false, status, error }), loadActorData: never }, 'accounts.link.manage');

const targetOf = (id: string, over: Partial<GrantTarget> = {}): GrantTarget => ({ id, isDemo: false, identityVerified: true, status: 'ACTIVE', isFounder: false, ...over });
const TARGETS = new Map<string, GrantTarget>([
  [TARGET, targetOf(TARGET)],
  [FOUNDER_TARGET, targetOf(FOUNDER_TARGET, { isFounder: true })],
  [FOUNDER_ID, targetOf(FOUNDER_ID, { isFounder: true })],
]);
const loadTarget = async (id: string) => TARGETS.get(id) ?? null;

type Ops = { issue?: IssueDeps['issue']; revoke?: RevokeDeps['revoke']; unlink?: UnlinkDeps['unlink']; status?: StatusDeps['status']; list?: ListDeps['list'] };
const allOps = (authorize: AdminDeps['authorize'], employeeId: string, ops: Ops = {}, load: TargetDeps['loadTarget'] = loadTarget) => {
  const p = `/api/admin/employees/${employeeId}`;
  return {
    issue: () => handleIssueLinkToken(jsonReq(`${p}/link-token`, {}), employeeId, { authorize, loadTarget: load, issue: ops.issue ?? never }),
    revoke: () => handleRevokeLinkTokens(req(`${p}/link-token`, { method: 'DELETE' }), employeeId, { authorize, loadTarget: load, revoke: ops.revoke ?? never }),
    unlink: () => handleUnlinkEmployee(jsonReq(`${p}/auth-link`, { reason: 'A valid reason' }, { method: 'DELETE' }), employeeId, { authorize, loadTarget: load, unlink: ops.unlink ?? never }),
    status: () => handleLinkStatus(employeeId, { authorize, loadTarget: load, status: ops.status ?? never }),
    list: () => handleListLinkStatuses({ authorize, list: ops.list ?? never }),
  };
};

test('8.0 unauthorized actors are refused on all five operations before any target lookup or core call', async () => {
  const cases: Array<[string, AdminDeps['authorize'], number]> = [
    ['admin', authorizeAs(ACTORS.admin), 403],
    ['hr', authorizeAs(ACTORS.hr), 403],
    ['manager', authorizeAs(ACTORS.manager), 403],
    ['employee', authorizeAs(ACTORS.employee), 403],
    ['legacy FOUNDER text without RBAC role', authorizeAs(ACTORS.legacyFounder), 403],
    ['demo', authorizeAs(ACTORS.demo), 403],
    ['unverified', authorizeAs(ACTORS.unverified), 403],
    ['inactive', authorizeAs(ACTORS.inactive), 403],
    ['no session', identityFails(401, AUTH_ERRORS.unauthenticated), 401],
    ['not linked', identityFails(403, AUTH_ERRORS.noEmployee), 403],
    ['identity unavailable', identityFails(503, AUTH_ERRORS.unavailable), 503],
    ['authorize throws', never, 503],
  ];
  for (const [name, authorize, status] of cases) {
    for (const [op, run] of Object.entries(allOps(authorize, TARGET, {}, never))) {
      const r = await read(await run());
      assert.equal(r.status, status, `${name} / ${op}`);
      assert.equal(r.cache, 'no-store');
      assert.deepEqual(Object.keys(r.body), ['error']);
    }
  }
});

test('8.0 defence in depth: a context without accounts.link.manage is refused even if the wiring forgot to require it', async () => {
  const lax: AdminDeps['authorize'] = async () => loadActorContext(ACTORS.admin.actor.id, ACTORS.admin);
  for (const [op, run] of Object.entries(allOps(lax, TARGET, {}, never))) assert.equal((await run()).status, 403, op);
});

test('8.0 cross-site writes are refused before identity resolution', async () => {
  for (const headers of CROSS_SITE) {
    assert.equal((await handleIssueLinkToken(jsonReq(`${path}/link-token`, {}, { headers }), TARGET, { authorize: never, loadTarget: never, issue: never })).status, 403);
    assert.equal((await handleRevokeLinkTokens(req(`${path}/link-token`, { method: 'DELETE', headers }), TARGET, { authorize: never, loadTarget: never, revoke: never })).status, 403);
    assert.equal((await handleUnlinkEmployee(jsonReq(`${path}/auth-link`, { reason: 'A valid reason' }, { method: 'DELETE', headers }), TARGET, { authorize: never, loadTarget: never, unlink: never })).status, 403);
  }
});

test('8.0 malformed id: 404 without a target query; unknown target: 404 without a core call; target lookup failure: 503', async () => {
  for (const [op, run] of Object.entries(allOps(authorizeAs(ACTORS.founder), 'ML-E01', {}, never))) {
    if (op !== 'list') assert.equal((await run()).status, 404, op);
  }
  for (const [op, run] of Object.entries(allOps(authorizeAs(ACTORS.founder), randomUUID()))) {
    if (op !== 'list') assert.equal((await run()).status, 404, op);
  }
  const broken = async () => { throw new Error('connection refused at db.internal:5432'); };
  for (const [op, run] of Object.entries(allOps(authorizeAs(ACTORS.founder), TARGET, {}, broken))) {
    if (op === 'list') continue;
    const r = await read(await run());
    assert.deepEqual(r, { status: 503, body: { error: LINK_ERRORS.unavailable }, cache: 'no-store' }, op);
  }
});

test('8.0 Founder: list, status, issue, revoke and unlink for a non-Founder; actor id always from the session', async () => {
  const calls: Record<string, unknown> = {};
  const ops = allOps(authorizeAs(ACTORS.founder), TARGET, {
    issue: async (input) => { calls.issue = input; return { ok: true, token: TOKEN, tokenId: randomUUID(), expiresAt: new Date('2026-12-04T12:30:00.000Z') }; },
    revoke: async (input) => { calls.revoke = input; return { ok: true, revoked: 2 }; },
    unlink: async (input) => { calls.unlink = input; return { ok: true }; },
    status: async () => ({ ok: true, status: { employeeId: TARGET, employeeCode: 'ML-E01', name: 'Emp', employeeStatus: 'ACTIVE', linked: false, pendingLink: null } }),
    list: async () => [],
  });
  assert.deepEqual(await read(await ops.issue()), { status: 201, body: { linkPath: `/link#token=${TOKEN}`, expiresAt: '2026-12-04T12:30:00.000Z' }, cache: 'no-store' });
  assert.deepEqual(await read(await ops.revoke()), { status: 200, body: { revoked: 2 }, cache: 'no-store' });
  assert.deepEqual(await read(await ops.unlink()), { status: 200, body: { unlinked: true }, cache: 'no-store' });
  assert.equal((await ops.status()).status, 200);
  assert.deepEqual((await read(await ops.list())).body, { employees: [] });
  assert.deepEqual(calls, {
    issue: { employeeId: TARGET, issuedById: FOUNDER_ID, expectedAuthUserId: null, ipAddress: null },
    revoke: { employeeId: TARGET, actorId: FOUNDER_ID, ipAddress: null },
    unlink: { employeeId: TARGET, actorId: FOUNDER_ID, reason: 'A valid reason', ipAddress: null },
  });
  // A body cannot choose the actor or the target.
  const issued: unknown[] = [];
  await handleIssueLinkToken(jsonReq(`${path}/link-token`, { issuedById: randomUUID(), employeeId: randomUUID() }), TARGET, {
    authorize: authorizeAs(ACTORS.founder), loadTarget, issue: async (input) => { issued.push(input); return { ok: false, code: 'NOT_FOUND' }; },
  });
  assert.deepEqual(issued, [{ employeeId: TARGET, issuedById: FOUNDER_ID, expectedAuthUserId: null, ipAddress: null }]);
});

test('8.0 ELEVATED_DIRECTOR: allowed on non-Founders; Founder target writes refused with no core call; Founder status readable', async () => {
  const ok = allOps(authorizeAs(ACTORS.elevated), TARGET, {
    issue: async () => ({ ok: true, token: TOKEN, tokenId: randomUUID(), expiresAt: new Date('2026-12-04T12:30:00.000Z') }),
    revoke: async () => ({ ok: true, revoked: 0 }),
    unlink: async () => ({ ok: true }),
    status: async () => ({ ok: true, status: { employeeId: TARGET, employeeCode: 'ML-E01', name: 'Emp', employeeStatus: 'ACTIVE', linked: true, pendingLink: null } }),
    list: async () => [],
  });
  for (const [op, status] of [['issue', 201], ['revoke', 200], ['unlink', 200], ['status', 200], ['list', 200]] as const) {
    assert.equal((await ok[op]()).status, status, op);
  }
  const onFounder = allOps(authorizeAs(ACTORS.elevated), FOUNDER_TARGET, {
    status: async () => ({ ok: true, status: { employeeId: FOUNDER_TARGET, employeeCode: 'ML-F01', name: 'Founder', employeeStatus: 'ACTIVE', linked: true, pendingLink: null } }),
  });
  for (const op of ['issue', 'revoke', 'unlink'] as const) {
    const r = await read(await onFounder[op]());
    assert.equal(r.status, 403, op); // `never` would have thrown (503) had the core been called
    assert.match(r.body.error, /Founder/);
  }
  assert.equal((await onFounder.status()).status, 200, 'reading the Founder record is allowed');
});

test('8.0 Founder administers the Founder record; self-unlink still refused by the core', async () => {
  const self = allOps(authorizeAs(ACTORS.founder), FOUNDER_ID, { unlink: async () => ({ ok: false, code: 'SELF_UNLINK' }), revoke: async () => ({ ok: true, revoked: 1 }) });
  assert.equal((await self.revoke()).status, 200, 'the Founder may revoke their own invitations');
  assert.deepEqual(await read(await self.unlink()), { status: 400, body: { error: 'You cannot unlink your own account.' }, cache: 'no-store' });
  const other = allOps(authorizeAs(ACTORS.founder), FOUNDER_TARGET, { revoke: async () => ({ ok: true, revoked: 0 }) });
  assert.equal((await other.revoke()).status, 200, 'a Founder may act on another Founder record');
});

test('8.0 request hygiene: content type, size, JSON, expectedAuthUserId, missing unlink body', async () => {
  const deps = { authorize: authorizeAs(ACTORS.founder), loadTarget };
  assert.equal((await handleIssueLinkToken(jsonReq(`${path}/link-token`, { expectedAuthUserId: 'nope' }), TARGET, { ...deps, issue: never })).status, 400);
  assert.equal((await handleIssueLinkToken(req(`${path}/link-token`, { body: '{"a":', headers: {} }), TARGET, { ...deps, issue: never })).status, 400);
  assert.equal((await handleIssueLinkToken(req(`${path}/link-token`, { body: '{}', headers: { 'content-type': 'text/plain' } }), TARGET, { ...deps, issue: never })).status, 415);
  assert.equal((await handleIssueLinkToken(jsonReq(`${path}/link-token`, { pad: 'x'.repeat(5000) }), TARGET, { ...deps, issue: never })).status, 413);
  assert.equal((await handleUnlinkEmployee(req(`${path}/auth-link`, { method: 'DELETE' }), TARGET, { ...deps, unlink: never })).status, 400);
  assert.equal((await handleUnlinkEmployee(req(`${path}/auth-link`, { method: 'DELETE', body: 'reason=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } }), TARGET, { ...deps, unlink: never })).status, 415);
});

test('8.0 core error codes map to fixed public responses; FORBIDDEN no longer says "Founder access"', async () => {
  const expectations: Array<[string, number]> = [
    ['INVALID_INPUT', 400], ['FORBIDDEN', 403], ['NOT_FOUND', 404], ['EMPLOYEE_INACTIVE', 409], ['IDENTITY_NOT_VERIFIED', 409], ['ALREADY_LINKED', 409],
    ['AUTH_USER_ALREADY_LINKED', 409], ['NOT_LINKED', 409], ['SELF_UNLINK', 400], ['LAST_FOUNDER', 409], ['CONFLICT', 409],
  ];
  for (const [code, status] of expectations) {
    const fail = async () => ({ ok: false, code }) as never;
    const ops = allOps(authorizeAs(ACTORS.founder), TARGET, { issue: fail, unlink: fail });
    for (const response of [await ops.issue(), await ops.unlink()]) {
      const r = await read(response);
      assert.equal(r.status, status, code);
      assert.ok(!JSON.stringify(r.body).includes(code), 'internal codes are not exposed');
    }
  }
  const forbidden = await read(await allOps(authorizeAs(ACTORS.founder), TARGET, { issue: async () => ({ ok: false, code: 'FORBIDDEN' }) }).issue());
  assert.deepEqual(forbidden.body, { error: 'You do not have permission to perform this action.' });
  const unverified = await read(await allOps(authorizeAs(ACTORS.founder), TARGET, { issue: async () => ({ ok: false, code: 'IDENTITY_NOT_VERIFIED' }) }).issue());
  assert.deepEqual(unverified, { status: 409, body: { error: 'A Founder must verify the employee identity before an invitation can be issued.' }, cache: 'no-store' });
});

// ---------- end-to-end through the real core (in-memory store) ----------

function rbacStore() {
  const founderId = FOUNDER_ID;
  const employeeId = randomUUID();
  const fake = createFakeDb([
    { id: founderId, email: 'founder@example.test', role: 'FOUNDER', status: 'ACTIVE', authUserId: randomUUID(), rbacFounder: true, employeeId: 'ML-F01', name: 'Founder' },
    { id: ELEVATED_ID, email: 'elevated@example.test', role: 'DIRECTOR', status: 'ACTIVE', authUserId: randomUUID(), linkManage: true, employeeId: 'ML-D03', name: 'Elevated' },
    { id: employeeId, email: 'New.Hire@Example.test', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: null, employeeId: 'ML-E07', name: 'New Hire' },
  ]);
  const load: TargetDeps['loadTarget'] = async (id) => {
    const e = fake.state.employees.find((x) => x.id === id);
    return e ? targetOf(e.id, { status: e.status, isFounder: e.rbacFounder === true }) : null;
  };
  const core = {
    issue: (input: { employeeId: string; issuedById: string; expectedAuthUserId: string | null; ipAddress: string | null }) => issueLinkToken(fake.db, { purpose: 'INVITE', ...input }),
    revoke: (input: { employeeId: string; actorId: string; ipAddress: string | null }) => revokeLinkTokens(fake.db, input),
    unlink: (input: { employeeId: string; actorId: string; reason: unknown; ipAddress: string | null }) => unlinkEmployee(fake.db, input),
    status: (input: { employeeId: string }) => getLinkStatus(fake.db, input),
    list: () => listLinkStatuses(fake.db),
  };
  return { ...fake, employeeId, load, core };
}

test('8.0 flow: Founder invites, employee redeems, status, then unlink — via handlers, real 7C and real core', async () => {
  const { state, db, employeeId, load, core } = rbacStore();
  const admin = { authorize: authorizeAs(ACTORS.founder), loadTarget: load, ...core };
  const xff = { 'x-forwarded-for': '198.51.100.20' };
  // A non-administrator cannot issue.
  assert.equal((await handleIssueLinkToken(jsonReq(`/api/admin/employees/${employeeId}/link-token`, {}), employeeId, { ...admin, authorize: authorizeAs(ACTORS.admin) })).status, 403);
  assert.equal(state.tokens.length, 0);
  const issued = await read(await handleIssueLinkToken(jsonReq(`/api/admin/employees/${employeeId}/link-token`, {}, { headers: xff }), employeeId, admin));
  assert.equal(issued.status, 201);
  const token = String(issued.body.linkPath).split('#token=')[1];
  assert.equal(state.tokens[0].tokenHash, hashLinkToken(token));
  assert.equal((await read(await handleLinkStatus(employeeId, admin))).body.pendingLink.purpose, 'INVITE');
  // The wrong signed-in account (email mismatch) gets the generic answer and links nothing.
  const wrongAuthId = randomUUID();
  const wrong = await read(await handleRedeemLink(jsonReq('/api/auth/link', { token }), {
    getVerifiedUser: lookup({ id: wrongAuthId, email: 'someone.else@example.test', emailConfirmedAt: '2026-12-01T00:00:00Z' }),
    redeem: (input) => redeemLinkToken(db, input),
  }));
  assert.deepEqual(wrong, { status: 400, body: { error: LINK_ERRORS.invalidLink }, cache: 'no-store' });
  assert.equal(state.employees.find((e) => e.id === employeeId)!.authUserId, null, 'nothing linked');
  assert.ok(!JSON.stringify(wrong.body).includes(wrongAuthId) && !JSON.stringify(wrong.body).includes(token));
  const redeem: RedeemDeps = {
    getVerifiedUser: lookup({ id: AUTH_ID, email: 'new.hire@example.test', emailConfirmedAt: '2026-12-01T00:00:00Z' }),
    redeem: (input) => redeemLinkToken(db, input),
  };
  assert.equal((await handleRedeemLink(jsonReq('/api/auth/link', { token }, { headers: xff }), redeem)).status, 200);
  // Replaying the used invitation is refused with 409 (the caller is already linked) and a fixed message.
  assert.deepEqual(
    await read(await handleRedeemLink(jsonReq('/api/auth/link', { token }), redeem)),
    { status: 409, body: { error: LINK_ERRORS.callerLinked }, cache: 'no-store' },
  );
  const linked = await read(await handleLinkStatus(employeeId, admin));
  assert.equal(linked.body.linked, true);
  assert.ok(!JSON.stringify(linked.body).includes(AUTH_ID));
  // Reason length is validated by the core (400), then a valid unlink succeeds.
  assert.equal((await handleUnlinkEmployee(jsonReq(`/api/admin/employees/${employeeId}/auth-link`, { reason: 'short' }, { method: 'DELETE' }), employeeId, admin)).status, 400);
  assert.equal((await handleUnlinkEmployee(jsonReq(`/api/admin/employees/${employeeId}/auth-link`, { reason: 'Employee changed login account' }, { method: 'DELETE', headers: xff }), employeeId, admin)).status, 200);
  assert.deepEqual(state.audits.map((a) => [a.action, a.userId, a.ipAddress]), [
    ['LINK_TOKEN_ISSUE', FOUNDER_ID, '198.51.100.20'],
    ['ACCOUNT_LINK', employeeId, '198.51.100.20'],
    ['ACCOUNT_UNLINK', FOUNDER_ID, '198.51.100.20'],
  ]);
  for (const audit of state.audits) assert.ok(!audit.details.includes(token) && !audit.details.includes(hashLinkToken(token)));
});

test('8.0 flow: ELEVATED_DIRECTOR on the Founder record — refused at the handler, no write and no audit', async () => {
  const { state, load, core } = rbacStore();
  const elevated = { authorize: authorizeAs(ACTORS.elevated), loadTarget: load, ...core };
  const p = `/api/admin/employees/${FOUNDER_ID}`;
  assert.equal((await handleIssueLinkToken(jsonReq(`${p}/link-token`, {}), FOUNDER_ID, elevated)).status, 403);
  assert.equal((await handleRevokeLinkTokens(req(`${p}/link-token`, { method: 'DELETE' }), FOUNDER_ID, elevated)).status, 403);
  assert.equal((await handleUnlinkEmployee(jsonReq(`${p}/auth-link`, { reason: 'Attempted takeover' }, { method: 'DELETE' }), FOUNDER_ID, elevated)).status, 403);
  assert.equal(state.tokens.length + state.audits.length, 0);
  assert.notEqual(state.employees.find((e) => e.id === FOUNDER_ID)!.authUserId, null);
  assert.equal((await handleLinkStatus(FOUNDER_ID, elevated)).status, 200);
});

test('8.0 race: the route check passes but the permission is gone in the database — the core refuses (403), nothing written', async () => {
  const { state, hooks, employeeId, load, core } = rbacStore();
  hooks.beforeAuthority = () => { state.employees.find((e) => e.id === ELEVATED_ID)!.linkManage = false; };
  const r = await read(await handleIssueLinkToken(jsonReq(`/api/admin/employees/${employeeId}/link-token`, {}), employeeId, { authorize: authorizeAs(ACTORS.elevated), loadTarget: load, ...core }));
  assert.equal(r.status, 403);
  assert.equal(state.tokens.length + state.audits.length, 0);
});

test('8.0 failure handling: a transaction that fails after the token was generated returns 503 and leaks no token', async () => {
  const { state, db, employeeId, load } = rbacStore();
  const failingCommit: LinkingDb = {
    $transaction: (fn, options) => db.$transaction(async (tx) => { await fn(tx); throw new Error('could not commit: connection to db.internal lost'); }, options),
  };
  const r = await read(await handleIssueLinkToken(jsonReq(`/api/admin/employees/${employeeId}/link-token`, {}), employeeId, {
    authorize: authorizeAs(ACTORS.founder), loadTarget: load, issue: (input) => issueLinkToken(failingCommit, { purpose: 'INVITE', ...input }),
  }));
  assert.deepEqual(r, { status: 503, body: { error: LINK_ERRORS.unavailable }, cache: 'no-store' });
  assert.equal(state.tokens.length + state.audits.length, 0, 'rolled back');
  // Any other core exception is also a fixed 503.
  const thrown = await read(await allOps(authorizeAs(ACTORS.founder), TARGET, { unlink: async () => { throw new Error('password authentication failed for user x'); } }).unlink());
  assert.deepEqual(thrown, { status: 503, body: { error: LINK_ERRORS.unavailable }, cache: 'no-store' });
});

// ---------- employee list ----------

test('list: administrator gets employees with emails; extra fields from the core are never copied', async () => {
  const rows = [
    { employeeId: TARGET, employeeCode: 'ML-E01', name: 'Emp', email: 'emp@example.test', employeeStatus: 'ACTIVE', linked: false, pendingLink: { purpose: 'INVITE', expiresAt: new Date('2026-12-05T10:30:00.000Z') } },
    { employeeId: FOUNDER_ID, employeeCode: 'ML-F01', name: 'Founder', email: 'founder@example.test', employeeStatus: 'ACTIVE', linked: true, pendingLink: null, authUserId: AUTH_ID, tokenHash: 'f'.repeat(64) },
  ];
  const r = await read(await handleListLinkStatuses({ authorize: authorizeAs(ACTORS.elevated), list: async () => rows }));
  assert.deepEqual(r, {
    status: 200,
    cache: 'no-store',
    body: {
      employees: [
        { employeeId: TARGET, employeeCode: 'ML-E01', name: 'Emp', email: 'emp@example.test', employeeStatus: 'ACTIVE', linked: false, pendingLink: { purpose: 'INVITE', expiresAt: '2026-12-05T10:30:00.000Z' } },
        { employeeId: FOUNDER_ID, employeeCode: 'ML-F01', name: 'Founder', email: 'founder@example.test', employeeStatus: 'ACTIVE', linked: true, pendingLink: null },
      ],
    },
  });
  assert.ok(!JSON.stringify(r.body).includes(AUTH_ID) && !JSON.stringify(r.body).includes('f'.repeat(64)));
});

test('list: end to end through real 7C and the real core — no token, token hash or Auth user id; pending invite and email shown', async () => {
  const { state, employeeId, load, core } = rbacStore();
  const issued = await read(await handleIssueLinkToken(jsonReq(`/api/admin/employees/${employeeId}/link-token`, {}), employeeId, { authorize: authorizeAs(ACTORS.founder), loadTarget: load, ...core }));
  assert.equal(issued.status, 201);
  const token = String(issued.body.linkPath).split('#token=')[1];
  const r = await read(await handleListLinkStatuses({ authorize: authorizeAs(ACTORS.founder), list: core.list }));
  assert.equal(r.status, 200);
  assert.equal(r.cache, 'no-store');
  const text = JSON.stringify(r.body);
  const linkedAuthIds = state.employees.map((e) => e.authUserId).filter((id): id is string => id !== null);
  assert.ok(linkedAuthIds.length >= 2, 'the Founder and the ELEVATED employee are linked');
  for (const secret of [token, hashLinkToken(token), state.tokens[0].tokenHash, ...linkedAuthIds]) {
    assert.ok(!text.includes(secret), 'list response must not disclose tokens, hashes or Auth user ids');
  }
  const byCode = Object.fromEntries(r.body.employees.map((e: { employeeCode: string; email: string; linked: boolean; pendingLink: unknown }) => [e.employeeCode, [e.email, e.linked, e.pendingLink !== null]]));
  assert.deepEqual(byCode['ML-E07'], ['New.Hire@Example.test', false, true]);
  assert.deepEqual(byCode['ML-F01'], ['founder@example.test', true, false]);
});

test('list: a database failure is a generic 503 with no details; no audit row is written by listing', async () => {
  const { db, hooks, state } = createFakeDb([]);
  hooks.failEmployeeList = true;
  const r = await read(await handleListLinkStatuses({ authorize: authorizeAs(ACTORS.founder), list: () => listLinkStatuses(db) }));
  assert.deepEqual(r, { status: 503, body: { error: LINK_ERRORS.unavailable }, cache: 'no-store' });
  const ok = rbacStore();
  await handleListLinkStatuses({ authorize: authorizeAs(ACTORS.founder), list: ok.core.list });
  assert.equal(ok.state.audits.length + state.audits.length, 0);
});
