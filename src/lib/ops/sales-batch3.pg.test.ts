import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { assertFixturesClean, connectPgTest, requirePgBaseline, ownerAssignRole, PgFixtureLedger, pgTestSkip, pgTestTargets } from '../pg-test-harness';
import { loadActorData } from '../authz-data';
import { loadActorContext, type ActorContext } from '../authz-core';
import type { OpsDb } from './core';
import { createLead } from './sales';
import { handleSalesAnalytics, handleSalesTargets } from './sales-batch3';

const skip = pgTestSkip(process.env, ['owner', 'app']); const urls = skip ? {} : pgTestTargets();
let owner: PrismaClient; let app: PrismaClient; let founder = ''; let director = ''; let employee = ''; let other = '';
const ledger = new PgFixtureLedger('sales-b3'); const PREFIX = 'RBT-SAL3-'; const leads: string[] = [];
async function mkEmployee() {
  const id = randomUUID(); const code = ledger.code(PREFIX); ledger.trackEmployee(id);
  await owner.$executeRawUnsafe(`INSERT INTO public."Employee" ("id","employeeId","name","email","designation","role","status","isDemo","identityVerifiedAt","updatedAt") VALUES ($1::uuid,$2,$3,$4,'Test','EMPLOYEE','ACTIVE',false,now(),now())`, id, code, `Sales Batch3 ${code}`, `${code.toLowerCase()}@example.test`);
  return id;
}
async function context(id: string): Promise<ActorContext> { const loaded = loadActorContext(id, await loadActorData(app, id)); assert.ok(loaded.ok); return loaded.ctx; }
const db = () => app as unknown as OpsDb;
const deps = (ctx: ActorContext) => ({ authorize: async () => ({ ok: true as const, ctx }), db: db() });
const request = (method: string, url: string, body?: unknown) => new Request(`http://localhost${url}`, { method, headers: method === 'GET' ? {} : { origin: 'http://localhost', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
async function newLead(ctx: ActorContext, name: string) { const row = await createLead(db(), ctx, { clientName: name, contactPerson: 'Batch3 Contact', phone: '+91 90000 12345', email: `${randomUUID()}@example.test`, interestedService: 'SOFTWARE_LICENSING', pillar: 'INNOVATION' }, null); leads.push(row.id); return row; }

before(async () => {
  if (skip) return;
  owner = await connectPgTest('owner', urls.owner!); await requirePgBaseline(owner, 'sales-batch3', ['sales-batch3']); app = await connectPgTest('app', urls.app!);
  founder = await mkEmployee(); await owner.$executeRawUnsafe(`INSERT INTO public."EmployeeRole" ("id","employeeId","roleId","assignedById","reason","validFrom") SELECT $1::uuid,$2::uuid,r."id",NULL,'Sales Batch3 test Founder bootstrap',now()-interval '1 second' FROM public."Role" r WHERE r."code"='FOUNDER'`, randomUUID(), founder);
  director = await mkEmployee(); employee = await mkEmployee(); other = await mkEmployee();
  await ownerAssignRole(owner, director, 'SALES_DIRECTOR', founder, 'Sales Batch3 test'); await ownerAssignRole(owner, employee, 'SALES_EMPLOYEE', founder, 'Sales Batch3 test'); await ownerAssignRole(owner, other, 'SALES_EMPLOYEE', founder, 'Sales Batch3 test');
});

after(async () => {
  if (skip || !owner) return;
  const failures: string[] = [];
  try {
    try {
      const targetWhere = { OR: [{ employeeId: { in: [founder, director, employee, other] } }, { createdById: { in: [founder, director, employee, other] } }] };
      await owner.salesCommercialTarget.deleteMany({ where: targetWhere });
      assert.equal(await owner.salesCommercialTarget.count({ where: targetWhere }), 0, 'all synthetic Sales target rows must be removed');
    } catch { failures.push('commercial target fixture deletion/verification'); }
    try { await owner.salesLead.deleteMany({ where: { id: { in: leads } } }); assert.equal(await owner.salesLead.count({ where: { id: { in: leads } } }), 0); } catch { failures.push('Sales lead/dependent fixture deletion'); }
    try { assertFixturesClean(await ledger.cleanup(owner)); } catch { failures.push('employee/RBAC fixture cleanup'); }
    if (failures.length) throw new Error(`Sales Batch3 fixture cleanup failed: ${failures.join(', ')}`);
    console.log('PASS: all synthetic fixture rows removed');
  } finally { await app?.$disconnect(); await owner.$disconnect(); }
});

test('SAL-008/009: committed monthly target, decimal closed-value attainment, assignment isolation and organization-wide oversight', { skip }, async () => {
  const emp = await context(employee); const dir = await context(director); const founderCtx = await context(founder); const otherCtx = await context(other);
  const ownLead = await newLead(emp, 'Batch3 assigned opportunity'); const foreignLead = await newLead(otherCtx, 'Batch3 other owner opportunity');
  const proposal = await owner.salesProposal.create({ data: { leadId: ownLead.id, createdById: director } });
  const quote = await owner.salesQuoteVersion.create({ data: { proposalId: proposal.id, version: 1, status: 'ACCEPTED', currency: 'INR', subtotal: '1000.0000', discountAmount: '0', taxAmount: '0', total: '1000.0000', preparedById: employee, sentAt: new Date('2030-04-01T00:00:00Z'), decidedAt: new Date('2030-04-02T00:00:00Z') } });
  await owner.salesDealClosure.create({ data: { leadId: ownLead.id, quoteVersionId: quote.id, closedDealValue: '1250.5000', currency: 'INR', closedAt: new Date('2030-04-15T08:00:00Z'), closedById: director } });
  await owner.salesLead.update({ where: { id: ownLead.id }, data: { currentStage: 'CONVERTED' } });
  const targetRes = await handleSalesTargets(request('POST', '/api/sales/targets', { employeeId: employee, year: 2030, month: 4, pillar: 'INNOVATION', currency: 'INR', targetValue: '2000.0000' }), deps(dir));
  assert.equal(targetRes.status, 201, 'Director target creation'); const target = await targetRes.json() as { id: string; targetValue: string }; assert.equal(target.targetValue, '2000.0000');
  const ownTargets = await handleSalesTargets(request('GET', '/api/sales/targets?year=2030&month=4'), deps(emp)); assert.equal(ownTargets.status, 200);
  const readTarget = (await ownTargets.json() as { targets: { id: string; attainment: { closedValue: string; closedDeals: number } }[] }).targets.find((t) => t.id === target.id);
  assert.equal(readTarget?.attainment.closedValue, '1250.5000'); assert.equal(readTarget?.attainment.closedDeals, 1, 'read-after-write closed value is Decimal accurate');
  const ownAnalytics = await handleSalesAnalytics(request('GET', '/api/sales/analytics?year=2030&month=4'), deps(emp)); assert.equal(ownAnalytics.status, 200);
  const ownData = await ownAnalytics.json() as { scope: string; pipeline: { total: number }; measures: { closedDealValue: Record<string, string> } };
  assert.equal(ownData.scope, 'OWN'); assert.equal(ownData.pipeline.total, 1, 'employee analytics exclude another owner'); assert.deepEqual(ownData.measures.closedDealValue, { INR: '1250.5000' });
  const orgAnalytics = await handleSalesAnalytics(request('GET', '/api/sales/analytics?year=2030&month=4'), deps(dir)); assert.equal(orgAnalytics.status, 200); assert.equal((await orgAnalytics.json() as { pipeline: { total: number } }).pipeline.total, 2);
  const founderAnalytics = await handleSalesAnalytics(request('GET', '/api/sales/analytics?year=2030&month=4'), deps(founderCtx)); assert.equal(founderAnalytics.status, 200); assert.equal((await founderAnalytics.json() as { scope: string }).scope, 'ORG');
  const acceptance = await handleSalesTargets(request('POST', '/api/sales/targets', { employeeId: other, year: 2030, month: 4, pillar: 'INNOVATION', currency: 'INR', targetValue: '1' }), deps(emp)); assert.equal(acceptance.status, 403, 'employee cannot set organization targets');
  assert.ok(foreignLead.id !== ownLead.id);
});
