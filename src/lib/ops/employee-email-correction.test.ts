import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadActorContext, type ActorContext, type ContextResult, type RawActorData } from '../authz-core';
import { handleCorrectEmployeeEmail } from './employee-email-correction';
import type { OpsDb } from './core';

const ORIGIN = 'http://localhost:3000';
const EMPLOYEE_ID = '22222222-2222-4222-8222-222222222222';

function context(role: 'FOUNDER' | 'ADMIN' | 'HR', actorId = randomUUID()): ActorContext {
  const data: RawActorData = {
    actor: { id: actorId, status: 'ACTIVE', isDemo: false, identityVerified: true, demoIdentity: false },
    roles: [{ code: role, isProtected: role === 'FOUNDER' }], bundles: [], holdings: [], departmentGrants: [],
    relations: { directReportIds: [], reportingTreeIds: [] },
  };
  const result = loadActorContext(actorId, data);
  assert.ok(result.ok);
  return result.ctx;
}

function fixture(options: { actorRole?: 'FOUNDER' | 'ADMIN' | 'HR'; target?: Partial<Record<string, unknown>>; duplicate?: boolean; activeAccess?: boolean; auditFails?: boolean; tokenCount?: number } = {}) {
  const actorId = randomUUID();
  let state = {
    email: 'old@example.test',
    identityVerifiedAt: new Date('2026-12-01T00:00:00Z') as Date | null,
    identityVerifiedById: randomUUID() as string | null,
    revokedAt: null as Date | null,
    encryptedToken: 'encrypted-payload' as string | null,
    auditCount: 0,
  };
  const updates: unknown[] = [];
  const auditRows: unknown[] = [];
  const calls: string[] = [];
  const target = { id: EMPLOYEE_ID, email: state.email, status: 'ACTIVE', authUserId: null, isDemo: false, identityVerifiedAt: state.identityVerifiedAt, isFounder: false, protectedRole: false, ...options.target };
  const tx = {
    $queryRawUnsafe: async (query: string) => {
      calls.push(query);
      if (query.includes('email-correction:actor')) return [{ id: actorId, active: true, verified: true, linked: true, founder: true }];
      if (query.includes('email-correction:target')) return [{ ...target }];
      if (query.includes('email-correction:access')) return [{ active: options.activeAccess ?? false, protectedIdentity: target.protectedRole === true }];
      if (query.includes('email-correction:duplicate')) return options.duplicate ? [{ id: randomUUID() }] : [];
      return [];
    },
    employee: { update: async (args: unknown) => { updates.push(args); return { id: EMPLOYEE_ID }; } },
    accountLinkToken: { updateMany: async (args: unknown) => { calls.push('revoke-invites'); return { count: options.tokenCount ?? 1 }; } },
    auditLog: { create: async (args: unknown) => { if (options.auditFails) throw new Error('audit unavailable'); auditRows.push(args); state.auditCount++; return { id: randomUUID() }; } },
  };
  const db = {
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const before = { ...state };
      try { return await fn(tx); } catch (error) { state = before; throw error; }
    },
  } as unknown as OpsDb;
  const data = context(options.actorRole ?? 'FOUNDER', actorId);
  const deps = { db, authorize: async (): Promise<ContextResult> => ({ ok: true, ctx: data }) };
  const request = (body: unknown = { email: ' New.User@Example.COM ', reason: 'Verified employee provided corrected address' }) => new Request(`${ORIGIN}/api/rbac/employees/${EMPLOYEE_ID}/correct-email`, {
    method: 'POST', headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { deps, request, updates, auditRows, calls, getState: () => ({ ...state }) };
}

test('Founder email correction normalizes address, revokes invitations, clears verification and audits atomically', async () => {
  const f = fixture({ tokenCount: 2 });
  const response = await handleCorrectEmployeeEmail(f.request(), EMPLOYEE_ID, f.deps);
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(f.updates.length, 1);
  assert.deepEqual(f.updates[0], { where: { id: EMPLOYEE_ID }, data: { email: 'new.user@example.com', identityVerifiedAt: null, identityVerifiedById: null }, select: { id: true } });
  assert.deepEqual(f.getState(), { email: 'old@example.test', identityVerifiedAt: new Date('2026-12-01T00:00:00Z'), identityVerifiedById: f.getState().identityVerifiedById, revokedAt: null, encryptedToken: 'encrypted-payload', auditCount: 1 });
  assert.ok(f.calls.includes('revoke-invites'));
  const audit = f.auditRows[0] as { data: { action: string; details: string } };
  assert.equal(audit.data.action, 'EMPLOYEE_EMAIL_CORRECT');
  assert.match(audit.data.details, /invalidatedInvitations/);
});

test('HR and Administrator cannot invoke Founder-only email correction', async () => {
  for (const actorRole of ['HR', 'ADMIN'] as const) {
    const f = fixture({ actorRole });
    assert.equal((await handleCorrectEmployeeEmail(f.request(), EMPLOYEE_ID, f.deps)).status, 403);
    assert.equal(f.updates.length, 0);
  }
});

test('email correction rejects malformed input, extra privileged fields and short reasons', async () => {
  for (const body of [
    { email: 'not-an-email', reason: 'Valid reason' },
    { email: 'new@example.test', reason: 'x' },
    { email: 'new@example.test', reason: 'Valid reason', identityVerifiedAt: new Date().toISOString() },
  ]) {
    const f = fixture();
    assert.equal((await handleCorrectEmployeeEmail(f.request(body), EMPLOYEE_ID, f.deps)).status, 400);
    assert.equal(f.updates.length, 0);
  }
});

test('email correction rejects linked, inactive, demo, protected and actively authorized employees', async () => {
  for (const target of [
    { authUserId: randomUUID() }, { status: 'INACTIVE' }, { isDemo: true }, { isFounder: true }, { protectedRole: true },
  ]) {
    const f = fixture({ target });
    const response = await handleCorrectEmployeeEmail(f.request(), EMPLOYEE_ID, f.deps);
    assert.equal(response.status, 409, await response.clone().text());
    assert.equal(f.updates.length, 0);
  }
  const f = fixture({ activeAccess: true });
  assert.equal((await handleCorrectEmployeeEmail(f.request(), EMPLOYEE_ID, f.deps)).status, 409);
  assert.equal(f.updates.length, 0);
});

test('case-insensitive duplicate email is refused without writes', async () => {
  const f = fixture({ duplicate: true });
  assert.equal((await handleCorrectEmployeeEmail(f.request(), EMPLOYEE_ID, f.deps)).status, 409);
  assert.equal(f.updates.length, 0);
  assert.equal(f.auditRows.length, 0);
});

test('audit failure rolls back the correction transaction', async () => {
  const f = fixture({ auditFails: true });
  assert.equal((await handleCorrectEmployeeEmail(f.request(), EMPLOYEE_ID, f.deps)).status, 503);
  assert.deepEqual(f.getState(), { email: 'old@example.test', identityVerifiedAt: new Date('2026-12-01T00:00:00Z'), identityVerifiedById: f.getState().identityVerifiedById, revokedAt: null, encryptedToken: 'encrypted-payload', auditCount: 0 });
});
