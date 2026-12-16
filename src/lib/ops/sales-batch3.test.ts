import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { RawActorData, ActorContext } from '../authz-core';
import { loadActorContext } from '../authz-core';
import type { OpsDb } from './core';
import { handleSalesAnalytics, handleSalesTargets } from './sales-batch3';

const ACTOR = randomUUID(); const OTHER = randomUUID();
function actor(scope: 'OWN' | 'ORG'): ActorContext {
  const raw: RawActorData = { actor: { id: ACTOR, status: 'ACTIVE', isDemo: false, identityVerified: true, demoIdentity: false }, roles: [], bundles: [], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] }, holdings: ['sales.view', 'sales.manage'].map((permission) => ({ source: 'grant', sourceCode: null, permission, scope, isSensitive: false })) };
  const result = loadActorContext(ACTOR, raw); assert.ok(result.ok); return result.ctx;
}
function request(method: string, url: string, body?: unknown) { return new Request(`http://localhost${url}`, { method, headers: method === 'GET' ? {} : { origin: 'http://localhost', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }

function mockDb() {
  const calls: { model: string; method: string; args: unknown }[] = [];
  const leads = [{ id: randomUUID(), clientName: 'Scoped account', pillar: 'INNOVATION', leadSource: 'WEBSITE', currentStage: 'NEGOTIATION', estimatedDealAmount: new Prisma.Decimal('20.2500'), currency: 'USD', createdAt: new Date(), assignedToId: ACTOR, assignedTo: { name: 'Sales Employee' }, closures: [], proposal: null }];
  const db = new Proxy({}, { get(_target, model: string) {
    if (model === '$transaction') return (fn: (tx: unknown) => unknown) => fn(db);
    return new Proxy({}, { get(_t, method: string) { return async (args: unknown) => { calls.push({ model, method, args }); if (model === 'salesLead' && method === 'findMany') return leads; if (method === 'findMany') return []; if (method === 'count') return 0; return null; }; } });
  } });
  return { db: db as OpsDb, calls };
}
const deps = (ctx: ActorContext, db: OpsDb) => ({ authorize: async () => ({ ok: true as const, ctx }), db });

test('SAL-008/009: Employee analytics query is assignment scoped and currencies are not combined', async () => {
  const mock = mockDb();
  const response = await handleSalesAnalytics(request('GET', '/api/sales/analytics?year=2026&month=12'), deps(actor('OWN'), mock.db));
  assert.equal(response.status, 200);
  const args = mock.calls.find((call) => call.model === 'salesLead' && call.method === 'findMany')?.args as { where: { assignedToId: string } };
  assert.equal(args.where.assignedToId, ACTOR);
  const payload = await response.json() as { scope: string; measures: { estimatedDealValue: Record<string, string> }; pipeline: { total: number } };
  assert.equal(payload.scope, 'OWN'); assert.deepEqual(payload.measures.estimatedDealValue, { USD: '20.2500' }); assert.equal(payload.pipeline.total, 1);
});

test('SAL-008/009: Employee cannot request another owner or manage organization targets', async () => {
  const mock = mockDb();
  const analytics = await handleSalesAnalytics(request('GET', `/api/sales/analytics?ownerId=${OTHER}`), deps(actor('OWN'), mock.db));
  assert.equal(analytics.status, 403);
  const target = await handleSalesTargets(request('POST', '/api/sales/targets', {}), deps(actor('OWN'), mock.db));
  assert.equal(target.status, 403);
});

test('SAL-008 migration declares currency, fixed precision, month scope and organization app policy', async () => {
  const { readFileSync } = await import('node:fs'); const { resolve } = await import('node:path');
  const sql = readFileSync(resolve(process.cwd(), 'prisma/migrations/20261227100000_sales_batch3_targets_analytics/migration.sql'), 'utf8');
  assert.match(sql, /numeric\(19,4\)/i); assert.match(sql, /"periodYear"/); assert.match(sql, /"periodMonth"/); assert.match(sql, /"currency" text NOT NULL/); assert.match(sql, /CREATE POLICY awfishub_app_all/); assert.doesNotMatch(sql, /awfishub_t_app|awfishub_runtime/i);
});
