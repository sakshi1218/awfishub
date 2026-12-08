// Run: node --import tsx --test src/lib/account-management-client.test.ts
// Offline: every call goes to a stubbed fetch; no real network is used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canInvite,
  fetchSession,
  filterAccounts,
  issueInvitation,
  listEmployeeAccounts,
  revokeInvitation,
  summarize,
  unlinkEmployeeAccount,
  validateUnlinkReason,
  type EmployeeAccount,
  type FetchLike,
} from './account-management-client';

const ORIGIN = 'http://localhost:3000';
const ID = '11111111-2222-4333-8444-555555555555';
const TOKEN = `awl_${'Z'.repeat(43)}`;

type Call = { url: string; init: RequestInit };
function stub(status: number, body: unknown, raw = false) {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init = {}) => {
    calls.push({ url, init });
    return new Response(raw ? (body as string) : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  return { calls, fetchImpl };
}
const throwing: FetchLike = async () => {
  throw new TypeError('Failed to fetch');
};

const row = (over: Partial<EmployeeAccount> = {}): EmployeeAccount => ({
  employeeId: ID,
  employeeCode: 'ML-E01',
  name: 'Asha Rao',
  email: 'asha@example.test',
  employeeStatus: 'ACTIVE',
  linked: false,
  pendingLink: null,
  ...over,
});

// ---------- session gate ----------

test('session: RBAC Founder, other roles, signed out, not linked, outage and malformed (Phase 8.3: /api/me)', async () => {
  const me = (isFounder: boolean, status = 'ACTIVE', extra: Record<string, unknown> = {}) => ({
    authenticated: true,
    employee: { id: ID, employeeId: 'ML-E01', name: 'N', designation: 'D', status, departmentId: null, ...extra },
    eligible: true, isFounder, roles: isFounder ? ['FOUNDER'] : ['DIRECTOR'], bundles: [], capabilities: {}, departmentGrants: {},
  });
  assert.deepEqual(await fetchSession(stub(200, me(true)).fetchImpl), { kind: 'founder', name: 'N' });
  assert.deepEqual(await fetchSession(stub(200, me(false)).fetchImpl), { kind: 'not-founder', name: 'N' });
  assert.deepEqual(await fetchSession(stub(200, me(true, 'ON_LEAVE')).fetchImpl), { kind: 'not-founder', name: 'N' });
  // The legacy role field cannot make anyone a Founder: only the RBAC isFounder flag counts.
  assert.deepEqual(await fetchSession(stub(200, me(false, 'ACTIVE', { role: 'FOUNDER' })).fetchImpl), { kind: 'not-founder', name: 'N' });
  assert.deepEqual(await fetchSession(stub(200, { ...me(true), eligible: false }).fetchImpl), { kind: 'not-founder', name: 'N' });
  assert.deepEqual(await fetchSession(stub(401, { error: 'x' }).fetchImpl), { kind: 'signed-out' });
  assert.deepEqual(await fetchSession(stub(403, { error: 'x' }).fetchImpl), { kind: 'not-linked' });
  assert.deepEqual(await fetchSession(stub(503, { error: 'x' }).fetchImpl), { kind: 'unavailable' });
  assert.deepEqual(await fetchSession(stub(200, { employee: { name: 'N' } }).fetchImpl), { kind: 'unavailable' });
  assert.deepEqual(await fetchSession(stub(200, '<html>', true).fetchImpl), { kind: 'unavailable' });
  assert.deepEqual(await fetchSession(throwing), { kind: 'unavailable' });
  const s = stub(200, me(true));
  await fetchSession(s.fetchImpl);
  assert.equal(s.calls[0].url, '/api/me');
  assert.equal(s.calls[0].init.cache, 'no-store');
  assert.equal(s.calls[0].init.credentials, 'same-origin');
});

// ---------- list ----------

test('list: success copies only known fields', async () => {
  const pending = { purpose: 'INVITE', expiresAt: '2026-12-05T10:30:00.000Z' };
  const s = stub(200, { employees: [{ ...row(), pendingLink: pending, authUserId: 'leak', tokenHash: 'leak' }, row({ employeeId: 'b', linked: true })] });
  const r = await listEmployeeAccounts(s.fetchImpl);
  assert.ok(r.ok);
  assert.deepEqual(r.data[0], row({ pendingLink: pending }));
  assert.ok(!JSON.stringify(r.data).includes('leak'));
  assert.equal(s.calls[0].url, '/api/admin/employees/link-status');
  assert.deepEqual((await listEmployeeAccounts(stub(200, { employees: [] }).fetchImpl)), { ok: true, data: [] });
});

test('list: authentication failure, access denied and server error keep the server message', async () => {
  assert.deepEqual(await listEmployeeAccounts(stub(401, { error: 'This action requires an authenticated session.' }).fetchImpl), {
    ok: false, kind: 'unauthenticated', status: 401, message: 'This action requires an authenticated session.',
  });
  const denied = await listEmployeeAccounts(stub(403, { error: 'This action requires Founder access.' }).fetchImpl);
  assert.ok(!denied.ok && denied.kind === 'forbidden' && denied.message === 'This action requires Founder access.');
  const down = await listEmployeeAccounts(stub(503, { error: 'Account linking is temporarily unavailable.' }).fetchImpl);
  assert.ok(!down.ok && down.kind === 'unavailable');
  const html = await listEmployeeAccounts(stub(500, '<html>oops</html>', true).fetchImpl);
  assert.ok(!html.ok && html.kind === 'unavailable' && !html.message.includes('html'));
  const net = await listEmployeeAccounts(throwing);
  assert.ok(!net.ok && net.kind === 'network');
});

test('list: malformed responses are rejected', async () => {
  for (const body of [
    {},
    { employees: 'x' },
    { employees: [{ ...row(), linked: 'yes' }] },
    { employees: [{ ...row(), email: 5 }] },
    { employees: [{ ...row(), pendingLink: { purpose: 'INVITE', expiresAt: 'not a date' } }] },
    { employees: [{ ...row(), pendingLink: 'x' }] },
  ]) {
    const r = await listEmployeeAccounts(stub(200, body).fetchImpl);
    assert.ok(!r.ok && r.kind === 'malformed', JSON.stringify(body));
  }
  const notJson = await listEmployeeAccounts(stub(200, 'not json', true).fetchImpl);
  assert.ok(!notJson.ok && notJson.kind === 'malformed');
});

// ---------- invite ----------

test('invite: POST with no body; absolute same-origin link returned', async () => {
  const s = stub(201, { linkPath: `/link#token=${TOKEN}`, expiresAt: '2026-12-05T10:30:00.000Z' });
  const r = await issueInvitation(ID, ORIGIN, s.fetchImpl);
  assert.deepEqual(r, { ok: true, data: { url: `${ORIGIN}/link#token=${TOKEN}`, expiresAt: '2026-12-05T10:30:00.000Z' } });
  assert.equal(s.calls[0].url, `/api/admin/employees/${ID}/link-token`);
  assert.equal(s.calls[0].init.method, 'POST');
  assert.equal(s.calls[0].init.body, undefined, 'no expectedAuthUserId or other body is sent');
});

test('invite: unexpected link paths (other hosts, other paths, bad tokens) are refused', async () => {
  for (const linkPath of ['//evil.example/link#token=' + TOKEN, 'https://evil.example/link#token=' + TOKEN, '/login#token=' + TOKEN, '/link#token=short', `/link?token=${TOKEN}`, 42]) {
    const r = await issueInvitation(ID, ORIGIN, stub(201, { linkPath, expiresAt: '2026-12-05T10:30:00.000Z' }).fetchImpl);
    assert.ok(!r.ok && r.kind === 'malformed', String(linkPath));
  }
  const conflict = await issueInvitation(ID, ORIGIN, stub(409, { error: 'The employee is already linked to an account.' }).fetchImpl);
  assert.ok(!conflict.ok && conflict.kind === 'conflict' && conflict.message === 'The employee is already linked to an account.');
});

test('no token persistence: nothing is written to storage or logged while issuing', async () => {
  const writes: string[] = [];
  const storage = { setItem: (k: string, v: string) => writes.push(`${k}=${v}`), getItem: () => null, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 };
  const g = globalThis as Record<string, unknown>;
  const saved = { localStorage: g.localStorage, sessionStorage: g.sessionStorage };
  const logged: unknown[] = [];
  const originals = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
  g.localStorage = storage;
  g.sessionStorage = storage;
  for (const k of Object.keys(originals) as (keyof typeof originals)[]) console[k] = (...args: unknown[]) => logged.push(args);
  try {
    const r = await issueInvitation(ID, ORIGIN, stub(201, { linkPath: `/link#token=${TOKEN}`, expiresAt: '2026-12-05T10:30:00.000Z' }).fetchImpl);
    assert.ok(r.ok);
    await issueInvitation(ID, ORIGIN, stub(500, { error: 'x' }).fetchImpl);
  } finally {
    Object.assign(console, originals);
    g.localStorage = saved.localStorage;
    g.sessionStorage = saved.sessionStorage;
  }
  assert.deepEqual(writes, []);
  assert.deepEqual(logged, []);
});

// ---------- revoke ----------

test('revoke: DELETE without body; count returned; errors mapped', async () => {
  const s = stub(200, { revoked: 1 });
  assert.deepEqual(await revokeInvitation(ID, s.fetchImpl), { ok: true, data: { revoked: 1 } });
  assert.equal(s.calls[0].init.method, 'DELETE');
  assert.equal(s.calls[0].url, `/api/admin/employees/${ID}/link-token`);
  assert.equal(s.calls[0].init.body, undefined);
  const bad = await revokeInvitation(ID, stub(200, { revoked: -1 }).fetchImpl);
  assert.ok(!bad.ok && bad.kind === 'malformed');
  const denied = await revokeInvitation(ID, stub(403, { error: 'This action requires Founder access.' }).fetchImpl);
  assert.ok(!denied.ok && denied.kind === 'forbidden');
});

// ---------- unlink ----------

test('unlink: trimmed reason sent as JSON; short/long reasons never reach the server', async () => {
  const s = stub(200, { unlinked: true });
  assert.deepEqual(await unlinkEmployeeAccount(ID, '   Employee changed login account  ', s.fetchImpl), { ok: true, data: { unlinked: true } });
  assert.equal(s.calls[0].url, `/api/admin/employees/${ID}/auth-link`);
  assert.equal(s.calls[0].init.method, 'DELETE');
  assert.deepEqual(JSON.parse(String(s.calls[0].init.body)), { reason: 'Employee changed login account' });
  assert.equal((s.calls[0].init.headers as Record<string, string>)['Content-Type'], 'application/json');

  const untouched = stub(200, { unlinked: true });
  for (const reason of ['', 'too short', '         x         ', 'x'.repeat(501)]) {
    const r = await unlinkEmployeeAccount(ID, reason, untouched.fetchImpl);
    assert.ok(!r.ok && r.kind === 'invalid', reason);
  }
  assert.equal(untouched.calls.length, 0);
  assert.equal(validateUnlinkReason('x'.repeat(10)), null);
  assert.equal(validateUnlinkReason('x'.repeat(500)), null);
});

test('unlink: last-Founder and other conflicts surface the server message unchanged', async () => {
  const r = await unlinkEmployeeAccount(ID, 'Valid reason text', stub(409, { error: 'The last active Founder account cannot be unlinked.' }).fetchImpl);
  assert.deepEqual(r, { ok: false, kind: 'conflict', status: 409, message: 'The last active Founder account cannot be unlinked.' });
  const self = await unlinkEmployeeAccount(ID, 'Valid reason text', stub(400, { error: 'You cannot unlink your own account.' }).fetchImpl);
  assert.ok(!self.ok && self.kind === 'invalid' && self.message === 'You cannot unlink your own account.');
  const weird = await unlinkEmployeeAccount(ID, 'Valid reason text', stub(200, { ok: 1 }).fetchImpl);
  assert.ok(!weird.ok && weird.kind === 'malformed');
  const overlong = await unlinkEmployeeAccount(ID, 'Valid reason text', stub(500, { error: 'x'.repeat(500) }).fetchImpl);
  assert.ok(!overlong.ok && overlong.message.length < 200, 'oversized server messages are replaced');
});

// ---------- view helpers ----------

test('filters, search and summary', () => {
  const list = [
    row({ employeeId: '1', employeeCode: 'ML-F01', name: 'Founder', email: 'f@x.test', linked: true }),
    row({ employeeId: '2', employeeCode: 'ML-E02', name: 'Bina', email: 'bina@x.test', pendingLink: { purpose: 'INVITE', expiresAt: '2026-12-05T10:30:00.000Z' } }),
    row({ employeeId: '3', employeeCode: 'ML-E03', name: 'Chet', email: 'CHET@x.test', employeeStatus: 'INACTIVE' }),
  ];
  assert.deepEqual(filterAccounts(list, '', 'linked').map((a) => a.employeeId), ['1']);
  assert.deepEqual(filterAccounts(list, '', 'unlinked').map((a) => a.employeeId), ['2', '3']);
  assert.deepEqual(filterAccounts(list, '', 'pending').map((a) => a.employeeId), ['2']);
  assert.deepEqual(filterAccounts(list, ' chet ', 'all').map((a) => a.employeeId), ['3']);
  assert.deepEqual(filterAccounts(list, 'ml-e0', 'all').map((a) => a.employeeId), ['2', '3']);
  assert.deepEqual(filterAccounts(list, 'bina@', 'unlinked').map((a) => a.employeeId), ['2']);
  assert.deepEqual(summarize(list), { total: 3, linked: 1, unlinked: 2, pending: 1 });
  assert.deepEqual(list.map(canInvite), [false, true, false]);
});
