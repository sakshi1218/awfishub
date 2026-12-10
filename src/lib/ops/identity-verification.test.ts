import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadActorContext, type ActorContext, type ContextResult, type RawActorData } from '../authz-core';
import { handleGetEmployeeIdentityVerification, handleVerifyEmployeeIdentity } from './identity-verification';
import type { OpsDb } from './core';

const ORIGIN = 'http://localhost:3000';
const EMPLOYEE_ID = '22222222-2222-4222-8222-222222222222';

function context(role: 'FOUNDER' | 'ADMIN' | 'MANAGER' | 'EMPLOYEE', actorId = randomUUID()): ActorContext {
  const data: RawActorData = {
    actor: { id: actorId, status: 'ACTIVE', isDemo: false, identityVerified: true, demoIdentity: false },
    roles: role === 'EMPLOYEE' ? [] : [{ code: role, isProtected: role === 'FOUNDER' }],
    bundles: [],
    holdings: [],
    departmentGrants: [],
    relations: { directReportIds: [], reportingTreeIds: [] },
  };
  const result = loadActorContext(data.actor.id, data);
  assert.ok(result.ok);
  return result.ctx;
}

function fixture(options: { isDemo?: boolean; status?: string; verified?: boolean; auditFails?: boolean } = {}) {
  let state = { verified: options.verified ?? false, auditCount: 0 };
  let queue = Promise.resolve();
  const employeeUpdates: unknown[] = [];
  const auditEntries: unknown[] = [];
  const tx = {
    $queryRawUnsafe: async () => [{ id: EMPLOYEE_ID }],
    $queryRaw: async () => [{ id: EMPLOYEE_ID, isDemo: options.isDemo ?? false, identityVerified: state.verified, status: options.status ?? 'ACTIVE', isFounder: false }],
    employee: {
      findUnique: async () => ({ id: EMPLOYEE_ID, status: options.status ?? 'ACTIVE', isDemo: options.isDemo ?? false, identityVerifiedAt: state.verified ? new Date('2026-12-09T10:00:00.000Z') : null }),
      updateMany: async (args: { where: { identityVerifiedAt: null }; data: unknown }) => {
        employeeUpdates.push(args);
        const { where } = args;
        if (state.verified || where.identityVerifiedAt !== null) return { count: 0 };
        state.verified = true;
        return { count: 1 };
      },
    },
    auditLog: { create: async (args: unknown) => {
      if (options.auditFails) throw new Error('audit insert failed');
      auditEntries.push(args);
      state.auditCount++;
      return { id: randomUUID() };
    } },
  };
  const db = {
    employee: { findUnique: async () => ({ id: EMPLOYEE_ID, status: options.status ?? 'ACTIVE', isDemo: options.isDemo ?? false, identityVerifiedAt: state.verified ? new Date('2026-12-09T10:00:00.000Z') : null }) },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      let release!: () => void;
      const previous = queue;
      queue = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      const before = { ...state };
      try {
        return await fn(tx);
      } catch (error) {
        state = before;
        throw error;
      } finally {
        release();
      }
    },
  } as unknown as OpsDb;
  const as = (ctx: ActorContext | null) => ({
    db,
    authorize: async (): Promise<ContextResult> => ctx
      ? { ok: true, ctx }
      : { ok: false, status: 401, error: 'Sign in is required.' },
  });
  const request = (body: unknown = { reason: 'QA identity verification review' }) => new Request(`${ORIGIN}/api/rbac/employees/${EMPLOYEE_ID}/verify-identity`, {
    method: 'POST', headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return { db, as, request, getState: () => ({ ...state }), employeeUpdates, auditEntries };
}

test('identity verification: authenticated Founder verifies an active non-demo employee and writes one audit row', async () => {
  const f = fixture();
  const founder = context('FOUNDER');
  const response = await handleVerifyEmployeeIdentity(f.request(), EMPLOYEE_ID, f.as(founder));
  assert.equal(response.status, 200);
  assert.deepEqual(f.getState(), { verified: true, auditCount: 1 });
  assert.deepEqual(Object.keys((f.employeeUpdates[0] as { data: Record<string, unknown> }).data).sort(), ['identityVerifiedAt', 'identityVerifiedById']);
  const auditData = (f.auditEntries[0] as { data: Record<string, unknown> }).data;
  assert.equal(auditData.userId, founder.actorId);
  assert.equal(auditData.action, 'EMPLOYEE_IDENTITY_VERIFY');
  assert.equal(auditData.entity, 'Employee');
  assert.equal(auditData.entityId, EMPLOYEE_ID);
  assert.match(JSON.parse(auditData.details as string).reason, /QA identity verification/);
});

test('identity verification: anonymous requests are denied before database access', async () => {
  const f = fixture();
  const response = await handleVerifyEmployeeIdentity(f.request(), EMPLOYEE_ID, f.as(null));
  assert.equal(response.status, 401);
  assert.deepEqual(f.getState(), { verified: false, auditCount: 0 });
});

test('identity verification status: only an eligible Founder can read it', async () => {
  const f = fixture();
  const allowed = await handleGetEmployeeIdentityVerification(EMPLOYEE_ID, f.as(context('FOUNDER')));
  assert.equal(allowed.status, 200);
  const payload = await allowed.json();
  assert.equal(payload.eligible, true);
  assert.equal(payload.identityVerifiedAt, null);
  assert.equal('authUserId' in payload, false);
  assert.equal((await handleGetEmployeeIdentityVerification(EMPLOYEE_ID, f.as(context('ADMIN')))).status, 403);
  assert.equal((await handleGetEmployeeIdentityVerification(EMPLOYEE_ID, f.as(null))).status, 401);
});

for (const role of ['EMPLOYEE', 'MANAGER', 'ADMIN'] as const) {
  test(`identity verification: ${role} is denied`, async () => {
    const f = fixture();
    const response = await handleVerifyEmployeeIdentity(f.request(), EMPLOYEE_ID, f.as(context(role)));
    assert.equal(response.status, 403);
    assert.deepEqual(f.getState(), { verified: false, auditCount: 0 });
  });
}

test('identity verification: malformed employee ids are rejected', async () => {
  const f = fixture();
  const response = await handleVerifyEmployeeIdentity(f.request(), 'not-a-uuid', f.as(context('FOUNDER')));
  assert.equal(response.status, 404);
  assert.deepEqual(f.getState(), { verified: false, auditCount: 0 });
});

test('identity verification: Founder cannot verify their own identity', async () => {
  const f = fixture();
  const response = await handleVerifyEmployeeIdentity(f.request(), EMPLOYEE_ID, f.as(context('FOUNDER', EMPLOYEE_ID)));
  assert.equal(response.status, 403);
  assert.deepEqual(f.getState(), { verified: false, auditCount: 0 });
});

test('identity verification: cross-site requests are rejected before authorization', async () => {
  const f = fixture();
  const request = new Request(`${ORIGIN}/api/rbac/employees/${EMPLOYEE_ID}/verify-identity`, {
    method: 'POST', headers: { origin: 'https://attacker.invalid', 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'Test' }),
  });
  const response = await handleVerifyEmployeeIdentity(request, EMPLOYEE_ID, f.as(context('FOUNDER')));
  assert.equal(response.status, 403);
  assert.deepEqual(f.getState(), { verified: false, auditCount: 0 });
});

test('identity verification: inactive and demo employees are ineligible', async () => {
  for (const options of [{ status: 'INACTIVE' }, { isDemo: true }]) {
    const f = fixture(options);
    const response = await handleVerifyEmployeeIdentity(f.request(), EMPLOYEE_ID, f.as(context('FOUNDER')));
    assert.equal(response.status, 422);
    assert.deepEqual(f.getState(), { verified: false, auditCount: 0 });
  }
});

test('identity verification: repeat attempts conflict without duplicate audit entries', async () => {
  const f = fixture();
  const deps = f.as(context('FOUNDER'));
  assert.equal((await handleVerifyEmployeeIdentity(f.request(), EMPLOYEE_ID, deps)).status, 200);
  assert.equal((await handleVerifyEmployeeIdentity(f.request(), EMPLOYEE_ID, deps)).status, 409);
  assert.deepEqual(f.getState(), { verified: true, auditCount: 1 });
});

test('identity verification: concurrent requests produce one verification and one audit entry', async () => {
  const f = fixture();
  const deps = f.as(context('FOUNDER'));
  const results = await Promise.all([
    handleVerifyEmployeeIdentity(f.request(), EMPLOYEE_ID, deps),
    handleVerifyEmployeeIdentity(f.request(), EMPLOYEE_ID, deps),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  assert.deepEqual(f.getState(), { verified: true, auditCount: 1 });
});

test('identity verification: audit failure rolls back the verification update', async () => {
  const f = fixture({ auditFails: true });
  const response = await handleVerifyEmployeeIdentity(f.request(), EMPLOYEE_ID, f.as(context('FOUNDER')));
  assert.equal(response.status, 503);
  assert.deepEqual(f.getState(), { verified: false, auditCount: 0 });
});

test('identity verification: request cannot provide actor, role, or verification fields', async () => {
  const f = fixture();
  const response = await handleVerifyEmployeeIdentity(f.request({
    reason: 'QA identity verification review', actorId: randomUUID(), role: 'FOUNDER', identityVerifiedAt: new Date().toISOString(),
  }), EMPLOYEE_ID, f.as(context('FOUNDER')));
  assert.equal(response.status, 400);
  assert.deepEqual(f.getState(), { verified: false, auditCount: 0 });
});

test('identity verification: request requires a meaningful reason', async () => {
  const f = fixture();
  const response = await handleVerifyEmployeeIdentity(f.request({ reason: 'x' }), EMPLOYEE_ID, f.as(context('FOUNDER')));
  assert.equal(response.status, 400);
  assert.deepEqual(f.getState(), { verified: false, auditCount: 0 });
});
