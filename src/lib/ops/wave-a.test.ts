// Run: node --import tsx --test src/lib/ops/wave-a.test.ts
// Wave A offline tests: A0-1 system-assigned roles (application refusal and migration invariants), A1 assets, A2 project
// scope (owner OR current member), A3 media publication separation, A4 catalogue matrix, and the migration privilege
// pattern. HTTP gates run against a database that fails on ANY access; services run against a recording fake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { assertCanGrant, loadActorContext, SYSTEM_ASSIGNED_ROLES, type ActorContext, type ContextResult, type GrantTarget, type RawActorData } from '../authz-core';
import { OpsError, type OpsDb } from './core';
import { assignRole, revokeRole, handleAdminDelegationPolicy, handleDepartmentCatalogue, handleGrantDepartment } from './rbac-admin';
import { changeCustody, changeStatus, handleCreateAsset, handleListAssets, handleGetAsset, handleUpdateAsset, STATUS_TRANSITIONS } from './assets';
import { addMember, handleGetProject, handleListProjects, handleProposeProject, handleReviewProject, recordReview, removeMember, transitionProject, PROJECT_SCOPE } from './projects';
import {
  handleCreateMedia, handleCreatePodcast, handleGetMedia, handleListMedia, handleTransitionMedia, handleUpdateMedia, handleUpdatePodcast,
  MEDIA_FORBIDDEN_FIELDS, transitionItem, transitionPodcast, visibilityWhere,
} from './media';

// ---------- actors ----------

type Held = [permission: string, scope: 'OWN' | 'DIRECT_REPORTS' | 'REPORTING_TREE' | 'ORG'];
function ctxOf(held: Held[], opts: { id?: string; direct?: string[]; founder?: boolean; elevated?: boolean; admin?: boolean } = {}): ActorContext {
  const id = opts.id ?? randomUUID();
  const data: RawActorData = {
    actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true, demoIdentity: false },
    roles: [...(opts.founder ? [{ code: 'FOUNDER', isProtected: true }] : []), ...(opts.admin ? [{ code: 'ADMIN', isProtected: false }] : [])],
    bundles: opts.elevated ? [{ code: 'ELEVATED_DIRECTOR', isProtected: true }] : [],
    holdings: held.map(([permission, scope]) => ({ source: 'grant' as const, sourceCode: null, permission, scope, isSensitive: false })),
    departmentGrants: [],
    relations: { directReportIds: opts.direct ?? [], reportingTreeIds: opts.direct ?? [] },
  };
  const r = loadActorContext(id, data);
  assert.ok(r.ok);
  return r.ctx;
}

// ---------- fakes ----------

const untouchable = new Proxy({}, { get(_t, prop) { throw new Error(`database touched: ${String(prop)}`); } }) as unknown as OpsDb;
type Call = { model: string; method: string; args: unknown };
function recorder(results: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const defaults: Record<string, unknown> = { findMany: [], count: 0, findUnique: null, findFirst: null, updateMany: { count: 1 }, deleteMany: { count: 1 }, createMany: { count: 0 } };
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
function req(method: string, url: string, body?: unknown) {
  const h: Record<string, string> = method === 'GET' ? {} : { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
  return new Request(`${ORIGIN}${url}`, { method, headers: h, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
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
const locked = { $queryRawUnsafe: (_sql: string, id: string) => [{ id }] };
const ID = '11111111-1111-4111-8111-111111111111';

// ========================= A0-1: system-assigned roles =========================

const ADMIN_PERMS = ['rbac.roles.assign', 'rbac.view', 'employees.view'];
const target = (): GrantTarget => ({ id: randomUUID(), isDemo: false, identityVerified: true, status: 'ACTIVE', isFounder: false });
const roleItem = (code: string, systemAssignOnly?: boolean) => ({ kind: 'role' as const, role: { code, isProtected: false, isActive: true, systemAssignOnly, permissions: [{ code: 'employees.view', isSensitive: false, scope: 'OWN' }] } });

test('A0-1: ADMIN and MEDIA are refused to every application actor (Founder, ELEVATED_DIRECTOR, Admin), grant and revoke', () => {
  const founder = ctxOf(ADMIN_PERMS.map((p) => [p, 'ORG'] as Held), { founder: true });
  const elevated = ctxOf(ADMIN_PERMS.map((p) => [p, 'ORG'] as Held), { elevated: true });
  const admin = ctxOf(ADMIN_PERMS.map((p) => [p, 'ORG'] as Held), { admin: true });
  assert.deepEqual(Array.from(SYSTEM_ASSIGNED_ROLES).sort(), ['ADMIN', 'MEDIA']);
  for (const actor of [founder, elevated, admin]) {
    for (const code of ['ADMIN', 'MEDIA']) {
      for (const flag of [true, false, undefined]) {
        for (const action of ['grant', 'revoke'] as const) {
          const d = assertCanGrant(actor, target(), roleItem(code, flag), action);
          assert.equal(d.ok, false, `${code} flag=${flag} ${action}`);
          if (!d.ok) assert.match(d.error, /owner-run system procedure/);
        }
      }
    }
    // Any role the catalogue flags is refused too, whatever its code.
    assert.equal(assertCanGrant(actor, target(), roleItem('SOME_FUTURE_ROLE', true)).ok, false);
  }
});

test('A0-1: Admin assigns and revokes EMPLOYEE through explicit delegation policy evidence', () => {
  const admin = ctxOf([['rbac.roles.assign', 'ORG'] ], { admin: true });
  const policy = { approvedRoleCode: 'EMPLOYEE', approvedFingerprint: 'approved', currentFingerprint: 'approved' };
  assert.equal(assertCanGrant(admin, target(), roleItem('EMPLOYEE', false), 'grant', policy).ok, true);
  assert.equal(assertCanGrant(admin, target(), roleItem('EMPLOYEE', false), 'revoke', policy).ok, true);
});

test('A0-1: the RBAC service refuses ADMIN for the Founder before writing; revoking an existing ADMIN row is refused', async () => {
  const founder = ctxOf(ADMIN_PERMS.map((p) => [p, 'ORG'] as Held), { founder: true });
  const roleRow = { code: 'ADMIN', isProtected: false, isActive: true, systemAssignOnly: true, permissions: [] };
  const r = recorder({
    ...locked,
    'role.findUnique': (args: { where: { code?: string; id?: string } }) => (args.where.code ? { id: ID } : roleRow),
    'employeeRole.findUnique': { id: ID, employeeId: randomUUID(), roleId: ID, revokedAt: null },
    'employee.findUnique': null,
  });
  // loadEmployeeTarget reads through $queryRawUnsafe; the target lookup returns the locked row then the target facts.
  let n = 0;
  const target2 = recorder({
    $queryRawUnsafe: () => (n++ === 0 ? [{ id: ID }] : [{ id: ID, isDemo: false, identityVerifiedAt: new Date(), status: 'ACTIVE', isFounder: false }]),
    'role.findUnique': (args: { where: { code?: string; id?: string } }) => (args.where.code ? { id: ID } : roleRow),
    'employeeRole.findUnique': { id: ID, employeeId: randomUUID(), roleId: ID, revokedAt: null },
  });
  for (const rec of [r, target2]) {
    const a = await status(assignRole(rec.db, founder, randomUUID(), 'ADMIN', 'needs admin', null));
    assert.ok(a === 403 || a === 404, `assign ${a}`);
    assert.equal(rec.find('employeeRole', 'create').length, 0, 'never written');
    const v = await status(revokeRole(rec.db, founder, ID, 'no longer admin', null));
    assert.ok(v === 403 || v === 404, `revoke ${v}`);
    assert.equal(rec.find('employeeRole', 'updateMany').length, 0, 'never revoked');
  }
});

test('A0-1: no application code calls the owner-run procedure or writes the role-administration log', () => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name) && name !== 'pg-test-harness.ts') {
        const s = readFileSync(p, 'utf8');
        if (/awfishub_system_role_change\s*\(|RoleAdministrationLog"|roleAdministrationLog\./.test(s)) offenders.push(p);
      }
    }
  };
  walk(join(process.cwd(), 'src'));
  assert.deepEqual(offenders, []);
});

// ========================= migrations =========================

const MIGRATIONS = join(process.cwd(), 'prisma', 'migrations');
const WAVE_A = ['20261212100000_role_system_assign_only', '20261212110000_assets', '20261212120000_projects', '20261212130000_media', '20261212140000_wave_a_catalog'];
const A_FIX1 = '20261212150000_wave_a_fix1';
const sql = (name: string) => readFileSync(join(MIGRATIONS, name, 'migration.sql'), 'utf8');
const code = (s: string) => s.replace(/--[^\n]*/g, '');
/** Code without comments or string literals (error messages may mention forbidden words). */
const bare = (s: string) => code(s).replace(/'(?:[^']|'')*'/g, "''");

test('migrations: the five Wave A migrations exist in order, contain no transaction control and no SECURITY DEFINER', () => {
  const dirs = readdirSync(MIGRATIONS).filter((d) => /^\d{14}_/.test(d)).sort();
  const prior = dirs.filter((d) => d <= '20261212160000_wave_a_fix1_history_integrity');
  assert.deepEqual(prior.slice(-7, -2), WAVE_A);
  assert.equal(prior.at(-2), A_FIX1);
  assert.equal(prior.at(-1), '20261212160000_wave_a_fix1_history_integrity');
  for (const m of WAVE_A) {
    const s = bare(sql(m));
    // psql BEGIN ... ROLLBACK probes wrap each file: a BEGIN/COMMIT/ROLLBACK statement inside would break them.
    assert.doesNotMatch(s, /^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\s*;/im, m);
    assert.doesNotMatch(s, /SECURITY\s+DEFINER/i, m);
    assert.doesNotMatch(s, /GRANT[^;]*\bTO\s+(PUBLIC|anon|authenticated|service_role|awfishub_operator|awfishub_rbac_system)\b/i, m);
    assert.doesNotMatch(s, /ALTER\s+DEFAULT\s+PRIVILEGES/i, m);
    assert.doesNotMatch(s, /FORCE\s+ROW\s+LEVEL\s+SECURITY|DISABLE\s+(ROW\s+LEVEL\s+SECURITY|TRIGGER)/i, m);
  }
  const fixSql = readFileSync(join(MIGRATIONS, A_FIX1, 'migration.sql'), 'utf8');
  assert.doesNotMatch(fixSql, /^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\s*;/im, A_FIX1);
  assert.doesNotMatch(fixSql, /SECURITY\s+DEFINER/i, A_FIX1);
  const historySql = sql('20261212160000_wave_a_fix1_history_integrity');
  assert.doesNotMatch(historySql, /^\s*(BEGIN|COMMIT|ROLLBACK|START TRANSACTION)\s*;/im);
  assert.doesNotMatch(historySql, /SECURITY\s+DEFINER/i);
});

test('A0-1 migration: session_user (never current_user) gates the guard and the procedure; log is owner-only and chained', () => {
  const s = code(sql(WAVE_A[0]));
  const guard = s.slice(s.indexOf('CREATE FUNCTION public.awfishub_system_role_guard'), s.indexOf('CREATE TRIGGER "EmployeeRole_system_assign_only"'));
  assert.match(guard, /pg_has_role\(session_user, table_owner, 'MEMBER'\)/);
  assert.doesNotMatch(guard, /current_user/);
  assert.match(guard, /"txid" = pg_catalog\.txid_current\(\)/, 'requires a log row of the same transaction');
  const proc = s.slice(s.indexOf('CREATE FUNCTION public.awfishub_system_role_change'), s.indexOf('-- ===== 7.'));
  assert.match(proc, /pg_has_role\(session_user, table_owner, 'MEMBER'\)/);
  assert.match(proc, /\^FA-\[0-9\]\{4\}-\[0-9\]\{4,\}\$/, 'approval reference format');
  assert.match(proc, /rbac_is_founder\(p_founder_approver\)/);
  // Chain: serialized by an advisory lock under READ COMMITTED; ids monotonic (no sequence); server-side session facts.
  assert.match(s, /pg_advisory_xact_lock/);
  assert.match(s, /transaction_isolation/);
  assert.doesNotMatch(s, /CREATE SEQUENCE|bigserial|GENERATED .* AS IDENTITY/i);
  assert.match(s, /NEW\."sessionUser" := session_user/);
  assert.match(s, /NEW\."prevHash" := head\."rowHash"/);
  assert.match(s, /"RoleAdministrationLog_prevHash_key"/, 'no forks');
  // Owner only: no GRANT on the log or the functions to anyone.
  assert.doesNotMatch(s, /GRANT [^;]*(RoleAdministrationLog|awfishub_system_role_change|awfishub_role_admin_)/);
  // Baseline covers existing ADMIN rows (active and revoked) without changing them.
  assert.match(s, /'BASELINE', CASE WHEN er\."revokedAt" IS NULL THEN 'ACTIVE' ELSE 'REVOKED' END/);
  assert.doesNotMatch(s, /UPDATE public\."EmployeeRole"[^;]*WHERE "code" = 'ADMIN'/);
  for (const issue of ['UNLOGGED_ASSIGNMENT', 'UNLOGGED_REVOCATION', 'STATE_MISMATCH', 'UNLOGGED_DELETION', 'CHAIN_BROKEN', 'ROW_ALTERED', 'NOT_VIA_PROCEDURE', 'TRIGGER_MISSING_OR_DISABLED', 'FUNCTION_CHANGED', 'SECURITY_DEFINER_FUNCTION']) {
    assert.ok(s.includes(`'${issue}'`), issue);
  }
});

test('A4 migration: exactly the approved 17 cells; 54 / 11 / 224; bundle 48; FINANCE nothing; ADMIN covers EMPLOYEE', () => {
  const s = sql(WAVE_A[4]);
  const cells = Array.from(s.matchAll(/\('(EMPLOYEE|ADMIN|MEDIA|FOUNDER)',\s+'([a-z_.]+)',\s+'(OWN|ORG)'\)/g)).map((m) => `${m[1]}:${m[2]}:${m[3]}`).sort();
  assert.deepEqual(cells, [
    'ADMIN:assets.view_own:OWN', 'ADMIN:media.publish:ORG', 'ADMIN:media.view:ORG', 'ADMIN:projects.propose:OWN', 'ADMIN:projects.view:ORG',
    'EMPLOYEE:assets.view_own:OWN', 'EMPLOYEE:media.view:ORG', 'EMPLOYEE:projects.propose:OWN', 'EMPLOYEE:projects.view:OWN',
    'FOUNDER:assets.view_own:ORG', 'FOUNDER:media.manage:ORG', 'FOUNDER:media.publish:ORG', 'FOUNDER:media.view:ORG', 'FOUNDER:projects.propose:ORG', 'FOUNDER:projects.view:ORG',
    'MEDIA:media.manage:OWN', 'MEDIA:media.view:ORG',
  ]);
  // ADMIN covers each EMPLOYEE cell at the same or wider scope.
  for (const c of cells.filter((x) => x.startsWith('EMPLOYEE:'))) {
    const [, perm, scope] = c.split(':');
    assert.ok(cells.includes(`ADMIN:${perm}:${scope}`) || cells.includes(`ADMIN:${perm}:ORG`), c);
  }
  assert.match(s, /<> 54/);
  assert.match(s, /<> 11/);
  assert.match(s, /<> 224/);
  assert.doesNotMatch(code(s), /INSERT INTO public\."BundlePermission"/);
  assert.doesNotMatch(code(s), /'FINANCE',\s+'/);
  assert.match(s, /'MEDIA', 'Media', '[^']+', false, true, now\(\)/, 'MEDIA: not protected, system-assigned');
});

test('migrations: revoke everything then grant exactly; RLS enabled with per-command policies for awfishub_app only', () => {
  const expected: Record<string, { grant: string; policies: string[] }> = {
    AssetCategory: { grant: 'SELECT, INSERT, UPDATE', policies: ['insert', 'select', 'update'] },
    Asset: { grant: 'SELECT, INSERT, UPDATE', policies: ['insert', 'select', 'update'] },
    AssetAssignment: { grant: 'SELECT, INSERT', policies: ['insert', 'select'] },
    AssetMaintenance: { grant: 'SELECT, INSERT', policies: ['insert', 'select'] },
    Project: { grant: 'SELECT, INSERT, UPDATE', policies: ['insert', 'select', 'update'] },
    ProjectMember: { grant: 'SELECT, INSERT, DELETE', policies: ['delete', 'insert', 'select'] },
    ProjectActivity: { grant: 'SELECT, INSERT', policies: ['insert', 'select'] },
    ProjectReview: { grant: 'SELECT, INSERT', policies: ['insert', 'select'] },
    MediaItem: { grant: 'SELECT, INSERT, UPDATE', policies: ['insert', 'select', 'update'] },
    Podcast: { grant: 'SELECT, INSERT, UPDATE', policies: ['insert', 'select', 'update'] },
  };
  const all = WAVE_A.slice(1, 4).map((m) => code(sql(m))).join('\n');
  for (const [table, e] of Object.entries(expected)) {
    const grants = Array.from(all.matchAll(/GRANT ([A-Z, ]+) ON TABLE ([^;]+) TO awfishub_app;/g)).filter((m) => m[2].includes(`public."${table}"`)).map((m) => m[1]);
    assert.deepEqual(grants, [e.grant], table);
    assert.match(all, new RegExp(`ALTER TABLE public\\."${table}" ENABLE ROW LEVEL SECURITY;`), table);
    const pols = Array.from(all.matchAll(new RegExp(`CREATE POLICY awfishub_app_(\\w+) ON public\\."${table}" AS PERMISSIVE FOR \\w+ TO awfishub_app`, 'g'))).map((m) => m[1]).sort();
    assert.deepEqual(pols, e.policies, table);
    assert.match(all, /EXECUTE pg_catalog\.format\('REVOKE ALL ON TABLE public\.%I FROM PUBLIC', t\)/);
  }
  assert.doesNotMatch(all, /CREATE POLICY [^;]+ TO (?!awfishub_app)/);
  // History tables refuse UPDATE/DELETE/TRUNCATE for every session.
  for (const t of ['AssetAssignment', 'AssetMaintenance', 'ProjectActivity', 'ProjectReview']) assert.ok(all.includes(`'${t}'`), t);
  assert.match(all, /rbac_append_only_update/);
});

test('A3 migration: author/host immutable, no direct PUBLISHED insert, one-way publication, publisher holds media.publish and is not the creator', () => {
  const s = code(sql(WAVE_A[3]));
  assert.match(s, /n->>creator_col IS DISTINCT FROM o->>creator_col/);
  assert.match(s, /a %s is created as %s/);
  assert.match(s, /\('SUBMITTED', 'PUBLISHED'\)/);
  assert.doesNotMatch(s, /\('DRAFT', 'PUBLISHED'\)|\('RECORDED', 'PUBLISHED'\)|\('SCHEDULED', 'PUBLISHED'\)/);
  assert.match(s, /publication fields are immutable once set/);
  assert.match(s, /rbac_holds_code\(NEW\."publishedById", 'media\.publish'\)/);
  assert.match(s, /cannot publish their own work/);
  assert.match(s, /"publishedById" IS NULL OR "publishedById" <> "authorId"/);
  assert.match(s, /"publishedById" IS NULL OR "publishedById" <> "hostId"/);
});

// ========================= A1: assets =========================

test('A1: holders see only assets currently assigned to them; managers see the register', async () => {
  const me = randomUUID();
  const holder = ctxOf([['assets.view_own', 'OWN']], { id: me });
  const r = recorder();
  assert.equal((await handleListAssets(req('GET', '/api/assets'), as(holder, r.db))).status, 200);
  for (const c of r.calls) assert.deepEqual((c.args as { where: { AND: unknown[] } }).where.AND[0], { assignedToId: { in: [me] } });
  const manager = ctxOf([['assets.manage', 'ORG']]);
  const m = recorder();
  assert.equal((await handleListAssets(req('GET', '/api/assets'), as(manager, m.db))).status, 200);
  assert.deepEqual((m.calls[0].args as { where: { AND: unknown[] } }).where.AND[0], {});
  assert.equal((await handleListAssets(req('GET', '/api/assets'), as(ctxOf([])))).status, 403);
  // Single asset: a holder's lookup is filtered by their own id (another holder's asset is a 404).
  const one = recorder();
  assert.equal((await handleGetAsset(req('GET', `/api/assets/${ID}`), ID, as(holder, one.db))).status, 404);
  assert.deepEqual((one.find('asset', 'findFirst')[0].args as { where: unknown }).where, { AND: [{ assignedToId: { in: [me] } }, { id: ID }] });
});

test('A1: only an ORG manager changes assets; status and holder are never body fields', async () => {
  const holder = ctxOf([['assets.view_own', 'OWN']]);
  assert.equal((await handleCreateAsset(req('POST', '/api/assets', { assetTag: 'A-1', name: 'Laptop', categoryId: ID }), as(holder))).status, 403);
  const manager = ctxOf([['assets.manage', 'ORG']]);
  for (const body of [{ status: 'RETIRED' }, { assignedToId: ID }, { actorId: ID }]) {
    assert.equal((await handleUpdateAsset(req('PATCH', `/api/assets/${ID}`, body), ID, as(manager))).status, 400, JSON.stringify(body));
  }
});

test('A1: custody and status follow the approved rules and write history', async () => {
  const manager = ctxOf([['assets.manage', 'ORG']]);
  const asset = (s: string, holderId: string | null = null) => recorder({ ...locked, 'asset.findUniqueOrThrow': { id: ID, assetTag: 'A-1', name: 'Laptop', status: s, assignedToId: holderId }, 'employee.findUnique': { id: ID, status: 'ACTIVE', isDemo: false } });
  assert.equal(await status(changeCustody(asset('ASSIGNED', ID).db, manager, ID, { action: 'ASSIGN', employeeId: randomUUID() }, null)), 409);
  assert.equal(await status(changeCustody(asset('AVAILABLE').db, manager, ID, { action: 'RETURN' }, null)), 409);
  const ok = asset('AVAILABLE');
  const to = randomUUID();
  assert.equal(await status(changeCustody(ok.db, manager, ID, { action: 'ASSIGN', employeeId: to }, null)), 200);
  const h = ok.find('assetAssignment', 'create')[0].args as { data: Record<string, unknown> };
  assert.deepEqual([h.data.action, h.data.fromEmployeeId, h.data.toEmployeeId, h.data.actorId], ['ASSIGN', null, to, manager.actorId]);
  const inactive = recorder({ ...locked, 'asset.findUniqueOrThrow': { id: ID, assetTag: 'A', name: 'L', status: 'AVAILABLE', assignedToId: null }, 'employee.findUnique': { id: to, status: 'INACTIVE', isDemo: false } });
  assert.equal(await status(changeCustody(inactive.db, manager, ID, { action: 'ASSIGN', employeeId: to }, null)), 422);
  assert.equal(await status(changeStatus(asset('ASSIGNED', ID).db, manager, ID, 'IN_REPAIR', 'broken', null)), 409, 'return first');
  assert.equal(await status(changeStatus(asset('RETIRED').db, manager, ID, 'AVAILABLE', 'back', null)), 409, 'RETIRED is final');
  assert.deepEqual(STATUS_TRANSITIONS.RETIRED, []);
  assert.equal(await status(changeCustody(asset('AVAILABLE').db, ctxOf([['assets.manage', 'OWN']]), ID, { action: 'ASSIGN', employeeId: to }, null)), 403);
});

// ========================= A2: projects =========================

test('A2: OWN scope is owner OR current member; ORG sees all; a manager does not see reports’ projects', async () => {
  const me = randomUUID();
  const report = randomUUID();
  const employee = ctxOf([['projects.view', 'OWN']], { id: me, direct: [report] });
  const r = recorder();
  assert.equal((await handleListProjects(req('GET', '/api/projects'), as(employee, r.db))).status, 200);
  const scope = (r.calls[0].args as { where: { AND: unknown[] } }).where.AND[0];
  assert.deepEqual(scope, { OR: [{ ownerId: { in: [me] } }, { members: { some: { employeeId: { in: [me] } } } }] });
  assert.ok(!JSON.stringify(scope).includes(report), 'no direct-report expansion');
  assert.deepEqual(PROJECT_SCOPE.employee, ['ownerId', 'members.some.employeeId']);
  const org = recorder();
  await handleListProjects(req('GET', '/api/projects'), as(ctxOf([['projects.view', 'ORG']]), org.db));
  assert.deepEqual((org.calls[0].args as { where: { AND: unknown[] } }).where.AND[0], {});
});

test('A2: single project: owner and current member see it; non-member and removed member get 404', async () => {
  const owner = randomUUID();
  const member = randomUUID();
  const row = (members: string[]) => ({ id: ID, ownerId: owner, status: 'PROPOSED', members: members.map((id) => ({ id: randomUUID(), createdAt: new Date(), employee: { id } })), reviews: [], activities: [] });
  const get = async (who: string, members: string[]) => (await handleGetProject(req('GET', `/api/projects/${ID}`), ID, as(ctxOf([['projects.view', 'OWN']], { id: who }), recorder({ 'project.findUnique': row(members) }).db))).status;
  assert.equal(await get(owner, []), 200);
  assert.equal(await get(member, [member]), 200);
  assert.equal(await get(randomUUID(), [member]), 404);
  assert.equal(await get(member, []), 404, 'removed member');
});

test('A2: membership changes are manager-only and recorded in append-only activity', async () => {
  const manager = ctxOf([['projects.view', 'ORG'], ['projects.manage', 'ORG']]);
  const owner = randomUUID();
  const emp = randomUUID();
  const proj = (members: string[]) => recorder({ ...locked, 'project.findUniqueOrThrow': { id: ID, ownerId: owner, status: 'IN_PROGRESS', title: 'P', members: members.map((employeeId) => ({ employeeId })) }, 'employee.findUnique': { status: 'ACTIVE', isDemo: false } });
  const add = proj([]);
  assert.equal(await status(addMember(add.db, manager, ID, emp, null)), 200);
  assert.equal((add.find('projectActivity', 'create')[0].args as { data: { action: string; subjectEmployeeId: string } }).data.action, 'MEMBER_ADD');
  const rm = proj([emp]);
  assert.equal(await status(removeMember(rm.db, manager, ID, emp, null)), 200);
  assert.deepEqual((rm.find('projectMember', 'deleteMany')[0].args as { where: unknown }).where, { projectId: ID, employeeId: emp });
  assert.equal((rm.find('projectActivity', 'create')[0].args as { data: { action: string } }).data.action, 'MEMBER_REMOVE');
  assert.equal(await status(addMember(proj([]).db, ctxOf([['projects.view', 'OWN']], { id: owner }), ID, emp, null)), 403, 'owners cannot widen visibility');
});

test('A2: owner proposes and submits; the owner never reviews; reviews need ORG projects.manage', async () => {
  const owner = randomUUID();
  const ownerCtx = ctxOf([['projects.view', 'OWN'], ['projects.propose', 'OWN']], { id: owner });
  assert.equal((await handleProposeProject(req('POST', '/api/projects', { title: 'New idea', description: 'x', ownerId: randomUUID() }), as(ownerCtx))).status, 400, 'ownerId is not a body field');
  const p = (s: string) => recorder({ ...locked, 'project.findUniqueOrThrow': { id: ID, ownerId: owner, status: s, title: 'P', members: [] } });
  assert.equal(await status(transitionProject(p('PROPOSED').db, ownerCtx, ID, 'UNDER_REVIEW', null, null)), 200);
  assert.equal(await status(transitionProject(p('UNDER_REVIEW').db, ownerCtx, ID, 'IN_PROGRESS', null, null)), 409, 'review decides');
  const ownerManager = ctxOf([['projects.view', 'ORG'], ['projects.manage', 'ORG']], { id: owner });
  assert.equal(await status(recordReview(p('UNDER_REVIEW').db, ownerManager, ID, 'APPROVED', null, null)), 403, 'own project');
  const reviewer = ctxOf([['projects.view', 'ORG'], ['projects.manage', 'ORG']]);
  const ok = p('UNDER_REVIEW');
  assert.equal(await status(recordReview(ok.db, reviewer, ID, 'CHANGES_REQUESTED', 'Add a budget', null)), 200);
  assert.deepEqual((ok.find('project', 'update')[0].args as { data: unknown }).data, { status: 'PROPOSED' });
  assert.equal((await handleReviewProject(req('POST', `/api/projects/${ID}/reviews`, { decision: 'REJECTED' }), ID, as(reviewer))).status, 400, 'comment required');
  assert.equal((await handleReviewProject(req('POST', `/api/projects/${ID}/reviews`, { decision: 'APPROVED', reviewerId: owner }), ID, as(reviewer))).status, 400);
});

// ========================= A3: media =========================

test('A3: request bodies can never set author, host, publisher, publication time or status', async () => {
  const mediaUser = ctxOf([['media.view', 'ORG'], ['media.manage', 'OWN']]);
  for (const k of MEDIA_FORBIDDEN_FIELDS) {
    const extra = { [k]: k.endsWith('At') ? new Date().toISOString() : k === 'status' ? 'PUBLISHED' : ID };
    assert.equal((await handleCreateMedia(req('POST', '/api/media', { title: 'Title', type: 'ARTICLE', body: 'b', ...extra }), as(mediaUser))).status, 400, `create ${k}`);
    assert.equal((await handleUpdateMedia(req('PATCH', `/api/media/${ID}`, extra), ID, as(mediaUser))).status, 400, `update ${k}`);
    assert.equal((await handleCreatePodcast(req('POST', '/api/podcasts', { title: 'Title', ...extra }), as(mediaUser))).status, 400, `podcast ${k}`);
    assert.equal((await handleUpdatePodcast(req('PATCH', `/api/podcasts/${ID}`, extra), ID, as(mediaUser))).status, 400, `podcast update ${k}`);
    assert.equal((await handleTransitionMedia(req('POST', `/api/media/${ID}/transition`, { to: 'PUBLISHED', ...extra }), ID, as(mediaUser))).status, 400, `transition ${k}`);
  }
  const create = recorder();
  assert.equal((await handleCreateMedia(req('POST', '/api/media', { title: 'Title', type: 'ARTICLE', body: 'b' }), as(mediaUser, create.db))).status, 201);
  const data = (create.find('mediaItem', 'create')[0].args as { data: Record<string, unknown> }).data;
  assert.equal(data.authorId, mediaUser.actorId);
  assert.equal(data.status, 'DRAFT');
});

test('A3: no self-publication; only SUBMITTED -> PUBLISHED; the publisher is the verified caller', async () => {
  const author = randomUUID();
  const authorPublisher = ctxOf([['media.view', 'ORG'], ['media.manage', 'ORG'], ['media.publish', 'ORG']], { id: author });
  const publisher = ctxOf([['media.view', 'ORG'], ['media.publish', 'ORG']]);
  const author2 = ctxOf([['media.view', 'ORG'], ['media.manage', 'OWN']], { id: author });
  const item = (s: string) => recorder({ ...locked, 'mediaItem.findUniqueOrThrow': { id: ID, authorId: author, status: s, title: 'T' } });
  assert.equal(await status(transitionItem(item('SUBMITTED').db, authorPublisher, ID, 'PUBLISHED', null)), 403, 'author with publish');
  assert.equal(await status(transitionItem(item('SUBMITTED').db, author2, ID, 'PUBLISHED', null)), 403, 'author without publish');
  assert.equal(await status(transitionItem(item('DRAFT').db, publisher, ID, 'PUBLISHED', null)), 404, 'others’ drafts are invisible to a publisher');
  assert.equal(await status(transitionItem(item('DRAFT').db, ctxOf([['media.manage', 'ORG'], ['media.publish', 'ORG']]), ID, 'PUBLISHED', null)), 409, 'DRAFT -> PUBLISHED never');
  const ok = item('SUBMITTED');
  assert.equal(await status(transitionItem(ok.db, publisher, ID, 'PUBLISHED', null)), 200);
  const upd = (ok.find('mediaItem', 'update')[0].args as { data: { status: string; publishedBy: unknown; publishedAt: Date } }).data;
  assert.deepEqual(upd.publishedBy, { connect: { id: publisher.actorId } });
  assert.equal(upd.status, 'PUBLISHED');
  assert.equal(await status(transitionItem(item('ARCHIVED').db, publisher, ID, 'PUBLISHED', null)), 409);
  const host = randomUUID();
  const pod = (s: string) => recorder({ ...locked, 'podcast.findUniqueOrThrow': { id: ID, hostId: host, status: s, title: 'T' } });
  assert.equal(await status(transitionPodcast(pod('SUBMITTED').db, ctxOf([['media.view', 'ORG'], ['media.publish', 'ORG']], { id: host }), ID, 'PUBLISHED', null)), 403, 'host publishes own');
  assert.equal(await status(transitionPodcast(pod('RECORDED').db, publisher, ID, 'PUBLISHED', null)), 404, 'RECORDED invisible to a publisher');
  assert.equal(await status(transitionPodcast(pod('SUBMITTED').db, publisher, ID, 'PUBLISHED', null)), 200);
});

test('A3: employees see published content only; publishers see the queue but never others’ drafts', async () => {
  const employee = ctxOf([['media.view', 'ORG']]);
  assert.deepEqual(visibilityWhere(employee, 'media'), { status: { in: ['PUBLISHED'] } });
  const publisher = ctxOf([['media.view', 'ORG'], ['media.publish', 'ORG']]);
  assert.deepEqual(visibilityWhere(publisher, 'media'), { status: { in: ['ARCHIVED', 'PUBLISHED', 'SUBMITTED'] } });
  const mediaUser = ctxOf([['media.view', 'ORG'], ['media.manage', 'OWN']]);
  assert.deepEqual(visibilityWhere(mediaUser, 'media'), { OR: [{ status: { in: ['PUBLISHED'] } }, { authorId: mediaUser.actorId }] });
  assert.deepEqual(visibilityWhere(ctxOf([['media.manage', 'ORG']], { founder: true }), 'podcast'), {});
  const r = recorder();
  assert.equal((await handleListMedia(req('GET', '/api/media'), as(employee, r.db))).status, 200);
  assert.deepEqual((r.calls[0].args as { where: { AND: unknown[] } }).where.AND[0], { status: { in: ['PUBLISHED'] } });
  const draft = recorder({ 'mediaItem.findUnique': { id: ID, status: 'DRAFT', author: { id: randomUUID() } } });
  assert.equal((await handleGetMedia(req('GET', `/api/media/${ID}`), ID, as(employee, draft.db))).status, 404);
  assert.equal((await handleListMedia(req('GET', '/api/media'), as(ctxOf([])))).status, 403);
});

// ========================= database baselines (offline) =========================

test('baselines: historical 11/19/24/25/26 27-migration delegation-policy and 28-migration minimal-admin baselines are distinct', async () => {
  const { classifyPgBaseline, migrationDirectories, PG_BASELINES } = await import('../pg-test-harness');
  const dirs = migrationDirectories();
  assert.ok(dirs.length >= PG_BASELINES['admin-delegation-policy'], 'later forward migrations extend the directory without changing pinned historical baselines');
  assert.equal(dirs[PG_BASELINES['original-11'] - 1], '20261208100000_hierarchy_manage_permission');
  assert.equal(dirs[PG_BASELINES['phase-9.1'] - 1], '20261211130000_manager_tasks_manage');
  assert.equal(dirs[PG_BASELINES['wave-a'] - 1], '20261212140000_wave_a_catalog');
  assert.equal(dirs[PG_BASELINES['wave-a-fix1'] - 1], A_FIX1);
  assert.equal(dirs[PG_BASELINES['wave-a-fix1-history'] - 1], '20261212160000_wave_a_fix1_history_integrity');
  assert.equal(dirs[PG_BASELINES['admin-delegation-policy'] - 1], '20261213100000_admin_delegation_policy');
  assert.equal(classifyPgBaseline(dirs.slice(0, 11), dirs), 'original-11');
  assert.equal(classifyPgBaseline(dirs.slice(0, 18), dirs), null, 'Phase 9.1 is incomplete before its manager task follow-up');
  assert.equal(classifyPgBaseline(dirs.slice(0, 19), dirs), 'phase-9.1');
  assert.equal(classifyPgBaseline(dirs.slice(0, 24), dirs), 'wave-a', 'pre-A-FIX-1 baseline remains 24 migrations');
  assert.equal(classifyPgBaseline(dirs.slice(0, 25), dirs), 'wave-a-fix1', 'A-FIX-1 baseline is exactly 25 migrations');
  assert.equal(classifyPgBaseline(dirs.slice(0, 26), dirs), 'wave-a-fix1-history', 'history-integrity baseline remains supported at 26 migrations');
  assert.equal(classifyPgBaseline(dirs, dirs.slice(0, 26)), null, 'the delegation-policy migration is part of the current baseline');
  assert.equal(classifyPgBaseline(dirs.slice(0, 27), dirs), 'admin-delegation-policy', 'delegation-policy baseline is exactly 27 migrations');
  assert.equal(dirs[27], '20261213110000_admin_minimal_catalogue');
  const adminMinimalBaseline = dirs.slice(0, PG_BASELINES['admin-minimal-catalogue']);
  assert.equal(classifyPgBaseline(adminMinimalBaseline, dirs), 'admin-minimal-catalogue', 'minimal ADMIN baseline is exactly 28 migrations');
  assert.equal(classifyPgBaseline([...adminMinimalBaseline].reverse(), dirs), 'admin-minimal-catalogue', 'baseline row order does not matter, names do');
  for (const n of [0, 10, 12, 14, 22]) assert.equal(classifyPgBaseline(dirs.slice(0, n), dirs), null, `${n} migrations`);
  assert.equal(classifyPgBaseline([...dirs.slice(0, 10), dirs[11]], dirs), null, 'a skipped migration');
  assert.equal(classifyPgBaseline([...dirs.slice(0, 10), '20261208100000_other'], dirs), null, 'a foreign migration');
  assert.equal(classifyPgBaseline([...dirs.slice(0, 10), dirs[9]], dirs), null, 'a duplicate row');
});

test('A-FIX-1 history integrity migration binds custody history to both asset states', () => {
  const sql = readFileSync(join(process.cwd(), 'prisma', 'migrations', '20261212160000_wave_a_fix1_history_integrity', 'migration.sql'), 'utf8');
  assert.match(sql, /FOR UPDATE/);
  assert.match(sql, /asset assignment requires an available, unassigned asset/);
  assert.match(sql, /asset history source does not match the current asset holder/);
  assert.match(sql, /CREATE CONSTRAINT TRIGGER "AssetAssignment_final_guard"/);
  assert.match(sql, /DEFERRABLE INITIALLY DEFERRED/);
  assert.match(sql, /asset history does not match the final asset holder/);
  assert.match(sql, /asset return does not match the final asset state/);
});

test('baselines: every PostgreSQL suite declares its supported baseline; G3 remains pinned to original-11', () => {
  const declared = (file: string) => {
    const m = /requirePgBaseline\(owner, '[^']+', \[([^\]]*)\]\)/.exec(readFileSync(join(process.cwd(), file), 'utf8'));
    return m ? m[1].split(',').map((s) => s.trim().replace(/'/g, '')).sort() : null;
  };
  assert.deepEqual(declared('src/lib/g3-migrations.pg.test.ts'), ['original-11']);
  assert.deepEqual(declared('src/lib/ops/wave-a.pg.test.ts'), ['admin-delegation-policy', 'wave-a-fix1-history']);
  for (const f of ['src/lib/employee-mutations.pg.test.ts', 'src/lib/ops/core-ops.pg.test.ts', 'src/lib/ops/platform.pg.test.ts']) {
    assert.deepEqual(declared(f), ['admin-delegation-policy', 'original-11', 'phase-9.1', 'wave-a', 'wave-a-fix1', 'wave-a-fix1-history'], f);
  }
});

// ADMIN-FINAL: these use the repository's existing recording fakes, not a live database.
test('ADMIN policy reads are ORG-gated and missing policy never falls back', async () => {
  const actor = ctxOf([['rbac.view', 'ORG'], ['rbac.roles.assign', 'ORG']], { admin: true });
  const r = recorder({ $queryRaw: [{ code: 'EMPLOYEE' }] });
  const response = await handleAdminDelegationPolicy(req('GET', '/api/rbac/admin-delegation-policy'), as(actor, r.db));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { approvedRoleCodes: ['EMPLOYEE'] });
  assert.equal((await handleAdminDelegationPolicy(req('GET', '/api/rbac/admin-delegation-policy'), as(ctxOf([['rbac.view', 'ORG'], ['rbac.roles.assign', 'ORG']])))).status, 403);
  const unavailable = recorder({ $queryRaw: () => { throw new Error('missing policy table'); } });
  const denied = await handleAdminDelegationPolicy(req('GET', '/api/rbac/admin-delegation-policy'), as(actor, unavailable.db));
  assert.ok(!denied.ok);
});

test('department catalogue requires ORG and selects metadata only', async () => {
  const r = recorder({ 'department.findMany': [{ id: ID, name: 'Example', isActive: true }] });
  const actor = ctxOf([['departments.catalogue.view', 'ORG']], { admin: true });
  const response = await handleDepartmentCatalogue(req('GET', '/api/departments/catalogue'), as(actor, r.db));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [{ id: ID, name: 'Example', isActive: true }]);
  assert.deepEqual((r.find('department', 'findMany')[0].args as { select: unknown }).select, { id: true, name: true, isActive: true });
  for (const held of [[['departments.catalogue.view', 'OWN']], [['departments.view', 'ORG']]] as Held[][]) {
    assert.equal((await handleDepartmentCatalogue(req('GET', '/api/departments/catalogue'), as(ctxOf(held)))).status, 403);
  }
});

test('ADMIN legacy grant capability cannot authorize department mutation, even with another role holding it', async () => {
  const actor = ctxOf([['rbac.grants.manage', 'ORG']], { admin: true });
  const response = await handleGrantDepartment(req('POST', `/api/rbac/employees/${ID}/department-grants`, { permissionCode: 'tasks.view', departmentId: ID, reason: 'test denial' }), ID, as(actor));
  assert.equal(response.status, 403);
});
