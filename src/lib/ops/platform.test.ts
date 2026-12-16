// Phase 9.2/9.3 offline tests: notifications, operational reports, RBAC administration and the Sales/Colleges CRM.
// HTTP gates run against a database that fails on ANY access; scope and service rules run against a recording fake
// that returns canned rows and captures every query, so the authorization filters themselves are asserted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadActorContext, type ActorContext, type ContextResult, type RawActorData } from '../authz-core';
import { OpsError, type OpsDb } from './core';
import { recipientsOf, notify, handleListNotifications, handleMarkRead, MARK_READ_MAX } from './notifications';
import { handleReport, rangeWhere, REPORT_MAX_DAYS } from './reports';
import { assignRole, revokeRole, grantDepartment, handleCatalogue, handleAssignRole, handleRbacAudit, handleEmployeeAccess } from './rbac-admin';
import { createLead, updateLead, addFollowup, createCollege, handleListLeads, handleCreateLead, handleListColleges, handleUpdateLead, handleRecordVisit, handleGetLead } from './sales';

// ---------- actors ----------

type Held = [permission: string, scope: 'OWN' | 'DIRECT_REPORTS' | 'REPORTING_TREE' | 'ORG'];
function ctxOf(held: Held[], opts: { id?: string; direct?: string[]; tree?: string[]; founder?: boolean; elevated?: boolean } = {}): ActorContext {
  const id = opts.id ?? randomUUID();
  const data: RawActorData = {
    actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true, demoIdentity: false },
    roles: opts.founder ? [{ code: 'FOUNDER', isProtected: true }] : [],
    bundles: opts.elevated ? [{ code: 'ELEVATED_DIRECTOR', isProtected: true }] : [],
    holdings: held.map(([permission, scope]) => ({ source: 'grant' as const, sourceCode: null, permission, scope, isSensitive: false })),
    departmentGrants: [],
    relations: { directReportIds: opts.direct ?? [], reportingTreeIds: [...(opts.direct ?? []), ...(opts.tree ?? [])] },
  };
  const r = loadActorContext(id, data);
  assert.ok(r.ok);
  return r.ctx;
}

// ---------- fakes ----------

const untouchable = new Proxy({}, { get(_t, prop) { throw new Error(`database touched: ${String(prop)}`); } }) as unknown as OpsDb;
type Call = { model: string; method: string; args: unknown };
/** A fake Prisma client: canned results by "model.method" (a value or a function of the args); records every call. */
function recorder(results: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const defaults: Record<string, unknown> = { findMany: [], count: 0, groupBy: [], aggregate: { _sum: {}, _count: { _all: 0 } }, findUnique: null, findFirst: null, updateMany: { count: 1 }, createMany: { count: 0 } };
  const model = (name: string) => new Proxy({}, {
    get(_t, method: string) {
      return async (args: unknown) => {
        calls.push({ model: name, method, args });
        const r = results[`${name}.${method}`];
        if (typeof r === 'function') return (r as (a: unknown) => unknown)(args);
        if (r !== undefined) return r;
        if (method in defaults) return defaults[method];
        if (method === 'create' || method === 'update') return { id: randomUUID(), ...((args as { data?: object })?.data ?? {}) };
        throw new Error(`unexpected ${name}.${method}`);
      };
    },
  });
  const db: Record<string, unknown> = new Proxy({}, {
    get(_t, prop: string) {
      if (prop === '$transaction') return async (fn: (tx: unknown) => unknown) => fn(db);
      if (prop === '$queryRawUnsafe' || prop === '$queryRaw') {
        return async (...args: unknown[]) => {
          calls.push({ model: '$raw', method: prop, args });
          const r = results[prop];
          return typeof r === 'function' ? (r as (...a: unknown[]) => unknown)(...args) : r ?? [];
        };
      }
      return model(prop);
    },
  });
  return { db: db as unknown as OpsDb, calls, find: (m: string, fn: string) => calls.filter((c) => c.model === m && c.method === fn) };
}
const as = (ctx: ActorContext, db: OpsDb = untouchable) => ({ authorize: async (): Promise<ContextResult> => ({ ok: true, ctx }), db });

const ORIGIN = 'http://localhost:3000';
function req(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const h: Record<string, string> = method === 'GET' ? {} : { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
  return new Request(`${ORIGIN}${url}`, { method, headers: { ...h, ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    if (e instanceof OpsError) return e.status;
    throw e;
  }
};
const ID = '11111111-1111-4111-8111-111111111111';
const NOTIFY: Held = ['notifications.view_own', 'OWN'];

// ========================= notifications =========================

test('notifications: recipients are unique, never the actor, never invalid ids', () => {
  const me = randomUUID();
  const a = randomUUID();
  assert.deepEqual(recipientsOf(me, [a, a, me, null, undefined, 'not-a-uuid']), [a]);
  assert.deepEqual(recipientsOf(me, [me]), []);
});

test('notifications: notify skips inactive recipients and identical unread notifications; one row per recipient', async () => {
  const me = randomUUID();
  const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
  const r = recorder({ 'employee.findMany': [{ id: a }, { id: b }], 'notification.findMany': [{ recipientId: b }] }); // c inactive; b already has it
  const n = await notify(r.db as never, me, [a, b, c, me], { type: 'TASK', title: 'T', message: 'M', linkUrl: '/x' });
  assert.equal(n, 1);
  const created = r.find('notification', 'createMany')[0].args as { data: { recipientId: string }[] };
  assert.deepEqual(created.data.map((d) => d.recipientId), [a]);
  assert.equal(await notify(r.db as never, me, [me], { type: 'TASK', title: 'T', message: 'M', linkUrl: null }), 0, 'never the actor');
});

test('notifications: list is always the caller own inbox; no permission is a 403 before the database', async () => {
  const ctx = ctxOf([NOTIFY]);
  const r = recorder();
  const res = await handleListNotifications(req('GET', `/api/notifications?unread=true&recipientId=${ID}`), as(ctx, r.db));
  assert.equal(res.status, 200);
  for (const c of r.calls) assert.equal((c.args as { where: { recipientId: string } }).where.recipientId, ctx.actorId, `${c.model}.${c.method}`);
  assert.equal((await handleListNotifications(req('GET', '/api/notifications'), as(ctxOf([])))).status, 403);
  assert.equal((await handleListNotifications(req('GET', '/api/notifications?type=BOGUS'), as(ctx))).status, 400);
});

test('notifications: mark read updates only the caller rows; ids validated; recipientId in the body is refused', async () => {
  const ctx = ctxOf([NOTIFY]);
  const r = recorder();
  assert.equal((await handleMarkRead(req('PATCH', '/api/notifications', { ids: [ID, ID] }), as(ctx, r.db))).status, 200);
  const where = (r.find('notification', 'updateMany')[0].args as { where: { recipientId: string; id: { in: string[] } } }).where;
  assert.equal(where.recipientId, ctx.actorId);
  assert.deepEqual(where.id.in, [ID]);
  assert.equal((await handleMarkRead(req('PATCH', '/api/notifications', { all: true }), as(ctx, recorder().db))).status, 200);
  for (const body of [{}, { ids: [] }, { ids: ['x'] }, { all: false }, { ids: [ID], all: true }, { ids: Array(MARK_READ_MAX + 1).fill(ID) }, { ids: [ID], recipientId: ID }]) {
    assert.equal((await handleMarkRead(req('PATCH', '/api/notifications', body), as(ctx))).status, 400, JSON.stringify(body).slice(0, 60));
  }
  assert.equal((await handleMarkRead(req('PATCH', '/api/notifications', { all: true }, { origin: 'https://evil.test', 'sec-fetch-site': 'cross-site' }), as(ctx))).status, 403, 'CSRF');
});

// ========================= reports =========================

const REPORTS: Held = ['reports.operational.view', 'REPORTING_TREE'];

test('reports: permission, required range, maximum span and type are checked before the database', async () => {
  const ctx = ctxOf([REPORTS], { tree: [randomUUID()] });
  assert.equal((await handleReport(req('GET', '/api/reports?type=tasks&from=2026-01-01&to=2026-01-31'), as(ctxOf([['tasks.view', 'ORG']])))).status, 403, 'tasks.view is not a report permission');
  for (const q of ['type=tasks', 'type=tasks&from=2026-01-31&to=2026-01-01', 'type=payroll&from=2026-01-01&to=2026-01-02', 'type=tasks&from=2026-02-30&to=2026-03-01', 'type=tasks&from=2025-01-01&to=2026-01-02']) {
    assert.equal((await handleReport(req('GET', `/api/reports?${q}`), as(ctx))).status, 400, q);
  }
  assert.equal(REPORT_MAX_DAYS, 366);
});

test('reports: a Director sees only the reporting tree; the department filter can only narrow it; no finance data', async () => {
  const member = randomUUID();
  const ctx = ctxOf([REPORTS], { tree: [member] });
  for (const type of ['attendance', 'leave', 'tasks', 'dailyreports', 'meetings']) {
    const r = recorder();
    const res = await handleReport(req('GET', `/api/reports?type=${type}&from=2026-01-01&to=2026-01-31&departmentId=${ID}`), as(ctx, r.db));
    assert.equal(res.status, 200, type);
    assert.ok(r.calls.length > 0);
    for (const c of r.calls) {
      const where = JSON.stringify((c.args as { where: unknown }).where);
      assert.ok(where.startsWith('{"AND":['), `${type} ${c.model}.${c.method} composes scope AND filter`);
      assert.ok(where.includes(member) && where.includes(ctx.actorId), `${type} ${c.model}.${c.method} carries the tree ids`);
      assert.ok(where.includes(ID), `${type} department filter`);
      assert.ok(!/tds|finance|salary/i.test(c.model), 'no finance model');
    }
  }
  assert.deepEqual(rangeWhere('attendance', '2026-01-01', '2026-01-31'), { date: { gte: '2026-01-01', lte: '2026-01-31' } });
});

test('reports: ORG holders are unrestricted (Admin)', async () => {
  const r = recorder();
  const res = await handleReport(req('GET', '/api/reports?type=leave&from=2026-01-01&to=2026-01-31'), as(ctxOf([['reports.operational.view', 'ORG']]), r.db));
  assert.equal(res.status, 200);
  const where = (r.calls[0].args as { where: { AND: unknown[] } }).where;
  assert.deepEqual(where.AND[0], {});
});

// ========================= RBAC administration =========================

const ADMIN_HELD: Held[] = [['rbac.view', 'ORG'], ['rbac.roles.assign', 'ORG'], ['rbac.grants.manage', 'ORG'], ['sales.view', 'ORG'], ['sales.manage', 'ORG'], ['tasks.view', 'ORG']];
const target = (over: object = {}) => ({ id: ID, isDemo: false, identityVerified: true, status: 'ACTIVE', isFounder: false, ...over });
function rbacDb(opts: { target?: object; role?: object; existing?: object | null; perm?: object | null } = {}) {
  return recorder({
    $queryRawUnsafe: [{ id: ID }],
    $queryRaw: [target(opts.target)],
    'role.findUnique': (a: { where: { code?: string; id?: string } }) => (a.where.code ? { id: 'r1' } : {
      code: 'SALES_EMPLOYEE', isProtected: false, isActive: true,
      permissions: [{ scope: 'OWN', permission: { code: 'sales.view', isSensitive: false } }, { scope: 'OWN', permission: { code: 'sales.manage', isSensitive: false } }],
      ...(opts.role ?? {}),
    }),
    'employeeRole.findFirst': opts.existing ?? null,
    'employeeRole.findUnique': { id: ID, employeeId: ID, roleId: 'r1', revokedAt: null },
    'permission.findUnique': opts.perm === undefined ? { id: 'p1', code: 'tasks.view', isSensitive: false } : opts.perm,
    'department.findUnique': { id: ID },
  });
}

test('RBAC: an Admin assigns a role it fully covers; the row records the assigner and is audited', async () => {
  const ctx = ctxOf(ADMIN_HELD);
  const r = rbacDb();
  await assignRole(r.db, ctx, ID, 'SALES_EMPLOYEE', 'New sales hire', null);
  const created = r.find('employeeRole', 'create')[0].args as { data: { assignedById: string; employeeId: string } };
  assert.equal(created.data.assignedById, ctx.actorId);
  assert.equal(r.find('auditLog', 'create').length, 1);
});

test('RBAC: Founder may assign the active HR catalogue role to a verified active employee before Auth linking', async () => {
  const founder = ctxOf([
    ['rbac.view', 'ORG'], ['rbac.roles.assign', 'ORG'], ['employees.view', 'ORG'],
    ['employees.manage', 'ORG'], ['employees.invite', 'ORG'],
  ], { founder: true });
  const rolePermissions = ['employees.view', 'employees.manage', 'employees.invite'].map((code) => ({ scope: 'ORG', permission: { code, isSensitive: code === 'employees.invite' } }));
  const r = rbacDb({ role: { code: 'HR', name: 'Human Resources', permissions: rolePermissions }, target: { status: 'ACTIVE', isDemo: false, identityVerified: true } });
  await assignRole(r.db, founder, ID, 'HR', 'Approved HR development access', null);
  const created = r.find('employeeRole', 'create')[0].args as { data: { employeeId: string; roleId: string; assignedById: string; reason: string; validFrom: Date } };
  assert.deepEqual({ ...created.data, validFrom: undefined }, { employeeId: ID, roleId: 'r1', assignedById: founder.actorId, reason: 'Approved HR development access', validFrom: undefined });
  assert.ok(created.data.validFrom instanceof Date);
  assert.equal(r.find('auditLog', 'create').length, 1);
});

test('RBAC: privilege escalation is refused (self, protected FOUNDER, Finance by Admin, uncovered permissions, Founder target, inactive target, duplicate)', async () => {
  const ctx = ctxOf(ADMIN_HELD);
  assert.equal(await status(assignRole(rbacDb({ target: { id: ctx.actorId } }).db, ctx, ctx.actorId, 'SALES_EMPLOYEE', 'self', null)), 403, 'own roles');
  assert.equal(await status(assignRole(rbacDb({ role: { code: 'FOUNDER', isProtected: true } }).db, ctx, ID, 'FOUNDER', 'nope', null)), 403, 'protected role');
  assert.equal(await status(assignRole(rbacDb({ role: { code: 'FINANCE', permissions: [] } }).db, ctx, ID, 'FINANCE', 'nope', null)), 403, 'Finance by Admin');
  assert.equal(await status(assignRole(rbacDb({ role: { permissions: [{ scope: 'ORG', permission: { code: 'finance.view', isSensitive: true } }] } }).db, ctx, ID, 'X_ROLE', 'nope', null)), 403, 'uncovered/finance permission');
  assert.equal(await status(assignRole(rbacDb({ target: { isFounder: true } }).db, ctx, ID, 'SALES_EMPLOYEE', 'nope', null)), 403, "Founder's roles");
  assert.equal(await status(assignRole(rbacDb({ target: { status: 'INACTIVE' } }).db, ctx, ID, 'SALES_EMPLOYEE', 'nope', null)), 403, 'inactive target');
  assert.equal(await status(assignRole(rbacDb({ existing: { id: 'x' } }).db, ctx, ID, 'SALES_EMPLOYEE', 'dup', null)), 409, 'already held');
  const narrow = ctxOf([['rbac.roles.assign', 'DIRECT_REPORTS'], ['sales.view', 'ORG'], ['sales.manage', 'ORG']]);
  assert.equal(await status(assignRole(rbacDb().db, narrow, ID, 'SALES_EMPLOYEE', 'nope', null)), 403, 'rbac.roles.assign must be ORG');
  const founder = ctxOf(ADMIN_HELD, { founder: true }); // the Founder holds the whole catalogue
  assert.equal(await status(assignRole(rbacDb({ role: { code: 'FINANCE', permissions: [] } }).db, founder, ID, 'FINANCE', 'Finance hire', null)), 200, 'the Founder may assign Finance');
});

test('RBAC: revocation is append-only (sets revocation fields once) and follows the same rules', async () => {
  const ctx = ctxOf(ADMIN_HELD);
  const r = rbacDb();
  await revokeRole(r.db, ctx, ID, 'Left the team', null);
  const u = r.find('employeeRole', 'updateMany')[0].args as { where: { revokedAt: null }; data: Record<string, unknown> };
  assert.equal(u.where.revokedAt, null);
  assert.deepEqual(Object.keys(u.data).sort(), ['revokeReason', 'revokedAt', 'revokedById']);
  assert.equal(r.find('employeeRole', 'delete').length + r.find('employeeRole', 'deleteMany').length, 0);
  const again = recorder({ $queryRawUnsafe: [{ id: ID }], $queryRaw: [target()], 'employeeRole.findUnique': { id: ID, employeeId: ID, roleId: 'r1', revokedAt: new Date() },
    'role.findUnique': { code: 'SALES_EMPLOYEE', isProtected: false, isActive: true, permissions: [] }, 'employeeRole.updateMany': { count: 0 } });
  assert.equal(await status(revokeRole(again.db, ctx, ID, 'again', null)), 409);
});

test('RBAC: department grants need ORG coverage of the permission; unknown permission is 404; finance never by Admin', async () => {
  const ctx = ctxOf(ADMIN_HELD);
  assert.equal(await status(grantDepartment(rbacDb().db, ctx, ID, 'tasks.view', ID, 'Cover dept', null)), 200);
  assert.equal(await status(grantDepartment(rbacDb({ perm: { id: 'p', code: 'meetings.view', isSensitive: false } }).db, ctx, ID, 'meetings.view', ID, 'x', null)), 403, 'not held at ORG');
  assert.equal(await status(grantDepartment(rbacDb({ perm: null }).db, ctx, ID, 'nope.nope', ID, 'x', null)), 404);
  const financeAdmin = ctxOf([...ADMIN_HELD, ['finance.view', 'ORG']]);
  assert.equal(await status(grantDepartment(rbacDb({ perm: { id: 'p', code: 'finance.view', isSensitive: true } }).db, financeAdmin, ID, 'finance.view', ID, 'x', null)), 403, 'finance by Admin');
});

test('RBAC HTTP: views need rbac.view at ORG; mutations need their permission, same origin, a reason and a valid code', async () => {
  const director = ctxOf([['rbac.view', 'REPORTING_TREE']]);
  assert.equal((await handleCatalogue(req('GET', '/api/rbac/roles'), as(director))).status, 403);
  assert.equal((await handleRbacAudit(req('GET', '/api/rbac/audit'), as(director))).status, 403);
  assert.equal((await handleEmployeeAccess(req('GET', `/api/rbac/employees/${ID}`), ID, as(ctxOf([])))).status, 403);
  const admin = ctxOf(ADMIN_HELD);
  assert.equal((await handleAssignRole(req('POST', `/api/rbac/employees/${ID}/roles`, { roleCode: 'SALES_EMPLOYEE', reason: 'ok reason' }), ID, as(ctxOf([['rbac.view', 'ORG']])))).status, 403);
  for (const body of [{ roleCode: 'SALES_EMPLOYEE' }, { roleCode: 'sales', reason: 'valid reason' }, { roleCode: 'SALES_EMPLOYEE', reason: 'ok reason', employeeId: ID }, { roleCode: 'SALES_EMPLOYEE', reason: 'ok reason', assignedById: ID }]) {
    assert.equal((await handleAssignRole(req('POST', `/api/rbac/employees/${ID}/roles`, body), ID, as(admin))).status, 400, JSON.stringify(body));
  }
  assert.equal((await handleAssignRole(req('POST', `/api/rbac/employees/${ID}/roles`, { roleCode: 'SALES_EMPLOYEE', reason: 'ok reason' }, { origin: 'https://evil.test', 'sec-fetch-site': 'cross-site' }), ID, as(admin))).status, 403);
  assert.equal((await handleCatalogue(req('GET', '/api/rbac/roles'), as(admin, recorder().db))).status, 200);
});

// ========================= Sales CRM =========================

const SALES_EMP: Held[] = [['sales.view', 'OWN'], ['sales.manage', 'OWN']];
const SALES_DIR: Held[] = [['sales.view', 'ORG'], ['sales.manage', 'ORG']];
const leadInput = { clientName: 'Acme College', contactPerson: 'Dr. A', phone: '+91 98765 43210', email: 'a@acme.test', interestedService: 'FDP', pillar: 'EDUCATION' };
const salesDb = (over: Record<string, unknown> = {}) => recorder({
  'employee.findUnique': { id: ID, status: 'ACTIVE' },
  $queryRawUnsafe: (sql: string) => (/rbac_holds_code/.test(sql) ? [{ holds: true }] : [{ id: ID }]),
  'salesLead.findUniqueOrThrow': { id: ID, assignedToId: ID, currentStage: 'CONTACTED', clientName: 'Acme' },
  'college.findUnique': { id: ID },
  ...over,
});

test('Sales: a sales employee works only their own leads (assign to self only; list filtered to own)', async () => {
  const me = ctxOf(SALES_EMP);
  const r = salesDb({ 'employee.findUnique': { id: me.actorId, status: 'ACTIVE' } });
  const lead = await createLead(r.db, me, leadInput, null);
  assert.equal((r.find('salesLead', 'create')[0].args as { data: { assignedToId: string } }).data.assignedToId, me.actorId);
  assert.ok(lead);
  assert.equal(await status(createLead(salesDb().db, me, { ...leadInput, assignedToId: ID }, null)), 403, 'cannot assign to someone else');
  const list = recorder();
  assert.equal((await handleListLeads(req('GET', `/api/sales/leads?assignedToId=${ID}`), as(me, list.db))).status, 200);
  const where = JSON.stringify((list.calls[0].args as { where: unknown }).where);
  assert.ok(where.includes(`{"assignedToId":{"in":["${me.actorId}"]}}`), 'scope = own leads, AND-ed with any filter');
  assert.equal(await status(updateLead(salesDb().db, me, ID, { notes: 'x' }, null)), 404, "someone else's lead is not found");
});

test('Sales: the Sales Director assigns to any eligible employee; the assignee must hold sales.view and be active', async () => {
  const dir = ctxOf(SALES_DIR);
  assert.equal(await status(createLead(salesDb().db, dir, { ...leadInput, assignedToId: ID }, null)), 200);
  assert.equal(await status(createLead(salesDb({ $queryRawUnsafe: (sql: string) => (/rbac_holds_code/.test(sql) ? [{ holds: false }] : [{ id: ID }]) }).db, dir, { ...leadInput, assignedToId: ID }, null)), 422, 'assignee without sales access');
  assert.equal(await status(createLead(salesDb({ 'employee.findUnique': { id: ID, status: 'INACTIVE' } }).db, dir, { ...leadInput, assignedToId: ID }, null)), 422, 'inactive assignee');
});

test('Sales: legacy stages are validated; quote-dependent CONVERTED is reserved; stage history is appended', async () => {
  const dir = ctxOf(SALES_DIR);
  assert.equal(await status(updateLead(salesDb().db, dir, ID, { currentStage: 'LOST' }, null)), 400);
  assert.equal(await status(updateLead(salesDb().db, dir, ID, { currentStage: 'CONVERTED' }, null)), 409);
  const r = salesDb();
  await updateLead(r.db, dir, ID, { currentStage: 'INTERESTED' }, null);
  assert.equal((r.find('salesLeadStageHistory', 'create')[0].args as { data: { fromStage: string; toStage: string } }).data.toStage, 'INTERESTED');
  assert.equal((r.find('auditLog', 'create')[0].args as { data: { action: string } }).data.action, 'SALES_LEAD_STAGE');
  const closed = salesDb({ 'salesLead.findUniqueOrThrow': { id: ID, assignedToId: ID, currentStage: 'LOST', clientName: 'Acme' } });
  assert.equal(await status(addFollowup(closed.db, dir, ID, { interactionType: 'CALL', summary: 's', outcome: 'NEUTRAL' }, null)), 409);
  const f = salesDb();
  await addFollowup(f.db, dir, ID, { interactionType: 'CALL', summary: 'Discussed FDP dates', outcome: 'POSITIVE' }, null);
  assert.equal((f.find('salesFollowup', 'create')[0].args as { data: { conductedById: string } }).data.conductedById, dir.actorId, 'the conductor is the caller');
  assert.equal(await status(addFollowup(salesDb().db, dir, ID, { interactionType: 'CALL', summary: 's', outcome: 'NEUTRAL', followupDate: new Date(Date.now() + 86_400_000) }, null)), 400, 'not in the future');
});

test('Sales: unassigned leads are visible only to ORG holders', async () => {
  const unassigned = { 'salesLead.findUniqueOrThrow': { id: ID, assignedToId: null, currentStage: 'NEW_LEAD', clientName: 'Acme' } };
  assert.equal(await status(updateLead(salesDb(unassigned).db, ctxOf(SALES_EMP), ID, { notes: 'x' }, null)), 404);
  assert.equal(await status(updateLead(salesDb(unassigned).db, ctxOf(SALES_DIR), ID, { notes: 'x' }, null)), 200);
  const g = recorder({ 'salesLead.findUnique': { id: ID, assignedTo: null } });
  assert.equal((await handleGetLead(req('GET', `/api/sales/leads/${ID}`), ID, as(ctxOf(SALES_EMP), g.db))).status, 404);
});

test('Colleges: shared records readable by any sales holder; changes only by an ORG sales manager; non-sales users refused', async () => {
  assert.equal(await status(createCollege(untouchable, ctxOf(SALES_EMP), { name: 'X', state: 'MH', city: 'Pune' }, null)), 403);
  assert.equal(await status(createCollege(recorder().db, ctxOf(SALES_DIR), { name: 'X', state: 'MH', city: 'Pune' }, null)), 200);
  assert.equal((await handleListColleges(req('GET', '/api/sales/colleges?q=pune'), as(ctxOf(SALES_EMP), recorder().db))).status, 200);
  assert.equal((await handleListColleges(req('GET', '/api/sales/colleges'), as(ctxOf([['tasks.view', 'ORG']])))).status, 403);
});

test('Sales HTTP: mass assignment and bad input are refused before the database', async () => {
  const me = ctxOf(SALES_EMP);
  for (const body of [{ ...leadInput, currentStage: 'CONVERTED' }, { ...leadInput, id: ID }, { ...leadInput, email: 'nope' }, { ...leadInput, interestedService: 'BOGUS' }, { ...leadInput, estimatedDealValue: -1 }]) {
    assert.equal((await handleCreateLead(req('POST', '/api/sales/leads', body), as(me))).status, 400, JSON.stringify(body).slice(0, 70));
  }
  assert.equal((await handleUpdateLead(req('PATCH', `/api/sales/leads/${ID}`, { conductedById: ID }), ID, as(me))).status, 400);
  assert.equal((await handleRecordVisit(req('POST', '/api/sales/visits', { collegeId: ID, visitDate: '2026-01-01T10:00:00Z', contactPersonName: 'A', contactDesignation: 'B', purpose: 'Follow-up', discussionDetails: 'x', visitedById: ID, photosAndDocs: '[]' }), as(me))).status, 400, 'visitor and files are not client-controlled');
  assert.equal((await handleCreateLead(req('POST', '/api/sales/leads', leadInput), as(ctxOf([['sales.view', 'ORG']])))).status, 403, 'view-only');
});
