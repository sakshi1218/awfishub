// Run: node --import tsx --test src/lib/account-linking.test.ts
// Offline: an in-memory fake replaces Prisma. It applies conditional updateMany semantics, enforces
// the unique indexes (Employee.authUserId, AccountLinkToken.tokenHash) with P2002, and rolls back a
// failed transaction via a per-transaction undo log. This tests the logic boundary only; real
// PostgreSQL locking/isolation is NOT exercised here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type prismaClient from './prisma';
import {
  generateLinkToken,
  hashLinkToken,
  isWellFormedLinkToken,
  issueLinkToken,
  LINK_TOKEN_TTL_MS,
  redeemLinkToken,
  revokeLinkTokens,
  unlinkEmployee,
  getLinkStatus,
  listLinkStatuses,
  type LinkingDb,
  type VerifiedAuthUser,
} from './account-linking';

// Compile-time check: the real Prisma client satisfies the injected interface (type-only import).
const _realClientFits: (client: typeof prismaClient) => LinkingDb = (client) => client;
void _realClientFits;

import { createFakeDb, type Audit, type Emp } from './account-linking.fake';


// ---------- fixtures ----------

const FOUNDER_A: string = randomUUID();
const FOUNDER_B: string = randomUUID();
const EMP: string = randomUUID();
const EMP2: string = randomUUID();
const INACTIVE: string = randomUUID();
const AUTH_FOUNDER_A: string = randomUUID();
const AUTH_EMP: string = randomUUID();
const AUTH_OTHER: string = randomUUID();
const NOW = new Date('2026-12-04T12:00:00.000Z');
const IP = '203.0.113.7';

const baseEmployees = (): Emp[] => [
  // Founders are RBAC Founders (rbac_is_founder); the legacy role text is kept only for the CLI bootstrap.
  { id: FOUNDER_A, email: 'founder.a@mindlyft.example', role: 'FOUNDER', status: 'ACTIVE', authUserId: AUTH_FOUNDER_A, rbacFounder: true },
  { id: FOUNDER_B, email: 'founder.b@mindlyft.example', role: 'FOUNDER', status: 'ACTIVE', authUserId: null, rbacFounder: true },
  { id: EMP, email: 'Emp.One@MindLyft.example', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: null },
  { id: EMP2, email: 'emp.two@mindlyft.example', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: null },
  { id: INACTIVE, email: 'gone@mindlyft.example', role: 'EMPLOYEE', status: 'INACTIVE', authUserId: null },
];

const authUser = (id = AUTH_EMP, email: string | null = 'emp.one@mindlyft.example', confirmed: string | null = '2026-12-01T00:00:00Z'): VerifiedAuthUser =>
  ({ id, email, emailConfirmedAt: confirmed });

const invite = async (db: LinkingDb, employeeId = EMP, extra: { expectedAuthUserId?: string | null; now?: Date } = {}) => {
  const r = await issueLinkToken(db, { purpose: 'INVITE', employeeId, issuedById: FOUNDER_A, ipAddress: IP, now: extra.now ?? NOW, expectedAuthUserId: extra.expectedAuthUserId });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r as Extract<typeof r, { ok: true }>;
};

const assertNoSecretsInAudit = (audits: Audit[], plaintext: string[]) => {
  for (const a of audits) {
    for (const token of plaintext) {
      assert.ok(!a.details.includes(token), 'plaintext token in audit details');
      assert.ok(!a.details.includes(hashLinkToken(token)), 'token hash in audit details');
    }
  }
};

// ---------- tokens ----------

test('token generation: awl_ prefix, 32 random bytes base64url, SHA-256 hex hash, unique', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const { token, tokenHash } = generateLinkToken();
    assert.match(token, /^awl_[A-Za-z0-9_-]{43}$/);
    assert.equal(Buffer.from(token.slice(4), 'base64url').length, 32);
    assert.match(tokenHash, /^[0-9a-f]{64}$/);
    assert.equal(tokenHash, hashLinkToken(token));
    assert.ok(!seen.has(token));
    seen.add(token);
  }
  assert.equal(isWellFormedLinkToken('awl_short'), false);
  assert.equal(isWellFormedLinkToken(`xyz_${'a'.repeat(43)}`), false);
  assert.equal(isWellFormedLinkToken(42), false);
});

// ---------- issue ----------

test('issue: stores only the hash, 30-minute expiry, audited with explicit IP and issuer', async () => {
  const { db, state } = createFakeDb(baseEmployees());
  const r = await invite(db);
  assert.equal(state.tokens.length, 1);
  const row = state.tokens[0];
  assert.equal(row.tokenHash, hashLinkToken(r.token));
  assert.ok(!Object.values(row).includes(r.token), 'plaintext never stored');
  assert.equal(row.expiresAt.getTime() - NOW.getTime(), LINK_TOKEN_TTL_MS);
  assert.equal(row.issuedById, FOUNDER_A);
  assert.equal(state.audits.length, 1);
  assert.deepEqual(
    { userId: state.audits[0].userId, action: state.audits[0].action, entity: state.audits[0].entity, entityId: state.audits[0].entityId, ip: state.audits[0].ipAddress },
    { userId: FOUNDER_A, action: 'LINK_TOKEN_ISSUE', entity: 'Employee', entityId: EMP, ip: IP },
  );
  assertNoSecretsInAudit(state.audits, [r.token]);
});

test('Founder invitation issuance refuses an unverified target before the database constraint fires', async () => {
  const employees = baseEmployees();
  employees.find((employee) => employee.id === EMP)!.verified = false;
  const { db, state } = createFakeDb(employees);
  const result = await issueLinkToken(db, { purpose: 'INVITE', employeeId: EMP, issuedById: FOUNDER_A, ipAddress: IP, now: NOW });
  assert.deepEqual(result, { ok: false, code: 'IDENTITY_NOT_VERIFIED' });
  assert.deepEqual(state.tokens, []);
  assert.deepEqual(state.audits, []);
});

test('issue: a new token revokes the previous outstanding token', async () => {
  const { db, state } = createFakeDb(baseEmployees());
  const first = await invite(db);
  const second = await invite(db);
  const firstRow = state.tokens.find((t) => t.tokenHash === hashLinkToken(first.token))!;
  assert.ok(firstRow.revokedAt, 'first token revoked');
  assert.equal(JSON.parse(state.audits[1].details).revokedPrevious, 1);
  const r = await redeemLinkToken(db, { token: first.token, authUser: authUser(), ipAddress: IP, now: NOW });
  assert.deepEqual(r, { ok: false, code: 'INVALID_OR_EXPIRED', reason: 'REVOKED' });
  assert.equal((await redeemLinkToken(db, { token: second.token, authUser: authUser(), ipAddress: IP, now: NOW })).ok, true);
});

test('issue: unauthorized issuers are refused and nothing is written', async () => {
  const employees = baseEmployees();
  const { db, state } = createFakeDb(employees);
  for (const issuedById of [EMP, FOUNDER_B, randomUUID()]) { // non-founder, unlinked founder, unknown
    const r = await issueLinkToken(db, { purpose: 'INVITE', employeeId: EMP2, issuedById, ipAddress: IP, now: NOW });
    assert.deepEqual(r, { ok: false, code: 'FORBIDDEN' });
  }
  assert.equal(state.tokens.length + state.audits.length, 0);
});

test('HR with employees.invite can issue only a verified, unlinked, non-privileged employee invite', async () => {
  const employees = baseEmployees();
  const hrId = randomUUID();
  employees.push({ id: hrId, email: 'hr@example.test', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: randomUUID(), inviteEmployees: true });
  const { db, state } = createFakeDb(employees);
  const issued = await issueLinkToken(db, { purpose: 'INVITE', employeeId: EMP, issuedById: hrId, ipAddress: IP, now: NOW });
  assert.equal(issued.ok, true);
  if (issued.ok) {
    assert.equal(state.tokens[0].boundEmail, 'emp.one@mindlyft.example');
    assert.equal(state.tokens[0].issuedById, hrId);
    assert.ok(!state.audits[0].details.includes(issued.token));
    assert.ok(!state.audits[0].details.includes(state.tokens[0].boundEmail));
  }
});

test('HR invite issuance refuses self, unverified, linked, privileged and already-invited targets', async () => {
  const hrId = randomUUID();
  const make = () => {
    const employees = baseEmployees();
    employees.push({ id: hrId, email: 'hr@example.test', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: randomUUID(), inviteEmployees: true });
    return createFakeDb(employees);
  };
  const { db } = make();
  assert.deepEqual(await issueLinkToken(db, { purpose: 'INVITE', employeeId: hrId, issuedById: hrId, ipAddress: IP, now: NOW }), { ok: false, code: 'FORBIDDEN' });

  for (const patch of [{ verified: false }, { authUserId: randomUUID() }, { privileged: true }, { isDemo: true }]) {
    const fixture = make();
    Object.assign(fixture.state.employees.find((e) => e.id === EMP)!, patch);
    const result = await issueLinkToken(fixture.db, { purpose: 'INVITE', employeeId: EMP, issuedById: hrId, ipAddress: IP, now: NOW });
    const expectedCode = 'authUserId' in patch ? 'ALREADY_LINKED' : 'verified' in patch ? 'IDENTITY_NOT_VERIFIED' : 'FORBIDDEN';
    assert.deepEqual(result, { ok: false, code: expectedCode });
  }
  const existing = make();
  existing.state.tokens.push({ id: randomUUID(), employeeId: EMP, tokenHash: 'a'.repeat(64), purpose: 'INVITE', expectedAuthUserId: null, issuedById: FOUNDER_A, boundEmail: 'emp.one@mindlyft.example', expiresAt: new Date(NOW.getTime() + 1000), usedAt: null, usedByAuthUserId: null, revokedAt: null, createdAt: NOW });
  assert.deepEqual(await issueLinkToken(existing.db, { purpose: 'INVITE', employeeId: EMP, issuedById: hrId, ipAddress: IP, now: NOW }), { ok: false, code: 'CONFLICT' });
});

test('HR invitation authority cannot revoke or unlink', async () => {
  const employees = baseEmployees();
  const hrId = randomUUID();
  employees.push({ id: hrId, email: 'hr@example.test', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: randomUUID(), inviteEmployees: true });
  const { db, state } = createFakeDb(employees);
  const row = await invite(db);
  assert.deepEqual(await revokeLinkTokens(db, { employeeId: EMP, actorId: hrId, ipAddress: IP, now: NOW }), { ok: false, code: 'FORBIDDEN' });
  assert.deepEqual(await unlinkEmployee(db, { employeeId: EMP, actorId: hrId, reason: 'not permitted', ipAddress: IP, now: NOW }), { ok: false, code: 'FORBIDDEN' });
  assert.equal(state.tokens[0].revokedAt, null);
  assert.equal(row.ok, true);
});

test('issue: refuses inactive, already-linked, unknown employees and bad ids', async () => {
  const { db } = createFakeDb(baseEmployees());
  const issue = (employeeId: string) => issueLinkToken(db, { purpose: 'INVITE', employeeId, issuedById: FOUNDER_A, ipAddress: IP, now: NOW });
  assert.deepEqual(await issue(INACTIVE), { ok: false, code: 'EMPLOYEE_INACTIVE' });
  assert.deepEqual(await issue(FOUNDER_A), { ok: false, code: 'FORBIDDEN' }, 'self-invitation is refused');
  const linkedTarget = randomUUID();
  const linkedFixture = createFakeDb([...baseEmployees(), { id: linkedTarget, email: 'linked@example.test', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: randomUUID() }]);
  assert.deepEqual(await issueLinkToken(linkedFixture.db, { purpose: 'INVITE', employeeId: linkedTarget, issuedById: FOUNDER_A, ipAddress: IP, now: NOW }), { ok: false, code: 'ALREADY_LINKED' });
  assert.deepEqual(await issue(randomUUID()), { ok: false, code: 'NOT_FOUND' });
  assert.deepEqual(await issue('not-a-uuid'), { ok: false, code: 'INVALID_INPUT' });
  const bound = await issueLinkToken(db, { purpose: 'INVITE', employeeId: EMP, issuedById: FOUNDER_A, expectedAuthUserId: AUTH_FOUNDER_A, ipAddress: IP, now: NOW });
  assert.deepEqual(bound, { ok: false, code: 'AUTH_USER_ALREADY_LINKED' });
});

test('bootstrap: no issuer, requires expected Auth user, Founder target, and no linked Founder yet', async () => {
  const unlinked = baseEmployees().map((e) => ({ ...e, authUserId: null }));
  const { db, state } = createFakeDb(unlinked);
  const missing = await issueLinkToken(db, { purpose: 'BOOTSTRAP', employeeId: FOUNDER_A, expectedAuthUserId: '' as string, ipAddress: null, now: NOW });
  assert.deepEqual(missing, { ok: false, code: 'INVALID_INPUT' });
  assert.deepEqual(
    await issueLinkToken(db, { purpose: 'BOOTSTRAP', employeeId: EMP, expectedAuthUserId: AUTH_EMP, ipAddress: null, now: NOW }),
    { ok: false, code: 'NOT_FOUNDER' },
  );
  const ok = await issueLinkToken(db, { purpose: 'BOOTSTRAP', employeeId: FOUNDER_A, expectedAuthUserId: AUTH_FOUNDER_A, ipAddress: null, now: NOW });
  assert.equal(ok.ok, true);
  assert.equal(state.tokens[0].issuedById, null);
  assert.equal(state.tokens[0].expectedAuthUserId, AUTH_FOUNDER_A);
  assert.equal(state.audits[0].userId, null, 'CLI bootstrap has no actor');
  assert.equal(state.audits[0].ipAddress, null);

  // Redeeming it with a different Auth user fails; with the expected one it links.
  const token = (ok as { token: string }).token;
  const wrong = await redeemLinkToken(db, { token, authUser: authUser(AUTH_OTHER, 'founder.a@mindlyft.example'), ipAddress: IP, now: NOW });
  assert.deepEqual(wrong, { ok: false, code: 'INVALID_OR_EXPIRED', reason: 'WRONG_AUTH_USER' });
  const right = await redeemLinkToken(db, { token, authUser: authUser(AUTH_FOUNDER_A, 'founder.a@mindlyft.example'), ipAddress: IP, now: NOW });
  assert.equal(right.ok, true);

  // Once a Founder is linked, bootstrap is closed (idempotent refusal).
  const again = await issueLinkToken(db, { purpose: 'BOOTSTRAP', employeeId: FOUNDER_B, expectedAuthUserId: randomUUID(), ipAddress: null, now: NOW });
  assert.deepEqual(again, { ok: false, code: 'BOOTSTRAP_COMPLETED' });
});

test('bootstrap (8.3): the Founder decision is RBAC only; the legacy role text neither grants nor blocks it', async () => {
  const LEGACY = randomUUID();
  const RBAC_ONLY = randomUUID();
  const { db } = createFakeDb([
    { id: LEGACY, email: 'legacy@mindlyft.example', role: 'FOUNDER', status: 'ACTIVE', authUserId: null }, // no RBAC role
    { id: RBAC_ONLY, email: 'rbac@mindlyft.example', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: null, rbacFounder: true },
  ]);
  assert.deepEqual(
    await issueLinkToken(db, { purpose: 'BOOTSTRAP', employeeId: LEGACY, expectedAuthUserId: randomUUID(), ipAddress: null, now: NOW }),
    { ok: false, code: 'NOT_FOUNDER' },
  );
  const ok = await issueLinkToken(db, { purpose: 'BOOTSTRAP', employeeId: RBAC_ONLY, expectedAuthUserId: randomUUID(), ipAddress: null, now: NOW });
  assert.equal(ok.ok, true);
});

test('bootstrap (8.3): a linked legacy-role "Founder" without the RBAC role does not close the bootstrap; a linked RBAC Founder does, even if inactive', async () => {
  const TARGET = randomUUID();
  const fake = createFakeDb([
    { id: randomUUID(), email: 'legacy@mindlyft.example', role: 'FOUNDER', status: 'ACTIVE', authUserId: randomUUID() },
    { id: TARGET, email: 'target@mindlyft.example', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: null, rbacFounder: true },
  ]);
  const issue = () => issueLinkToken(fake.db, { purpose: 'BOOTSTRAP', employeeId: TARGET, expectedAuthUserId: randomUUID(), ipAddress: null, now: NOW });
  assert.equal((await issue()).ok, true);
  fake.state.employees.push({ id: randomUUID(), email: 'gone.founder@mindlyft.example', role: 'EMPLOYEE', status: 'INACTIVE', authUserId: randomUUID(), rbacFounder: true });
  assert.deepEqual(await issue(), { ok: false, code: 'BOOTSTRAP_COMPLETED' });
});

test('source guard (8.3): account-linking.ts never reads Employee.role', () => {
  const src = readFileSync(path.join(__dirname, 'account-linking.ts'), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(src, /\brole:\s*(true|FOUNDER|'FOUNDER')|\.role\b/);
});

// ---------- redeem ----------

test('redeem: success links the employee from the token, consumes it, audits, and hides the Auth id', async () => {
  const { db, state } = createFakeDb(baseEmployees());
  const { token } = await invite(db);
  const r = await redeemLinkToken(db, { token, authUser: authUser(), ipAddress: IP, now: NOW });
  assert.deepEqual(r, { ok: true, employeeId: EMP });
  assert.ok(!JSON.stringify(r).includes(AUTH_EMP), 'result never contains the Auth user id');
  assert.equal(state.employees.find((e) => e.id === EMP)!.authUserId, AUTH_EMP);
  const row = state.tokens[0];
  assert.deepEqual([row.usedAt?.toISOString(), row.usedByAuthUserId], [NOW.toISOString(), AUTH_EMP]);
  const link = state.audits.find((a) => a.action === 'ACCOUNT_LINK')!;
  assert.deepEqual([link.userId, link.entityId, link.ipAddress], [EMP, EMP, IP]);
  assertNoSecretsInAudit(state.audits, [token]);
});

test('redeem: email match is case-insensitive and trims whitespace', async () => {
  const { db } = createFakeDb(baseEmployees());
  const { token } = await invite(db);
  assert.equal((await redeemLinkToken(db, { token, authUser: authUser(AUTH_EMP, '  EMP.ONE@mindlyft.EXAMPLE '), ipAddress: IP, now: NOW })).ok, true);
});

test('redeem: an invitation remains bound to the target email captured at issue time', async () => {
  const { db, state } = createFakeDb(baseEmployees());
  const issued = await invite(db);
  state.employees.find((employee) => employee.id === EMP)!.email = 'changed@example.test';
  const result = await redeemLinkToken(db, { token: issued.token, authUser: authUser(AUTH_EMP, 'changed@example.test'), ipAddress: IP, now: NOW });
  assert.deepEqual(result, { ok: false, code: 'INVALID_OR_EXPIRED', reason: 'EMAIL_MISMATCH' });
});

test('redeem: invalid, unknown, expired, revoked and reused tokens are rejected generically', async () => {
  const { db, state } = createFakeDb(baseEmployees());
  const expect = async (token: unknown, reason: string, user = authUser(), now = NOW) =>
    assert.deepEqual(await redeemLinkToken(db, { token, authUser: user, ipAddress: IP, now }), { ok: false, code: 'INVALID_OR_EXPIRED', reason });

  await expect('awl_bad', 'MALFORMED_TOKEN');
  await expect(undefined, 'MALFORMED_TOKEN');
  await expect(generateLinkToken().token, 'UNKNOWN_TOKEN');

  const expiring = await invite(db);
  await expect(expiring.token, 'EXPIRED', authUser(), new Date(NOW.getTime() + LINK_TOKEN_TTL_MS));

  const revoked = await invite(db);
  assert.deepEqual(await revokeLinkTokens(db, { employeeId: EMP, actorId: FOUNDER_A, ipAddress: IP, now: NOW }), { ok: true, revoked: 1 });
  await expect(revoked.token, 'REVOKED');

  const used = await invite(db, EMP2);
  assert.equal((await redeemLinkToken(db, { token: used.token, authUser: authUser(AUTH_OTHER, 'emp.two@mindlyft.example'), ipAddress: IP, now: NOW })).ok, true);
  await expect(used.token, 'USED', authUser(randomUUID(), 'emp.two@mindlyft.example'));
  assert.equal(state.employees.find((e) => e.id === EMP)!.authUserId, null, 'no link from rejected tokens');
});

test('redeem: wrong expected Auth user, unconfirmed email and email mismatch are rejected', async () => {
  const { db, state } = createFakeDb(baseEmployees());
  const bound = await invite(db, EMP, { expectedAuthUserId: AUTH_EMP });
  const r1 = await redeemLinkToken(db, { token: bound.token, authUser: authUser(AUTH_OTHER), ipAddress: IP, now: NOW });
  assert.deepEqual(r1, { ok: false, code: 'INVALID_OR_EXPIRED', reason: 'WRONG_AUTH_USER' });

  const { token } = await invite(db);
  for (const [user, reason] of [
    [authUser(AUTH_EMP, 'emp.one@mindlyft.example', null), 'EMAIL_UNCONFIRMED'],
    [authUser(AUTH_EMP, 'emp.one@mindlyft.example', ''), 'EMAIL_UNCONFIRMED'],
    [authUser(AUTH_EMP, 'someone.else@mindlyft.example'), 'EMAIL_MISMATCH'],
    [authUser(AUTH_EMP, null), 'EMAIL_MISMATCH'],
  ] as const) {
    assert.deepEqual(await redeemLinkToken(db, { token, authUser: user, ipAddress: IP, now: NOW }), { ok: false, code: 'INVALID_OR_EXPIRED', reason });
  }
  assert.equal(state.tokens.at(-1)!.usedAt, null, 'token still unused after rejections');
});

test('redeem: inactive employee and already-linked employee are rejected', async () => {
  const employees = baseEmployees();
  const { db, state } = createFakeDb(employees);
  const { token } = await invite(db);
  state.employees.find((e) => e.id === EMP)!.status = 'INACTIVE';
  assert.deepEqual(await redeemLinkToken(db, { token, authUser: authUser(), ipAddress: IP, now: NOW }), { ok: false, code: 'INVALID_OR_EXPIRED', reason: 'EMPLOYEE_INACTIVE' });

  state.employees.find((e) => e.id === EMP)!.status = 'ACTIVE';
  state.employees.find((e) => e.id === EMP)!.authUserId = randomUUID(); // linked by another path meanwhile
  assert.deepEqual(await redeemLinkToken(db, { token, authUser: authUser(), ipAddress: IP, now: NOW }), { ok: false, code: 'INVALID_OR_EXPIRED', reason: 'EMPLOYEE_ALREADY_LINKED' });
});

test('redeem: an Auth user already linked to another employee gets CALLER_ALREADY_LINKED', async () => {
  const { db, state } = createFakeDb(baseEmployees());
  const { token } = await invite(db);
  const r = await redeemLinkToken(db, { token, authUser: authUser(AUTH_FOUNDER_A, 'emp.one@mindlyft.example'), ipAddress: IP, now: NOW });
  assert.deepEqual(r, { ok: false, code: 'CALLER_ALREADY_LINKED' });
  assert.equal(state.tokens[0].usedAt, null, 'token not consumed');
});

test('redeem (logic boundary): a token consumed between read and write is rejected and rolled back', async () => {
  const { db, state, hooks } = createFakeDb(baseEmployees());
  const { token } = await invite(db);
  hooks.beforeConsume = () => { state.tokens[0].usedAt = NOW; state.tokens[0].usedByAuthUserId = AUTH_OTHER; };
  const r = await redeemLinkToken(db, { token, authUser: authUser(), ipAddress: IP, now: NOW });
  assert.deepEqual(r, { ok: false, code: 'INVALID_OR_EXPIRED', reason: 'CONSUMED_CONCURRENTLY' });
  assert.equal(state.employees.find((e) => e.id === EMP)!.authUserId, null);
  assert.equal(state.audits.filter((a) => a.action === 'ACCOUNT_LINK').length, 0);
});

test('redeem (logic boundary): two interleaved redemptions of one token -> exactly one link', async () => {
  const { db, state } = createFakeDb(baseEmployees());
  const { token } = await invite(db);
  const results = await Promise.all([
    redeemLinkToken(db, { token, authUser: authUser(AUTH_EMP), ipAddress: IP, now: NOW }),
    redeemLinkToken(db, { token, authUser: authUser(AUTH_OTHER), ipAddress: IP, now: NOW }),
  ]);
  assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
  assert.equal(state.audits.filter((a) => a.action === 'ACCOUNT_LINK').length, 1);
  assert.ok([AUTH_EMP, AUTH_OTHER].includes(state.employees.find((e) => e.id === EMP)!.authUserId!));
});

test('redeem (logic boundary): unique-index race (P2002) rolls back the token consumption', async () => {
  const { db, state, hooks } = createFakeDb(baseEmployees());
  const { token } = await invite(db);
  // Another transaction links the same Auth user to EMP2 after our pre-check.
  hooks.beforeConsume = () => { state.employees.find((e) => e.id === EMP2)!.authUserId = AUTH_EMP; };
  const r = await redeemLinkToken(db, { token, authUser: authUser(), ipAddress: IP, now: NOW });
  assert.deepEqual(r, { ok: false, code: 'CALLER_ALREADY_LINKED' });
  assert.equal(state.tokens[0].usedAt, null, 'consumption rolled back');
  assert.equal(state.employees.find((e) => e.id === EMP)!.authUserId, null);
});

test('redeem: linking revokes the employee\'s other outstanding tokens', async () => {
  const { db, state } = createFakeDb(baseEmployees());
  const { token } = await invite(db);
  // Simulate a second outstanding token created outside the normal issue flow.
  state.tokens.push({ ...state.tokens[0], id: randomUUID(), tokenHash: 'f'.repeat(64), usedAt: null, revokedAt: null });
  assert.equal((await redeemLinkToken(db, { token, authUser: authUser(), ipAddress: IP, now: NOW })).ok, true);
  assert.ok(state.tokens[1].revokedAt);
  assert.equal(JSON.parse(state.audits.at(-1)!.details).revokedOthers, 1);
});

// ---------- revoke ----------

test('revoke: Founder only; audited only when something was revoked', async () => {
  const { db, state } = createFakeDb(baseEmployees());
  await invite(db);
  assert.deepEqual(await revokeLinkTokens(db, { employeeId: EMP, actorId: EMP2, ipAddress: IP }), { ok: false, code: 'FORBIDDEN' });
  assert.deepEqual(await revokeLinkTokens(db, { employeeId: EMP, actorId: FOUNDER_A, ipAddress: IP, now: NOW }), { ok: true, revoked: 1 });
  assert.equal(state.audits.filter((a) => a.action === 'LINK_TOKEN_REVOKE').length, 1);
  assert.deepEqual(await revokeLinkTokens(db, { employeeId: EMP, actorId: FOUNDER_A, ipAddress: IP, now: NOW }), { ok: true, revoked: 0 });
  assert.equal(state.audits.filter((a) => a.action === 'LINK_TOKEN_REVOKE').length, 1);
});

// ---------- unlink ----------

const REASON = 'Employee changed their login account';

test('unlink: removes the link, revokes tokens, audits the previous Auth id, runs SERIALIZABLE', async () => {
  const employees = baseEmployees();
  employees.find((e) => e.id === EMP)!.authUserId = AUTH_EMP;
  const { db, state, txOptions } = createFakeDb(employees);
  const r = await unlinkEmployee(db, { employeeId: EMP, actorId: FOUNDER_A, reason: `  ${REASON}  `, ipAddress: IP, now: NOW });
  assert.deepEqual(r, { ok: true });
  assert.equal(state.employees.find((e) => e.id === EMP)!.authUserId, null);
  const audit = state.audits.at(-1)!;
  assert.equal(audit.action, 'ACCOUNT_UNLINK');
  assert.equal(audit.userId, FOUNDER_A);
  assert.deepEqual(JSON.parse(audit.details), { reason: REASON, previousAuthUserId: AUTH_EMP, revokedTokens: 0 });
  assert.deepEqual(txOptions.at(-1), { isolationLevel: 'Serializable' });
});

test('unlink: self-unlink, missing reason, non-founder actor, unlinked target are refused', async () => {
  const employees = baseEmployees();
  employees.find((e) => e.id === EMP)!.authUserId = AUTH_EMP;
  const { db, state } = createFakeDb(employees);
  const unlink = (employeeId: string, actorId: string, reason: unknown = REASON) =>
    unlinkEmployee(db, { employeeId, actorId, reason, ipAddress: IP, now: NOW });
  assert.deepEqual(await unlink(FOUNDER_A, FOUNDER_A), { ok: false, code: 'SELF_UNLINK' });
  assert.deepEqual(await unlink(EMP, FOUNDER_A, 'too short'), { ok: false, code: 'INVALID_INPUT' });
  assert.deepEqual(await unlink(EMP, FOUNDER_A, 'x'.repeat(501)), { ok: false, code: 'INVALID_INPUT' });
  assert.deepEqual(await unlink(EMP, FOUNDER_A, null), { ok: false, code: 'INVALID_INPUT' }); // missing reason
  assert.deepEqual(await unlink(EMP, EMP2), { ok: false, code: 'FORBIDDEN' });
  assert.deepEqual(await unlink(EMP2, FOUNDER_A), { ok: false, code: 'NOT_LINKED' });
  assert.deepEqual(await unlink(randomUUID(), FOUNDER_A), { ok: false, code: 'NOT_FOUND' });
  assert.equal(state.audits.length, 0);
  assert.equal(state.employees.find((e) => e.id === EMP)!.authUserId, AUTH_EMP);
});

test('unlink: the last ACTIVE linked Founder can never be unlinked (concurrent-unlink guard)', async () => {
  const employees = baseEmployees();
  employees.find((e) => e.id === FOUNDER_B)!.authUserId = randomUUID();
  const { db, state, hooks } = createFakeDb(employees);
  // Simulate the actor (Founder A) being unlinked by a concurrent transaction before the count.
  hooks.beforeFounderCount = () => { state.employees.find((e) => e.id === FOUNDER_A)!.authUserId = null; hooks.beforeFounderCount = undefined; };
  const r = await unlinkEmployee(db, { employeeId: FOUNDER_B, actorId: FOUNDER_A, reason: REASON, ipAddress: IP, now: NOW });
  assert.deepEqual(r, { ok: false, code: 'LAST_FOUNDER' });
  assert.notEqual(state.employees.find((e) => e.id === FOUNDER_B)!.authUserId, null, 'rolled back');
  assert.equal(state.audits.length, 0);
});

test('unlink: actor and target rows are locked first, in id order, before any read or write', async () => {
  const employees = baseEmployees();
  employees.find((e) => e.id === EMP)!.authUserId = AUTH_EMP;
  const { db, rawCalls } = createFakeDb(employees);
  assert.deepEqual(await unlinkEmployee(db, { employeeId: EMP, actorId: FOUNDER_A, reason: REASON, ipAddress: IP, now: NOW }), { ok: true });
  // The row lock is the FIRST statement; the RBAC authority re-check and the Founder count follow it (8.0).
  assert.equal(rawCalls[0].sql, 'SELECT "id" FROM "Employee" WHERE "id" = ANY(?::uuid[]) ORDER BY "id" FOR UPDATE');
  assert.ok(rawCalls[1].sql.includes('rbac_holds_code'), 'authority re-check right after the lock');
  assert.ok(rawCalls.slice(1).every((c) => !c.sql.includes('FOR UPDATE')), 'no further locks');
  assert.deepEqual(rawCalls[0].values, [[EMP, FOUNDER_A].sort()]);
  // Same pair in the opposite roles locks in the same order.
  const reversed = createFakeDb(baseEmployees().map((e) => (e.id === FOUNDER_A ? { ...e, authUserId: randomUUID() } : e)));
  await unlinkEmployee(reversed.db, { employeeId: FOUNDER_A, actorId: EMP, reason: REASON, ipAddress: IP, now: NOW });
  assert.deepEqual(reversed.rawCalls[0].values, [[EMP, FOUNDER_A].sort()]);
});

test('unlink: PostgreSQL concurrency aborts (40001, 40P01) are reported as CONFLICT', async () => {
  const aborts: unknown[] = [
    Object.assign(new Error('Transaction failed due to a write conflict or a deadlock'), { code: 'P2034' }),
    Object.assign(new Error('Raw query failed. Code: `40P01`'), { code: 'P2010', meta: { code: '40P01' } }),
    Object.assign(new Error('Raw query failed. Code: `40001`'), { code: 'P2010', meta: { code: '40001' } }),
    new Error('ConnectorError { kind: QueryError(PostgresError { code: "40P01", message: "deadlock detected" }) }'),
    new Error('ConnectorError { kind: QueryError(PostgresError { code: "40001", message: "could not serialize access" }) }'),
  ];
  for (const error of aborts) {
    const db: LinkingDb = { $transaction: async () => { throw error; } };
    const r = await unlinkEmployee(db, { employeeId: EMP, actorId: FOUNDER_A, reason: REASON, ipAddress: IP });
    assert.deepEqual(r, { ok: false, code: 'CONFLICT' }, (error as Error).message);
  }
});

test('unlink: other database errors are not disguised as CONFLICT', async () => {
  const others: unknown[] = [
    Object.assign(new Error('Raw query failed. Code: `23505`'), { code: 'P2010', meta: { code: '23505' } }),
    new Error('ConnectorError { kind: QueryError(PostgresError { code: "57014", message: "canceling statement" }) }'),
    Object.assign(new Error('connection refused'), { code: 'P1001' }),
  ];
  for (const error of others) {
    const db: LinkingDb = { $transaction: async () => { throw error; } };
    await assert.rejects(unlinkEmployee(db, { employeeId: EMP, actorId: FOUNDER_A, reason: REASON, ipAddress: IP }), (e) => e === error);
  }
});

test('audit history: unlink and relink append records; earlier records are never modified', async () => {
  const { db, state } = createFakeDb(baseEmployees());
  const first = await invite(db);
  await redeemLinkToken(db, { token: first.token, authUser: authUser(), ipAddress: IP, now: NOW });
  const snapshot = state.audits.map((a) => ({ ...a }));
  await unlinkEmployee(db, { employeeId: EMP, actorId: FOUNDER_A, reason: REASON, ipAddress: IP, now: NOW });
  const second = await invite(db);
  await redeemLinkToken(db, { token: second.token, authUser: authUser(), ipAddress: IP, now: NOW });
  assert.deepEqual(state.audits.slice(0, snapshot.length), snapshot);
  assert.deepEqual(state.audits.map((a) => a.action), ['LINK_TOKEN_ISSUE', 'ACCOUNT_LINK', 'ACCOUNT_UNLINK', 'LINK_TOKEN_ISSUE', 'ACCOUNT_LINK']);
  assertNoSecretsInAudit(state.audits, [first.token, second.token]);
});

// ---------- status ----------

test('status: reports linked state and the pending invitation, never the Auth user id or token', async () => {
  const { db } = createFakeDb(baseEmployees());
  const before = await getLinkStatus(db, { employeeId: EMP, now: NOW });
  assert.ok(before.ok);
  assert.equal(before.status.linked, false);
  assert.equal(before.status.pendingLink, null);

  const issued = await invite(db);
  const pending = await getLinkStatus(db, { employeeId: EMP, now: NOW });
  assert.ok(pending.ok);
  assert.deepEqual(pending.status.pendingLink, { purpose: 'INVITE', expiresAt: issued.expiresAt });
  const expired = await getLinkStatus(db, { employeeId: EMP, now: new Date(issued.expiresAt.getTime() + 1) });
  assert.ok(expired.ok);
  assert.equal(expired.status.pendingLink, null, 'expired invitations are not pending');

  await redeemLinkToken(db, { token: issued.token, authUser: authUser(), ipAddress: IP, now: NOW });
  const linked = await getLinkStatus(db, { employeeId: EMP, now: NOW });
  assert.ok(linked.ok);
  assert.equal(linked.status.linked, true);
  assert.equal(linked.status.pendingLink, null);
  const serialized = JSON.stringify(linked);
  for (const secret of [AUTH_EMP, issued.token, hashLinkToken(issued.token)]) assert.ok(!serialized.includes(secret));
});

test('status: malformed and unknown employee ids', async () => {
  const { db } = createFakeDb(baseEmployees());
  assert.deepEqual(await getLinkStatus(db, { employeeId: 'ML-F01' }), { ok: false, code: 'INVALID_INPUT' });
  assert.deepEqual(await getLinkStatus(db, { employeeId: randomUUID() }), { ok: false, code: 'NOT_FOUND' });
});

// ---------- list ----------

test('list: empty employee table returns an empty list', async () => {
  const { db } = createFakeDb([]);
  assert.deepEqual(await listLinkStatuses(db, { now: NOW }), []);
});

test('list: every employee with email, link state and only truly pending invitations', async () => {
  const employees = baseEmployees().map((e, i) => ({ ...e, employeeId: `ML-${String(9 - i).padStart(2, '0')}`, name: `Person ${i}` }));
  employees.find((e) => e.id === EMP2)!.authUserId = AUTH_OTHER;
  const { db, state } = createFakeDb(employees);
  const tok = (employeeId: string, purpose: string, extra: Record<string, unknown> = {}) =>
    state.tokens.push({ id: randomUUID(), employeeId, tokenHash: randomUUID(), purpose, expectedAuthUserId: purpose === 'BOOTSTRAP' ? AUTH_FOUNDER_A : null, issuedById: null, boundEmail: purpose === 'INVITE' ? 'emp.one@mindlyft.example' : null, expiresAt: new Date(NOW.getTime() + 60_000), usedAt: null, usedByAuthUserId: null, revokedAt: null, createdAt: NOW, ...extra });
  tok(EMP, 'INVITE');                                                   // pending invite
  tok(FOUNDER_B, 'BOOTSTRAP');                                          // pending bootstrap
  tok(INACTIVE, 'INVITE', { expiresAt: new Date(NOW.getTime() - 1) }); // expired
  tok(INACTIVE, 'INVITE', { expiresAt: NOW });                          // expires exactly now: not pending
  tok(EMP2, 'INVITE', { revokedAt: NOW });                              // revoked
  tok(FOUNDER_A, 'INVITE', { usedAt: NOW, usedByAuthUserId: AUTH_FOUNDER_A }); // used

  const list = await listLinkStatuses(db, { now: NOW });
  assert.deepEqual(list.map((r) => r.employeeCode), ['ML-05', 'ML-06', 'ML-07', 'ML-08', 'ML-09'], 'ordered by employee code');
  const byId = new Map(list.map((r) => [r.employeeId, r]));
  assert.deepEqual(byId.get(EMP), { employeeId: EMP, employeeCode: 'ML-07', name: 'Person 2', email: 'Emp.One@MindLyft.example', employeeStatus: 'ACTIVE', linked: false, pendingLink: { purpose: 'INVITE', expiresAt: new Date(NOW.getTime() + 60_000) } });
  assert.deepEqual(byId.get(FOUNDER_B)!.pendingLink?.purpose, 'BOOTSTRAP');
  assert.equal(byId.get(INACTIVE)!.pendingLink, null);
  assert.equal(byId.get(INACTIVE)!.employeeStatus, 'INACTIVE');
  assert.equal(byId.get(EMP2)!.pendingLink, null);
  assert.equal(byId.get(EMP2)!.linked, true);
  assert.equal(byId.get(FOUNDER_A)!.pendingLink, null);
  assert.equal(byId.get(FOUNDER_A)!.linked, true);
  const serialized = JSON.stringify(list);
  for (const secret of [AUTH_FOUNDER_A, AUTH_OTHER, ...state.tokens.map((t) => t.tokenHash)]) assert.ok(!serialized.includes(secret));
  for (const row of list) assert.deepEqual(Object.keys(row).sort(), ['email', 'employeeCode', 'employeeId', 'employeeStatus', 'linked', 'name', 'pendingLink']);
});

test('list: the supplied now is used for every expiry check', async () => {
  const { db } = createFakeDb(baseEmployees());
  const issued = await invite(db);
  assert.notEqual((await listLinkStatuses(db, { now: new Date(issued.expiresAt.getTime() - 1) })).find((r) => r.employeeId === EMP)!.pendingLink, null);
  assert.equal((await listLinkStatuses(db, { now: issued.expiresAt })).find((r) => r.employeeId === EMP)!.pendingLink, null);
});

// ---------- Milestone 8.0: RBAC authority re-checked inside the transaction ----------

const ELEVATED: string = randomUUID();
const LEGACY_ONLY: string = randomUUID();
const ADMIN_LIKE: string = randomUUID();
const rbacEmployees = (): Emp[] => [
  ...baseEmployees(),
  // DIRECTOR + ELEVATED_DIRECTOR bundle: holds accounts.link.manage, is not a Founder.
  { id: ELEVATED, email: 'elevated@mindlyft.example', role: 'DIRECTOR', status: 'ACTIVE', authUserId: randomUUID(), linkManage: true },
  // Legacy role text FOUNDER, linked and ACTIVE, but no RBAC Founder role: must grant nothing.
  { id: LEGACY_ONLY, email: 'legacy@mindlyft.example', role: 'FOUNDER', status: 'ACTIVE', authUserId: randomUUID() },
  // Admin-like: linked and active but without accounts.link.manage.
  { id: ADMIN_LIKE, email: 'admin@mindlyft.example', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: randomUUID() },
];
const issueAs = (db: LinkingDb, issuedById: string, employeeId = EMP) =>
  issueLinkToken(db, { purpose: 'INVITE', employeeId, issuedById, ipAddress: IP, now: NOW });

test('8.0 issue: RBAC Founder and ELEVATED_DIRECTOR may issue; legacy FOUNDER text, admin-like, demo, unverified, inactive and unlinked may not', async () => {
  const employees = rbacEmployees();
  employees.push(
    { id: randomUUID(), email: 'demo@x.example', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: randomUUID(), linkManage: true, isDemo: true },
    { id: randomUUID(), email: 'unver@x.example', role: 'EMPLOYEE', status: 'ACTIVE', authUserId: randomUUID(), linkManage: true, verified: false },
    { id: randomUUID(), email: 'inact@x.example', role: 'EMPLOYEE', status: 'INACTIVE', authUserId: randomUUID(), linkManage: true },
  );
  const { db, state } = createFakeDb(employees);
  for (const actor of [LEGACY_ONLY, ADMIN_LIKE, FOUNDER_B, ...employees.slice(-3).map((e) => e.id)]) {
    assert.deepEqual(await issueAs(db, actor), { ok: false, code: 'FORBIDDEN' }, actor);
  }
  assert.equal(state.tokens.length + state.audits.length, 0, 'refusals write nothing');
  assert.equal((await issueAs(db, FOUNDER_A)).ok, true);
  assert.equal((await issueAs(db, ELEVATED, EMP2)).ok, true);
  assert.deepEqual(state.audits.map((a) => [a.action, a.userId]), [['LINK_TOKEN_ISSUE', FOUNDER_A], ['LINK_TOKEN_ISSUE', ELEVATED]]);
});

test('8.0 Founder target: ELEVATED_DIRECTOR cannot issue, revoke or unlink for a Founder; nothing is written', async () => {
  const employees = rbacEmployees();
  const { db, state } = createFakeDb(employees);
  assert.equal((await issueAs(db, FOUNDER_A, FOUNDER_B)).ok, true, 'a Founder may invite the other (unlinked) Founder');
  const before = { tokens: state.tokens.map((t) => ({ ...t })), audits: state.audits.length };
  assert.deepEqual(await issueAs(db, ELEVATED, FOUNDER_B), { ok: false, code: 'FORBIDDEN' });
  assert.deepEqual(await revokeLinkTokens(db, { employeeId: FOUNDER_B, actorId: ELEVATED, ipAddress: IP, now: NOW }), { ok: false, code: 'FORBIDDEN' });
  assert.deepEqual(await unlinkEmployee(db, { employeeId: FOUNDER_A, actorId: ELEVATED, reason: REASON, ipAddress: IP, now: NOW }), { ok: false, code: 'FORBIDDEN' });
  assert.deepEqual(state.tokens, before.tokens, 'no token issued or revoked');
  assert.equal(state.audits.length, before.audits, 'no audit entry');
  assert.notEqual(state.employees.find((e) => e.id === FOUNDER_A)!.authUserId, null, 'Founder still linked');
});

test('8.0 race: permission removed after the route check is caught by the in-transaction re-check (rolled back)', async () => {
  const employees = rbacEmployees();
  employees.find((e) => e.id === EMP)!.authUserId = AUTH_EMP;
  for (const op of ['issue', 'revoke', 'unlink'] as const) {
    const { db, state, hooks } = createFakeDb(employees.map((e) => ({ ...e })));
    if (op === 'revoke') await issueAs(db, ELEVATED, EMP2);
    const audits = state.audits.length;
    const tokens = JSON.stringify(state.tokens);
    hooks.beforeAuthority = () => { state.employees.find((e) => e.id === ELEVATED)!.linkManage = false; };
    const r = op === 'issue' ? await issueAs(db, ELEVATED, EMP2)
      : op === 'revoke' ? await revokeLinkTokens(db, { employeeId: EMP2, actorId: ELEVATED, ipAddress: IP, now: NOW })
      : await unlinkEmployee(db, { employeeId: EMP, actorId: ELEVATED, reason: REASON, ipAddress: IP, now: NOW });
    assert.deepEqual(r, { ok: false, code: 'FORBIDDEN' }, op);
    assert.equal(state.audits.length, audits, `${op}: no audit`);
    assert.equal(JSON.stringify(state.tokens), tokens, `${op}: tokens unchanged`);
    assert.equal(state.employees.find((e) => e.id === EMP)!.authUserId, AUTH_EMP, `${op}: link unchanged`);
  }
});

test('8.0 LAST_FOUNDER counts only ACTIVE, linked RBAC Founders', async () => {
  const unlinkAs = (db: LinkingDb, employeeId: string, actorId: string) => unlinkEmployee(db, { employeeId, actorId, reason: REASON, ipAddress: IP, now: NOW });
  // (1) Two active linked RBAC Founders: one may unlink the other.
  {
    const employees = rbacEmployees();
    employees.find((e) => e.id === FOUNDER_B)!.authUserId = randomUUID();
    const { db } = createFakeDb(employees);
    assert.deepEqual(await unlinkAs(db, FOUNDER_B, FOUNDER_A), { ok: true });
  }
  // (2) The last active linked RBAC Founder cannot be removed, even with a legacy-FOUNDER (text only), an
  //     inactive Founder and an unlinked Founder around: none of them counts.
  {
    const employees = rbacEmployees();
    employees.find((e) => e.id === FOUNDER_B)!.authUserId = randomUUID();
    employees.push({ id: randomUUID(), email: 'old@x.example', role: 'FOUNDER', status: 'INACTIVE', authUserId: randomUUID(), rbacFounder: true });
    const { db, state, hooks } = createFakeDb(employees);
    // Founder A is concurrently unlinked before the count (simulated), so B would be the last one.
    hooks.beforeFounderCount = () => { state.employees.find((e) => e.id === FOUNDER_A)!.authUserId = null; hooks.beforeFounderCount = undefined; };
    assert.deepEqual(await unlinkAs(db, FOUNDER_B, FOUNDER_A), { ok: false, code: 'LAST_FOUNDER' });
    assert.notEqual(state.employees.find((e) => e.id === FOUNDER_B)!.authUserId, null, 'rolled back');
    assert.equal(state.audits.length, 0);
  }
  // (3) A legacy-FOUNDER-text employee is not a Founder: with only one RBAC Founder linked, unlinking an ordinary
  //     employee is fine, but nothing makes the legacy employee count.
  {
    const employees = rbacEmployees();
    employees.find((e) => e.id === EMP)!.authUserId = AUTH_EMP;
    const { db } = createFakeDb(employees);
    assert.deepEqual(await unlinkAs(db, EMP, FOUNDER_A), { ok: true });
    assert.deepEqual(await unlinkAs(db, LEGACY_ONLY, ELEVATED), { ok: true }, 'legacy FOUNDER text is an ordinary target');
  }
  // (4) No ACTIVE linked RBAC Founder at all (e.g. before 7D): every unlink is refused as LAST_FOUNDER.
  {
    const employees = rbacEmployees().map((e) => (e.id === FOUNDER_A ? { ...e, status: 'INACTIVE' } : e));
    employees.find((e) => e.id === EMP)!.authUserId = AUTH_EMP;
    const { db } = createFakeDb(employees);
    assert.deepEqual(await unlinkAs(db, EMP, ELEVATED), { ok: false, code: 'LAST_FOUNDER' });
  }
});

test('8.0 the Founder may administer non-Founder accounts; self-unlink stays refused', async () => {
  const employees = rbacEmployees();
  employees.find((e) => e.id === EMP)!.authUserId = AUTH_EMP;
  const { db } = createFakeDb(employees);
  assert.deepEqual(await unlinkEmployee(db, { employeeId: FOUNDER_A, actorId: FOUNDER_A, reason: REASON, ipAddress: IP, now: NOW }), { ok: false, code: 'SELF_UNLINK' });
  assert.deepEqual(await unlinkEmployee(db, { employeeId: EMP, actorId: FOUNDER_A, reason: REASON, ipAddress: IP, now: NOW }), { ok: true });
  assert.equal((await revokeLinkTokens(db, { employeeId: FOUNDER_B, actorId: FOUNDER_A, ipAddress: IP, now: NOW })).ok, true, 'Founder may revoke Founder invitations');
});
