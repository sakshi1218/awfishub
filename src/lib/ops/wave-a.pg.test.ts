// Wave A real-PostgreSQL tests: A0-1 system-assigned roles (owner-run procedure, hash-chained log, reconciliation),
// A2 assets, A3 projects and A4 media/podcasts, against the real triggers, grants and row level security.
// Services run as the RUNTIME login (awfishub_t_app); the A0 procedure, catalogue checks and tamper probes run as the
// owner. Every probe that would change the schema or forge history runs inside a transaction that is ALWAYS rolled back.
//
// Baseline: requires the wave-a-fix1 baseline (all 25 migrations, exactly). On any other database before() fails with a
// clear message and no test runs. Opt-in: skipped unless AWFISHUB_PG_TEST_URL and AWFISHUB_PG_TEST_APP_URL are set; the
// harness refuses any target other than localhost:5432/awfishub_migration_check.
// Persisted rows: fixture employees RBT-WA-<run>-* (roles revoked through the ledger, system roles through the procedure,
// employees deactivated), and the business/history rows they created (assets, projects, media, the RoleAdministrationLog
// entries of the procedure calls): all of it is permanent history by design. Run this file on its own.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import {
  assertFixturesClean, connectPgTest, ownerAssignRole, PgFixtureLedger, pgTestSkip, pgTestTargets, requirePgBaseline, testApprovalRef,
} from '../pg-test-harness';
import { loadActorData } from '../authz-data';
import { loadActorContext, type ActorContext, type ContextResult } from '../authz-core';
import { OpsError, type OpsDb } from './core';
import { assignRole, revokeRole } from './rbac-admin';
import { changeCustody, changeStatus, createAsset, createCategory, handleGetAsset, handleListAssets } from './assets';
import { addMember, handleGetProject, handleListProjects, proposeProject, recordReview, removeMember, transitionProject, updateProject } from './projects';
import { createItem, createPodcast, handleGetMedia, transitionItem, transitionPodcast, updateItem, updatePodcast } from './media';

const skip = pgTestSkip(process.env, ['owner', 'app']);
const targets = skip ? {} : pgTestTargets();
let owner: PrismaClient;
let app: PrismaClient;
const ledger = new PgFixtureLedger('wave-a');
const PREFIX = 'RBT-WA-';
const PROC = `public.awfishub_system_role_change(text,uuid,text,text,uuid,text,text)`;
type Sql = Pick<PrismaClient, '$executeRawUnsafe' | '$queryRawUnsafe'>;

// ---------- fixtures ----------

let F = '', ADM = '', MED = '', M = '', E1 = '', E2 = '', E3 = '', FIN = '', GONE = '';

async function mkEmp(opts: { manager?: string | null; status?: 'ACTIVE' | 'INACTIVE' } = {}) {
  const id = randomUUID();
  const code = ledger.code(PREFIX);
  const t = code.slice(PREFIX.length);
  ledger.trackEmployee(id);
  await owner.$executeRawUnsafe(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "role", "status", "isDemo", "identityVerifiedAt",
                                   "reportingManagerId", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', 'EMPLOYEE', $6, false, now(), $5::uuid, now())`,
    id, code, `WA Test ${t}`, `rbt-wa-${t}@example.test`, opts.manager ?? null, opts.status ?? 'ACTIVE');
  return id;
}
async function assign(employeeId: string, ...roles: string[]) {
  for (const role of roles) await ownerAssignRole(owner, employeeId, role, F, 'wave-a pg test');
  return employeeId;
}
async function ctxOf(id: string): Promise<ActorContext> {
  const r = loadActorContext(id, await loadActorData(app, id));
  assert.ok(r.ok, JSON.stringify(r));
  return r.ctx;
}
const db = () => app as unknown as OpsDb;
const deps = async (id: string) => {
  const ctx = await ctxOf(id);
  return { authorize: async (): Promise<ContextResult> => ({ ok: true, ctx }), db: db() };
};
const get = (url: string) => new Request(`http://localhost:3000${url}`, { method: 'GET' });
const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    if (e instanceof OpsError) return e.status;
    throw e;
  }
};
const q = <T>(c: Sql, sql: string, ...args: unknown[]) => c.$queryRawUnsafe<T[]>(sql, ...args);

// ---------- rolled-back probes ----------

const ROLLBACK = new Error('wave-a probe rollback');
/** Runs fn in a transaction that is always rolled back. */
async function rolledBack(c: PrismaClient, fn: (tx: Sql) => Promise<void>, isolationLevel?: 'RepeatableRead') {
  try {
    await c.$transaction(async (tx) => {
      await fn(tx);
      throw ROLLBACK;
    }, isolationLevel ? { isolationLevel } : undefined);
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
}
/** The statement must fail (inside its own rolled-back transaction) with a message matching `re`. */
async function refused(c: PrismaClient, re: RegExp, sql: string, ...args: unknown[]) {
  let err: unknown = null;
  await rolledBack(c, async (tx) => {
    try {
      await tx.$queryRawUnsafe(sql, ...args);
    } catch (e) {
      err = e;
    }
  });
  assert.ok(err, `expected refusal ${re} for: ${sql}`);
  assert.match(String((err as Error).message), re, sql);
}
const reconcile = (c: Sql) => q<{ issue: string; detail: string }>(c, `SELECT issue, detail FROM public.awfishub_role_admin_reconcile() ORDER BY 1, 2`);
const issues = async (c: Sql) => (await reconcile(c)).map((r) => r.issue);
const callProc = (c: Sql, action: string, employee: string, role: string, ref: string, approver: string, note = 'wave-a pg test operator note', reason = 'wave-a pg test') =>
  q<{ id: string }>(c, `SELECT ${PROC.replace(/\(.*$/, '')}($1, $2::uuid, $3, $4, $5::uuid, $6, $7)::text AS id`, action, employee, role, ref, approver, note, reason);
const assignmentOf = async (employee: string, role: string) =>
  (await q<{ id: string }>(owner, `SELECT er."id"::text AS id FROM public."EmployeeRole" er JOIN public."Role" r ON r."id" = er."roleId"
     WHERE er."employeeId" = $1::uuid AND r."code" = $2 AND er."revokedAt" IS NULL`, employee, role))[0]?.id;

before(async () => {
  if (skip) return;
  owner = await connectPgTest('owner', targets.owner!);
  await requirePgBaseline(owner, 'wave-a', ['wave-a-fix1-history', 'admin-delegation-policy']);
  app = await connectPgTest('app', targets.app!);
  F = await mkEmp();
  await owner.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, r."id", NULL, 'wave-a pg test Founder (system procedure)', now() - interval '1 second'
     FROM public."Role" r WHERE r."code" = 'FOUNDER'`, randomUUID(), F);
  ADM = await assign(await mkEmp(), 'ADMIN');
  MED = await assign(await mkEmp(), 'EMPLOYEE', 'MEDIA');
  M = await assign(await mkEmp(), 'EMPLOYEE', 'MANAGER');
  E1 = await assign(await mkEmp({ manager: M }), 'EMPLOYEE');
  E2 = await assign(await mkEmp({ manager: M }), 'EMPLOYEE');
  E3 = await assign(await mkEmp(), 'EMPLOYEE');
  FIN = await assign(await mkEmp(), 'FINANCE');
  GONE = await mkEmp({ status: 'INACTIVE' });
});

after(async () => {
  if (skip || !owner) return;
  try {
    const report = await ledger.cleanup(owner);
    console.log(`# cleanup ${JSON.stringify(report)}`);
    assertFixturesClean(report);
    assert.deepEqual(await reconcile(owner), [], 'reconciliation is clean after cleanup (system roles revoked through the procedure)');
  } finally {
    await app?.$disconnect();
    await owner.$disconnect();
  }
});

// ========================= catalogue and privileges =========================

test('WA catalogue: 54 permissions, 11 roles, 224 role permissions; ELEVATED_DIRECTOR 48; FINANCE 0; system roles ADMIN and MEDIA', { skip }, async () => {
  const [c] = await q<Record<string, unknown>>(owner,
    `SELECT (SELECT count(*)::int FROM public."Permission") AS permissions, (SELECT count(*)::int FROM public."Role") AS roles,
            (SELECT count(*)::int FROM public."RolePermission") AS role_permissions,
            (SELECT count(*)::int FROM public."BundlePermission") AS bundle_permissions,
            (SELECT count(*)::int FROM public."RolePermission" rp JOIN public."Role" r ON r."id" = rp."roleId" WHERE r."code" = 'FINANCE') AS finance,
            (SELECT string_agg("code", ',' ORDER BY "code") FROM public."Role" WHERE "systemAssignOnly") AS system_roles`);
  assert.deepEqual(c, { permissions: 54, roles: 11, role_permissions: 224, bundle_permissions: 48, finance: 0, system_roles: 'ADMIN,MEDIA' });
  const matrix = await q<{ m: string }>(owner,
    `SELECT r."code" || ':' || p."code" || ':' || rp."scope" AS m FROM public."RolePermission" rp
     JOIN public."Role" r ON r."id" = rp."roleId" JOIN public."Permission" p ON p."id" = rp."permissionId"
     WHERE p."code" IN ('assets.view_own', 'assets.manage', 'projects.view', 'projects.propose', 'projects.manage', 'media.view', 'media.manage', 'media.publish')
     ORDER BY 1`);
  // FOUNDER is included only through its explicit rows; no MANAGER, DIRECTOR, HR or FINANCE row for any Wave A permission.
  for (const row of matrix) assert.match(row.m, /^(ADMIN|EMPLOYEE|FOUNDER|MEDIA):/, row.m);
  assert.ok(matrix.some((r) => r.m === 'ADMIN:projects.manage:ORG') && matrix.some((r) => r.m === 'ADMIN:assets.manage:ORG'));
  assert.ok(!matrix.some((r) => /^EMPLOYEE:.*\.(manage|publish):/.test(r.m)), 'EMPLOYEE manages nothing');
  assert.deepEqual(matrix.filter((r) => r.m.startsWith('MEDIA:')).map((r) => r.m), ['MEDIA:media.manage:OWN', 'MEDIA:media.view:ORG']);
});

test('WA privileges: exact runtime grants on the 11 Wave A tables; RLS on; no PUBLIC; procedure and log owner-only', { skip }, async () => {
  const expected: Record<string, string> = {
    RoleAdministrationLog: '', AssetCategory: 'SIU', Asset: 'SIU', AssetAssignment: 'SI', AssetMaintenance: 'SI', Project: 'SIU',
    ProjectMember: 'SID', ProjectActivity: 'SI', ProjectReview: 'SI', MediaItem: 'SIU', Podcast: 'SIU',
  };
  const rows = await q<{ t: string; p: string; rls: boolean; forced: boolean; pub: number; policies: number }>(owner,
    `SELECT c.relname::text AS t,
            (CASE WHEN has_table_privilege('awfishub_app', c.oid, 'SELECT') THEN 'S' ELSE '' END ||
             CASE WHEN has_table_privilege('awfishub_app', c.oid, 'INSERT') THEN 'I' ELSE '' END ||
             CASE WHEN has_table_privilege('awfishub_app', c.oid, 'UPDATE') THEN 'U' ELSE '' END ||
             CASE WHEN has_table_privilege('awfishub_app', c.oid, 'DELETE') THEN 'D' ELSE '' END ||
             CASE WHEN has_table_privilege('awfishub_app', c.oid, 'TRUNCATE') THEN 'T' ELSE '' END) AS p,
            c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
            (SELECT count(*)::int FROM aclexplode(c.relacl) a WHERE a.grantee = 0) AS pub,
            (SELECT count(*)::int FROM pg_policy pol WHERE pol.polrelid = c.oid) AS policies
     FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname = ANY($1::text[])`, Object.keys(expected));
  assert.equal(rows.length, 11);
  for (const r of rows) {
    assert.equal(r.p, expected[r.t], `awfishub_app on ${r.t}`);
    assert.deepEqual([r.t, r.rls, r.forced, r.pub], [r.t, true, false, 0]);
    assert.equal(r.policies, expected[r.t].length, `${r.t}: one policy per granted command`);
  }
  const fns = await q<{ f: string; who: string }>(owner,
    `SELECT f AS f, r AS who FROM unnest(ARRAY[$1, 'public.awfishub_role_admin_reconcile()']) f, unnest(ARRAY['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system']) r
     WHERE has_function_privilege(r, f::regprocedure, 'EXECUTE')`, PROC);
  assert.deepEqual(fns, [], 'no runtime, operator or system role may execute the procedure or the reconciliation');
  await refused(app, /permission denied for table RoleAdministrationLog/, `SELECT count(*) FROM public."RoleAdministrationLog"`);
  await refused(app, /permission denied for function awfishub_system_role_change/,
    `SELECT public.awfishub_system_role_change('ASSIGN', $1::uuid, 'MEDIA', $2, $3::uuid, 'app attempt', 'app attempt')`, E1, testApprovalRef(), F);
});

// ========================= A0-1: system-assigned roles =========================

test('A0 baseline: existing ADMIN assignments were recorded unchanged; reconciliation is clean', { skip }, async () => {
  assert.deepEqual(await reconcile(owner), []);
  const [b] = await q<{ ok: boolean; bad: number }>(owner,
    `SELECT coalesce(max(l."id") FILTER (WHERE l."action" = 'BASELINE'), 0) < coalesce(min(l."id") FILTER (WHERE l."action" <> 'BASELINE'), 9223372036854775807) AS ok,
            count(*) FILTER (WHERE l."action" = 'BASELINE' AND (l."viaProcedure" OR l."founderApproverId" IS NOT NULL OR l."roleCode" <> 'ADMIN'
                             OR NOT EXISTS (SELECT 1 FROM public."EmployeeRole" er WHERE er."id" = l."assignmentId" AND er."createdAt" <= l."occurredAt")))::int AS bad
     FROM public."RoleAdministrationLog" l`);
  assert.deepEqual(b, { ok: true, bad: 0 }, 'baseline rows precede every procedure row and describe pre-existing ADMIN rows only');
});

test('A0 application paths: nobody, not even the Founder, assigns or revokes ADMIN or MEDIA through the service (403)', { skip }, async () => {
  const founder = await ctxOf(F);
  for (const role of ['ADMIN', 'MEDIA']) {
    assert.equal(await status(assignRole(db(), founder, E3, role, 'wave-a attempt', null)), 403, `assign ${role}`);
  }
  assert.equal(await status(revokeRole(db(), founder, (await assignmentOf(ADM, 'ADMIN'))!, 'wave-a attempt', null)), 403, 'revoke ADMIN');
  assert.equal(await status(revokeRole(db(), founder, (await assignmentOf(MED, 'MEDIA'))!, 'wave-a attempt', null)), 403, 'revoke MEDIA');
  assert.ok(await assignmentOf(ADM, 'ADMIN'));
});

test('A0 runtime login: direct EmployeeRole writes for ADMIN/MEDIA are refused by the database (rolled back)', { skip }, async () => {
  const msg = /system-assigned roles \(ADMIN, MEDIA\) change only through the owner-run procedure/;
  for (const role of ['ADMIN', 'MEDIA']) {
    await refused(app, msg,
      `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
       SELECT $1::uuid, $2::uuid, r."id", $3::uuid, 'direct', now() FROM public."Role" r WHERE r."code" = $4`, randomUUID(), E3, F, role);
  }
  for (const [emp, role] of [[ADM, 'ADMIN'], [MED, 'MEDIA']]) {
    await refused(app, msg, `UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = $2::uuid, "revokeReason" = 'direct' WHERE "id" = $1::uuid`,
      await assignmentOf(emp, role), F);
  }
  // Re-pointing an ordinary assignment at a system role is caught too.
  await refused(app, /Code: `23514`\. Message: `ERROR: rbac: only revocation is allowed; create a new row instead`/,
    `UPDATE public."EmployeeRole" SET "roleId" = (SELECT "id" FROM public."Role" WHERE "code" = 'MEDIA') WHERE "id" = $1::uuid`, await assignmentOf(E3, 'EMPLOYEE'));
});

test('A0 owner without the procedure: a direct write needs a log entry of the same transaction (rolled back)', { skip }, async () => {
  await refused(owner, /requires its RoleAdministrationLog entry in the same transaction/,
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, r."id", $3::uuid, 'owner direct', now() FROM public."Role" r WHERE r."code" = 'MEDIA'`, randomUUID(), E3, F);
  await refused(owner, /requires its RoleAdministrationLog entry/,
    `UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = $2::uuid, "revokeReason" = 'owner direct' WHERE "id" = $1::uuid`,
    await assignmentOf(ADM, 'ADMIN'), F);
});

test('A0 procedure validation: approval reference, Founder approver, target, role, note, isolation (rolled back)', { skip }, async () => {
  const call = (action: string, emp: string, role: string, ref: string, approver: string, note = 'operator note ok') =>
    `SELECT public.awfishub_system_role_change('${action}', '${emp}'::uuid, '${role}', '${ref}', '${approver}'::uuid, '${note}', 'reason ok')`;
  await refused(owner, /approval reference of the form FA-YYYY-NNNN/, call('ASSIGN', E3, 'MEDIA', 'FA-26-1', F));
  await refused(owner, /approval reference of the form FA-YYYY-NNNN/, call('ASSIGN', E3, 'MEDIA', 'APPROVED', F));
  await refused(owner, /does not currently hold FOUNDER/, call('ASSIGN', E3, 'MEDIA', testApprovalRef(), ADM));
  await refused(owner, /Founder approver cannot be the target/, call('ASSIGN', F, 'MEDIA', testApprovalRef(), F));
  await refused(owner, /changes only system-assigned roles/, call('ASSIGN', E3, 'EMPLOYEE', testApprovalRef(), F));
  await refused(owner, /changes only system-assigned roles/, call('ASSIGN', E3, 'FOUNDER', testApprovalRef(), F));
  await refused(owner, /operator note/, call('ASSIGN', E3, 'MEDIA', testApprovalRef(), F, 'x'));
  await refused(owner, /action must be ASSIGN or REVOKE/, call('DELETE', E3, 'MEDIA', testApprovalRef(), F));
  await refused(owner, /holds no active assignment/, call('REVOKE', E3, 'MEDIA', testApprovalRef(), F));
  await refused(owner, /already holds this role/, call('ASSIGN', MED, 'MEDIA', testApprovalRef(), F));
  await refused(owner, /Founder approver|inactive|not eligible|eligible/i, call('ASSIGN', E3, 'MEDIA', testApprovalRef(), GONE));
  let err: unknown = null;
  await rolledBack(owner, async (tx) => {
    try {
      await callProc(tx, 'ASSIGN', E3, 'MEDIA', testApprovalRef(), F);
    } catch (e) {
      err = e;
    }
  }, 'RepeatableRead');
  assert.match(String((err as Error | null)?.message), /written only under READ COMMITTED/);
});

test('A0 procedure: assign and revoke MEDIA; log, chain, AuditLog and EmployeeRole agree; one approval per action', { skip }, async () => {
  const target = await assign(await mkEmp(), 'EMPLOYEE');
  const ref = testApprovalRef();
  const [head] = await q<{ id: string; h: string }>(owner, `SELECT "id"::text AS id, "rowHash" AS h FROM public."RoleAdministrationLog" ORDER BY "id" DESC LIMIT 1`);
  const [a] = await callProc(owner, 'ASSIGN', target, 'MEDIA', ref, F);
  const assignment = (await assignmentOf(target, 'MEDIA'))!;
  const [log] = await q<Record<string, unknown>>(owner,
    `SELECT "id"::text AS id, "prevHash" AS prev, "action", "stateAtLog", "viaProcedure", "sessionUser" = session_user AS own_session,
            "founderApproverId"::text AS approver, "assignmentId"::text AS assignment, "approvalRef" AS ref, "txid" > 0 AS txid
     FROM public."RoleAdministrationLog" WHERE "id" = $1::bigint`, a.id);
  assert.deepEqual(log, { id: a.id, prev: head.h, action: 'ASSIGN', stateAtLog: 'ACTIVE', viaProcedure: true, own_session: true, approver: F, assignment, ref, txid: true });
  assert.equal(Number(a.id), Number(head.id) + 1, 'ids are allocated monotonically from the head');
  const [er] = await q<{ by: string }>(owner, `SELECT "assignedById"::text AS by FROM public."EmployeeRole" WHERE "id" = $1::uuid`, assignment);
  assert.equal(er.by, F, 'assignedById is the approving Founder');
  const [au] = await q<{ action: string; user: string | null; ref: string }>(owner,
    `SELECT "action", "userId"::text AS user, ("details"::jsonb ->> 'approvalRef') AS ref FROM public."AuditLog" WHERE "entityId" = $1 ORDER BY "createdAt" DESC LIMIT 1`, assignment);
  assert.deepEqual(au, { action: 'RBAC_SYSTEM_ASSIGN', user: null, ref });
  assert.deepEqual(await reconcile(owner), []);
  // The runtime sees the new holder's MEDIA permissions (authz is catalogue-driven).
  assert.ok((await ctxOf(target)).roles.has('MEDIA'));

  await refused(owner, /Code: `23505`\. Message: `Key \("approvalRef", action\)=\(FA-[0-9-]+, ASSIGN\) already exists\.`/,
    `SELECT public.awfishub_system_role_change('ASSIGN', $1::uuid, 'MEDIA', $2, $3::uuid, 'reuse of an approval', 'reuse')`, E3, ref, F);

  const [r] = await callProc(owner, 'REVOKE', target, 'MEDIA', ref, F);
  const [rv] = await q<Record<string, unknown>>(owner,
    `SELECT l."action", l."stateAtLog", l."prevHash" = p."rowHash" AS chained, er."revokedById"::text AS by, er."revokedAt" IS NOT NULL AS revoked
     FROM public."RoleAdministrationLog" l JOIN public."RoleAdministrationLog" p ON p."id" = l."id" - 1
     JOIN public."EmployeeRole" er ON er."id" = l."assignmentId" WHERE l."id" = $1::bigint`, r.id);
  assert.deepEqual(rv, { action: 'REVOKE', stateAtLog: 'REVOKED', chained: true, by: F, revoked: true });
  assert.deepEqual(await reconcile(owner), []);
  await refused(owner, /Code: `23505`\. Message: `Key \("approvalRef", action\)=\(FA-[0-9-]+, REVOKE\) already exists\.`/,
    `SELECT public.awfishub_system_role_change('REVOKE', $1::uuid, 'ADMIN', $2, $3::uuid, 'reuse of an approval', 'reuse')`, ADM, ref, F);
});

test('A0 log is append-only for the owner too (update, delete, truncate refused; rolled back)', { skip }, async () => {
  await refused(owner, /RoleAdministrationLog rows are append-only/, `UPDATE public."RoleAdministrationLog" SET "operatorNote" = 'edited' WHERE "id" = (SELECT max("id") FROM public."RoleAdministrationLog")`);
  await refused(owner, /RoleAdministrationLog rows are permanent history/, `DELETE FROM public."RoleAdministrationLog" WHERE "id" = (SELECT max("id") FROM public."RoleAdministrationLog")`);
  await refused(owner, /RoleAdministrationLog rows are permanent history/, `TRUNCATE public."RoleAdministrationLog"`);
});

test('A0 reconciliation detects owner tampering: disabled trigger, unlogged assignment, altered, deleted and reordered rows, forged entries, changed functions, unflagged role (rolled back)', { skip }, async () => {
  // Needs at least two procedure rows after the baseline (the previous test commits an ASSIGN and a REVOKE).
  const [n] = await q<{ n: number }>(owner, `SELECT count(*)::int AS n FROM public."RoleAdministrationLog" WHERE "action" <> 'BASELINE'`);
  assert.ok(n.n >= 2, 'precondition: procedure rows exist');
  const maxId = `(SELECT max("id") FROM public."RoleAdministrationLog")`;

  await rolledBack(owner, async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE public."EmployeeRole" DISABLE TRIGGER "EmployeeRole_system_assign_only"`);
    const id = randomUUID();
    await tx.$executeRawUnsafe(`INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
      SELECT $1::uuid, $2::uuid, r."id", $3::uuid, 'unlogged', now() FROM public."Role" r WHERE r."code" = 'ADMIN'`, id, E3, F);
    const found = await reconcile(tx);
    assert.ok(found.some((r) => r.issue === 'TRIGGER_MISSING_OR_DISABLED' && r.detail === 'EmployeeRole_system_assign_only'), JSON.stringify(found));
    assert.ok(found.some((r) => r.issue === 'UNLOGGED_ASSIGNMENT' && r.detail === id), JSON.stringify(found));
  });
  await rolledBack(owner, async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE public."RoleAdministrationLog" DISABLE TRIGGER "RoleAdministrationLog_no_update"`);
    await tx.$executeRawUnsafe(`UPDATE public."RoleAdministrationLog" SET "operatorNote" = 'rewritten note' WHERE "id" = ${maxId}`);
    assert.ok((await issues(tx)).includes('ROW_ALTERED'));
  });
  await rolledBack(owner, async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE public."RoleAdministrationLog" DISABLE TRIGGER "RoleAdministrationLog_no_update"`);
    await tx.$executeRawUnsafe(`UPDATE public."RoleAdministrationLog" SET "occurredAt" = '2000-01-01T00:00:00Z' WHERE "id" = ${maxId}`);
    const found = await issues(tx);
    assert.ok(found.includes('CHAIN_ORDER') && found.includes('ROW_ALTERED'), JSON.stringify(found));
  });
  await rolledBack(owner, async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE public."RoleAdministrationLog" DISABLE TRIGGER "RoleAdministrationLog_no_delete"`);
    await tx.$executeRawUnsafe(`DELETE FROM public."RoleAdministrationLog" WHERE "id" = ${maxId} - 1`);
    assert.ok((await issues(tx)).includes('CHAIN_BROKEN'), 'a removed record breaks the chain at its successor');
  });
  await rolledBack(owner, async (tx) => {
    // A hand-written log row (not through the procedure) followed by a matching assignment passes the guard but is flagged.
    const id = randomUUID();
    await tx.$executeRawUnsafe(`INSERT INTO public."RoleAdministrationLog" ("id", "rowHash", "action", "stateAtLog", "txid", "employeeId", "roleId",
        "roleCode", "assignmentId", "approvalRef", "founderApproverId", "operatorNote", "sessionUser", "backendPid", "viaProcedure", "occurredAt")
      SELECT 0, repeat('0', 64), 'ASSIGN', 'ACTIVE', 0, $1::uuid, r."id", 'MEDIA', $2::uuid, $3, $4::uuid, 'forged entry', '', 0, true, now()
      FROM public."Role" r WHERE r."code" = 'MEDIA'`, E3, id, testApprovalRef(), F);
    await tx.$executeRawUnsafe(`INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
      SELECT $1::uuid, $2::uuid, r."id", $3::uuid, 'forged', now() FROM public."Role" r WHERE r."code" = 'MEDIA'`, id, E3, F);
    assert.ok((await issues(tx)).includes('NOT_VIA_PROCEDURE'), 'viaProcedure is set by the server, never by the caller');
  });
  await rolledBack(owner, async (tx) => {
    await tx.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION public.awfishub_role_admin_log_hash(r public."RoleAdministrationLog") RETURNS text
      LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$ SELECT r."rowHash"::text $$`);
    assert.ok((await issues(tx)).includes('FUNCTION_CHANGED'));
  });
  await rolledBack(owner, async (tx) => {
    await tx.$executeRawUnsafe(`SELECT set_config('awfishub.rbac_catalog_change', 'on', true)`);
    await tx.$executeRawUnsafe(`UPDATE public."Role" SET "systemAssignOnly" = false WHERE "code" = 'MEDIA'`);
    assert.ok((await reconcile(tx)).some((r) => r.issue === 'ROLE_NOT_FLAGGED' && r.detail === 'MEDIA'));
  });
  assert.deepEqual(await reconcile(owner), [], 'every probe rolled back');
});

test('A0 runtime cannot change the systemAssignOnly flag or the catalogue (rolled back)', { skip }, async () => {
  await refused(app, /permission denied for table Role/, `UPDATE public."Role" SET "systemAssignOnly" = false WHERE "code" = 'MEDIA'`);
  await refused(app, /permission denied for table Role/,
    `INSERT INTO public."Role" ("id", "code", "name", "isProtected", "systemAssignOnly", "updatedAt") VALUES (gen_random_uuid(), 'X_WA', 'x', false, false, now())`);
});

// ========================= A2 assets =========================

let ASSET = '', CATEGORY = '';

test('A2 assets: only ORG assets.manage creates; custody ASSIGN, TRANSFER, RETURN recorded as history; holders see only their own', { skip }, async () => {
  const admin = await ctxOf(ADM);
  for (const who of [E1, M, MED, FIN]) {
    assert.equal(await status(createCategory(db(), await ctxOf(who), { name: `WA denied ${randomUUID()}` }, null)), 403);
  }
  CATEGORY = (await createCategory(db(), admin, { name: `WA laptops ${randomUUID().slice(0, 8)}` }, null)).id;
  const tag = ledger.code('WA-ASSET-');
  ASSET = (await createAsset(db(), admin, { assetTag: tag, name: 'Wave A laptop', categoryId: CATEGORY }, null)).id;
  assert.equal(await status(changeCustody(db(), await ctxOf(M), ASSET, { action: 'ASSIGN', employeeId: E1 }, null)), 403, 'a general manager cannot assign assets');
  assert.equal(await status(changeCustody(db(), admin, ASSET, { action: 'ASSIGN', employeeId: GONE }, null)), 422, 'inactive holder');
  await changeCustody(db(), admin, ASSET, { action: 'ASSIGN', employeeId: E1 }, null);
  assert.equal(await status(changeCustody(db(), admin, ASSET, { action: 'ASSIGN', employeeId: E2 }, null)), 409);
  assert.equal(await status(changeStatus(db(), admin, ASSET, 'IN_REPAIR', 'needs repair', null)), 409, 'return before a status change');

  const own = async (id: string) => ((await (await handleListAssets(get('/api/assets'), await deps(id))).json()) as { assets: { id: string }[] }).assets.map((a) => a.id);
  assert.ok((await own(E1)).includes(ASSET));
  assert.ok(!(await own(E2)).includes(ASSET));
  assert.equal((await handleGetAsset(get(`/api/assets/${ASSET}`), ASSET, await deps(E2))).status, 404);
  assert.equal((await handleGetAsset(get(`/api/assets/${ASSET}`), ASSET, await deps(M))).status, 404, 'the holder\'s manager does not see it');

  assert.equal(await status(changeCustody(db(), admin, ASSET, { action: 'TRANSFER', employeeId: E1 }, null)), 409, 'a transfer to the current holder is refused');
  // Regression: employee-to-employee transfer (both departments null) is accepted.
  await changeCustody(db(), admin, ASSET, { action: 'TRANSFER', employeeId: E2 }, null);
  assert.ok(!(await own(E1)).includes(ASSET), 'the previous holder loses sight of it');
  assert.ok((await own(E2)).includes(ASSET));
  await changeCustody(db(), admin, ASSET, { action: 'RETURN' }, null);
  const hist = await q<{ h: string }>(owner,
    `SELECT "action" || ':' || coalesce("fromEmployeeId"::text, '-') || ':' || coalesce("toEmployeeId"::text, '-') || ':' || ("actorId" = $2::uuid)::text AS h
     FROM public."AssetAssignment" WHERE "assetId" = $1::uuid ORDER BY "createdAt", "id"`, ASSET, ADM);
  assert.deepEqual(hist.map((r) => r.h), [`ASSIGN:-:${E1}:true`, `TRANSFER:${E1}:${E2}:true`, `RETURN:${E2}:-:true`]);
});

test('A2 assets: maintenance history and the status graph; RETIRED is final', { skip }, async () => {
  const admin = await ctxOf(ADM);
  const id = (await createAsset(db(), admin, { assetTag: ledger.code('WA-ASSET-'), name: 'Wave A phone', categoryId: CATEGORY }, null)).id;
  await changeStatus(db(), admin, id, 'IN_REPAIR', 'screen broken', null);
  await changeStatus(db(), admin, id, 'AVAILABLE', 'repaired', null);
  await changeStatus(db(), admin, id, 'RETIRED', 'end of life', null);
  assert.equal(await status(changeStatus(db(), admin, id, 'AVAILABLE', 'revive', null)), 409);
  assert.equal(await status(changeCustody(db(), admin, id, { action: 'ASSIGN', employeeId: E1 }, null)), 409);
  const rows = await q<{ s: string }>(owner, `SELECT "fromStatus" || '>' || "toStatus" AS s FROM public."AssetMaintenance" WHERE "assetId" = $1::uuid ORDER BY "createdAt", "id"`, id);
  assert.deepEqual(rows.map((r) => r.s), ['AVAILABLE>IN_REPAIR', 'IN_REPAIR>AVAILABLE', 'AVAILABLE>RETIRED']);
});

test('A2 assets database: history is immutable; the actor must hold assets.manage; holders must be active (rolled back)', { skip }, async () => {
  for (const t of ['AssetAssignment', 'AssetMaintenance']) {
    await refused(app, new RegExp(`permission denied for table ${t}`), `UPDATE public."${t}" SET "note" = 'edited' WHERE "assetId" = $1::uuid`, ASSET);
    await refused(app, new RegExp(`permission denied for table ${t}`), `DELETE FROM public."${t}" WHERE "assetId" = $1::uuid`, ASSET);
    await refused(owner, new RegExp(`${t} rows are append-only`), `UPDATE public."${t}" SET "note" = 'edited owner' WHERE "assetId" IN (SELECT "assetId" FROM public."${t}" LIMIT 1)`);
    await refused(owner, new RegExp(`${t} rows are permanent history`), `DELETE FROM public."${t}" WHERE "assetId" IN (SELECT "assetId" FROM public."${t}" LIMIT 1)`);
  }
  await refused(app, /permission denied for table Asset/, `DELETE FROM public."Asset" WHERE "id" = $1::uuid`, ASSET);
  await refused(app, /asset actor lacks assets.manage/,
    `INSERT INTO public."AssetAssignment" ("id", "assetId", "action", "toEmployeeId", "actorId") VALUES (gen_random_uuid(), $1::uuid, 'ASSIGN', $2::uuid, $3::uuid)`, ASSET, E1, M);
  await refused(app, /assigned only to active, non-demo employees/,
    `INSERT INTO public."AssetAssignment" ("id", "assetId", "action", "toEmployeeId", "actorId") VALUES (gen_random_uuid(), $1::uuid, 'ASSIGN', $2::uuid, $3::uuid)`, ASSET, GONE, ADM);
  await refused(app, /Asset_holder_check/, `UPDATE public."Asset" SET "status" = 'ASSIGNED' WHERE "id" = $1::uuid`, ASSET);
});

// ========================= A3 projects =========================

let PROJECT = '';

test('A3 projects: OWN = owner or current member; a removed member loses access; general managers see nothing extra', { skip }, async () => {
  PROJECT = (await proposeProject(db(), await ctxOf(E1), { title: 'Wave A project', description: 'A project for the pg tests' }, null)).id;
  const listed = async (id: string) => ((await (await handleListProjects(get('/api/projects'), await deps(id))).json()) as { projects: { id: string }[] }).projects.map((p) => p.id);
  const seen = async (id: string) => (await handleGetProject(get(`/api/projects/${PROJECT}`), PROJECT, await deps(id))).status;
  assert.ok((await listed(E1)).includes(PROJECT));
  assert.equal(await seen(E1), 200);
  for (const outsider of [E2, M, MED]) {
    assert.ok(!(await listed(outsider)).includes(PROJECT), `not listed for ${outsider === M ? 'the owner\'s manager' : 'a non-member'}`);
    assert.equal(await seen(outsider), 404);
  }
  assert.equal(await seen(ADM), 200, 'ADMIN holds projects.view at ORG');

  // Membership: ORG projects.manage only. Neither the owner nor the owner's manager may change it.
  assert.equal(await status(addMember(db(), await ctxOf(E1), PROJECT, E2, null)), 403, 'owner');
  assert.equal(await status(addMember(db(), await ctxOf(M), PROJECT, E2, null)), 403, 'general manager');
  await addMember(db(), await ctxOf(ADM), PROJECT, E2, null);
  assert.ok((await listed(E2)).includes(PROJECT));
  assert.equal(await seen(E2), 200);
  assert.equal(await status(removeMember(db(), await ctxOf(M), PROJECT, E2, null)), 403);
  await removeMember(db(), await ctxOf(ADM), PROJECT, E2, null);
  assert.ok(!(await listed(E2)).includes(PROJECT), 'removed member: no longer listed');
  assert.equal(await seen(E2), 404, 'removed member: no longer readable');
  assert.equal(await status(updateProject(db(), await ctxOf(E2), PROJECT, { title: 'Hijacked' }, null)), 404);

  const act = await q<{ a: string }>(owner,
    `SELECT "action" || ':' || coalesce("subjectEmployeeId"::text, '-') AS a FROM public."ProjectActivity" WHERE "projectId" = $1::uuid ORDER BY "createdAt", "id"`, PROJECT);
  assert.deepEqual(act.map((r) => r.a), ['CREATE:-', `MEMBER_ADD:${E2}`, `MEMBER_REMOVE:${E2}`], 'membership history is kept after removal');
});

test('A3 projects: review only UNDER_REVIEW, by an ORG projects.manage holder who is not the owner; transition graph', { skip }, async () => {
  const owner1 = await ctxOf(E1);
  const admin = await ctxOf(ADM);
  assert.equal(await status(recordReview(db(), admin, PROJECT, 'APPROVED', null, null)), 409, 'not yet under review');
  assert.equal(await status(transitionProject(db(), admin, PROJECT, 'UNDER_REVIEW', null, null)), 403, 'only the owner submits');
  await transitionProject(db(), owner1, PROJECT, 'UNDER_REVIEW', null, null);
  assert.equal(await status(recordReview(db(), owner1, PROJECT, 'APPROVED', null, null)), 403, 'the owner lacks projects.manage');
  assert.equal(await status(recordReview(db(), await ctxOf(M), PROJECT, 'APPROVED', null, null)), 403, 'a general manager does not review');
  assert.equal(await status(transitionProject(db(), owner1, PROJECT, 'APPROVED', null, null)), 409, 'approval only through a review');
  assert.equal(await status(recordReview(db(), admin, PROJECT, 'REJECTED', null, null)), 400, 'comment required');

  // A manager's own project cannot be reviewed by that manager.
  const own = (await proposeProject(db(), admin, { title: 'Admin own project', description: 'Self review probe' }, null)).id;
  await transitionProject(db(), admin, own, 'UNDER_REVIEW', null, null);
  assert.equal(await status(recordReview(db(), admin, own, 'APPROVED', null, null)), 403);

  await recordReview(db(), admin, PROJECT, 'APPROVED', null, null);
  assert.equal(await status(transitionProject(db(), owner1, PROJECT, 'COMPLETED', null, null)), 409);
  await transitionProject(db(), owner1, PROJECT, 'IN_PROGRESS', null, null);
  assert.equal(await status(transitionProject(db(), await ctxOf(E2), PROJECT, 'ON_HOLD', null, null)), 404, 'a non-member cannot even see it');
  await transitionProject(db(), admin, PROJECT, 'ON_HOLD', 'paused by manager', null);
  await transitionProject(db(), owner1, PROJECT, 'IN_PROGRESS', null, null);
  const [p] = await q<{ status: string; reviews: number }>(owner,
    `SELECT p."status", (SELECT count(*)::int FROM public."ProjectReview" r WHERE r."projectId" = p."id") AS reviews FROM public."Project" p WHERE p."id" = $1::uuid`, PROJECT);
  assert.deepEqual(p, { status: 'IN_PROGRESS', reviews: 1 });
});

test('A3 projects database: guards on status, owner, reviews, deletion and activity history (rolled back)', { skip }, async () => {
  await refused(app, /project status cannot change from IN_PROGRESS to PROPOSED/, `UPDATE public."Project" SET "status" = 'PROPOSED' WHERE "id" = $1::uuid`, PROJECT);
  await refused(app, /owner, id and creation time are immutable/, `UPDATE public."Project" SET "ownerId" = $2::uuid WHERE "id" = $1::uuid`, PROJECT, E2);
  await refused(app, /a project is created PROPOSED/,
    `INSERT INTO public."Project" ("id", "title", "description", "ownerId", "status", "updatedAt") VALUES (gen_random_uuid(), 'Direct', 'x', $1::uuid, 'APPROVED', now())`, E1);
  await refused(app, /permission denied for table Project/, `DELETE FROM public."Project" WHERE "id" = $1::uuid`, PROJECT);
  await refused(owner, /Project rows are permanent history/, `DELETE FROM public."Project" WHERE "id" = $1::uuid`, PROJECT);
  await refused(app, /reviewed only while UNDER_REVIEW/,
    `INSERT INTO public."ProjectReview" ("id", "projectId", "reviewerId", "decision") VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'APPROVED')`, PROJECT, ADM);
  await rolledBack(app, async (tx) => {
    const id = randomUUID();
    await tx.$executeRawUnsafe(`INSERT INTO public."Project" ("id", "title", "description", "ownerId", "updatedAt") VALUES ($1::uuid, 'Probe', 'x', $2::uuid, now())`, id, ADM);
    await tx.$executeRawUnsafe(`UPDATE public."Project" SET "status" = 'UNDER_REVIEW' WHERE "id" = $1::uuid`, id);
    await assert.rejects(tx.$executeRawUnsafe(`INSERT INTO public."ProjectReview" ("id", "projectId", "reviewerId", "decision") VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'APPROVED')`, id, ADM),
      /cannot review their own project/);
  });
  await rolledBack(app, async (tx) => {
    const id = randomUUID();
    await tx.$executeRawUnsafe(`INSERT INTO public."Project" ("id", "title", "description", "ownerId", "updatedAt") VALUES ($1::uuid, 'Probe', 'x', $2::uuid, now())`, id, E3);
    await tx.$executeRawUnsafe(`UPDATE public."Project" SET "status" = 'UNDER_REVIEW' WHERE "id" = $1::uuid`, id);
    await assert.rejects(tx.$executeRawUnsafe(`INSERT INTO public."ProjectReview" ("id", "projectId", "reviewerId", "decision") VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'APPROVED')`, id, M),
      /reviewer lacks projects.manage/);
  });
  for (const t of ['ProjectActivity', 'ProjectReview']) {
    await refused(app, new RegExp(`permission denied for table ${t}`), `UPDATE public."${t}" SET "createdAt" = now() WHERE "projectId" = $1::uuid`, PROJECT);
    await refused(app, new RegExp(`permission denied for table ${t}`), `DELETE FROM public."${t}" WHERE "projectId" = $1::uuid`, PROJECT);
    await refused(owner, new RegExp(`${t} rows are append-only`), `UPDATE public."${t}" SET "createdAt" = now() WHERE "projectId" = $1::uuid`, PROJECT);
    await refused(owner, new RegExp(`${t} rows are permanent history`), `DELETE FROM public."${t}" WHERE "projectId" = $1::uuid`, PROJECT);
  }
});

// ========================= A4 media and podcasts =========================

let ITEM = '';

test('A4 media: DRAFT, SUBMITTED, PUBLISHED by a separate publisher; drafts private; published content frozen', { skip }, async () => {
  const media = await ctxOf(MED);
  const admin = await ctxOf(ADM);
  assert.equal(await status(createItem(db(), await ctxOf(E1), { title: 'Not mine to make', type: 'ARTICLE', body: 'x' }, null)), 403, 'EMPLOYEE only views');
  ITEM = (await createItem(db(), media, { title: 'Wave A article', type: 'ARTICLE', body: 'Original body' }, null)).id;
  const read = async (id: string) => (await handleGetMedia(get(`/api/media/${ITEM}`), ITEM, await deps(id))).status;
  assert.equal(await read(E1), 404, 'a draft is private to its author');
  assert.equal(await read(ADM), 404, 'publishers do not see drafts');
  assert.equal(await status(transitionItem(db(), admin, ITEM, 'PUBLISHED', null)), 404);
  await transitionItem(db(), media, ITEM, 'SUBMITTED', null);
  assert.equal(await read(E1), 404, 'a submission is not yet public');
  assert.equal(await status(transitionItem(db(), media, ITEM, 'PUBLISHED', null)), 403, 'the author is not a publisher');
  await transitionItem(db(), admin, ITEM, 'PUBLISHED', null);
  assert.equal(await read(E1), 200, 'published content is visible to media.view holders');
  assert.equal(await read(FIN), 403, 'FINANCE holds nothing');
  const [row] = await q<{ by: string; at: boolean }>(owner, `SELECT "publishedById"::text AS by, "publishedAt" IS NOT NULL AS at FROM public."MediaItem" WHERE "id" = $1::uuid`, ITEM);
  assert.deepEqual(row, { by: ADM, at: true }, 'the publisher is the verified caller');
  assert.equal(await status(updateItem(db(), media, ITEM, { body: 'Changed' }, null)), 409);
  assert.equal(await status(transitionItem(db(), media, ITEM, 'DRAFT', null)), 409);
  await transitionItem(db(), admin, ITEM, 'ARCHIVED', null);
});

test('A4 podcasts: SCHEDULED, RECORDED, SUBMITTED, PUBLISHED; the host never publishes their own', { skip }, async () => {
  const founder = await ctxOf(F);
  const admin = await ctxOf(ADM);
  const id = (await createPodcast(db(), founder, { title: 'Wave A podcast' }, null)).id;
  assert.equal(await status(transitionPodcast(db(), founder, id, 'SUBMITTED', null)), 409, 'record first');
  await transitionPodcast(db(), founder, id, 'RECORDED', null);
  await transitionPodcast(db(), founder, id, 'SUBMITTED', null);
  assert.equal(await status(transitionPodcast(db(), founder, id, 'PUBLISHED', null)), 403, 'the host cannot publish their own podcast');
  assert.equal(await status(transitionPodcast(db(), await ctxOf(MED), id, 'PUBLISHED', null)), 404, 'MEDIA (no publish) does not see others\' submissions');
  await transitionPodcast(db(), admin, id, 'PUBLISHED', null);
  assert.equal(await status(updatePodcast(db(), founder, id, { title: 'Renamed' }, null)), 409);
  assert.equal(await status(transitionPodcast(db(), founder, id, 'CANCELLED', null)), 409);
  await refused(app, /published content is immutable/, `UPDATE public."Podcast" SET "title" = 'Renamed directly' WHERE "id" = $1::uuid`, id);
  await refused(app, /Podcast status cannot change from PUBLISHED to CANCELLED/, `UPDATE public."Podcast" SET "status" = 'CANCELLED' WHERE "id" = $1::uuid`, id);
});

test('A4 media database: creation state, publication step, separation, one-way fields, frozen content, no deletion (rolled back)', { skip }, async () => {
  await refused(app, /published content is immutable/, `UPDATE public."MediaItem" SET "body" = 'rewritten' WHERE "id" = $1::uuid`, ITEM);
  await refused(app, /publication fields are immutable once set/, `UPDATE public."MediaItem" SET "publishedById" = $2::uuid WHERE "id" = $1::uuid`, ITEM, F);
  await refused(app, /publication fields are immutable once set/, `UPDATE public."MediaItem" SET "publishedAt" = now() WHERE "id" = $1::uuid`, ITEM);
  await refused(app, /author, id and creation time are immutable/, `UPDATE public."MediaItem" SET "authorId" = $2::uuid WHERE "id" = $1::uuid`, ITEM, E1);
  await refused(app, /MediaItem status cannot change from ARCHIVED to PUBLISHED/, `UPDATE public."MediaItem" SET "status" = 'PUBLISHED' WHERE "id" = $1::uuid`, ITEM);
  await refused(app, /permission denied for table MediaItem/, `DELETE FROM public."MediaItem" WHERE "id" = $1::uuid`, ITEM);
  await refused(owner, /MediaItem rows are permanent history/, `DELETE FROM public."MediaItem" WHERE "id" = $1::uuid`, ITEM);
  await refused(owner, /Podcast rows are permanent history/, `TRUNCATE public."Podcast"`);
  await refused(app, /a MediaItem is created as DRAFT/,
    `INSERT INTO public."MediaItem" ("id", "title", "type", "body", "authorId", "status", "updatedAt") VALUES (gen_random_uuid(), 'Direct', 'ARTICLE', 'b', $1::uuid, 'SUBMITTED', now())`, MED);
  await refused(app, /publication fields are set only by the publication step/,
    `INSERT INTO public."MediaItem" ("id", "title", "type", "body", "authorId", "publishedById", "publishedAt", "updatedAt") VALUES (gen_random_uuid(), 'Direct', 'ARTICLE', 'b', $1::uuid, $2::uuid, now(), now())`, MED, ADM);

  const probe = async (fn: (tx: Sql, id: string) => Promise<void>) => rolledBack(app, async (tx) => {
    const id = randomUUID();
    await tx.$executeRawUnsafe(`INSERT INTO public."MediaItem" ("id", "title", "type", "body", "authorId", "updatedAt") VALUES ($1::uuid, 'Probe item', 'ARTICLE', 'b', $2::uuid, now())`, id, MED);
    await fn(tx, id);
  });
  await probe(async (tx, id) => {
    await assert.rejects(tx.$executeRawUnsafe(`UPDATE public."MediaItem" SET "status" = 'PUBLISHED', "publishedAt" = now(), "publishedById" = $2::uuid WHERE "id" = $1::uuid`, id, ADM),
      /MediaItem status cannot change from DRAFT to PUBLISHED/);
  });
  await probe(async (tx, id) => {
    await tx.$executeRawUnsafe(`UPDATE public."MediaItem" SET "status" = 'SUBMITTED', "submittedAt" = now() WHERE "id" = $1::uuid`, id);
    await assert.rejects(tx.$executeRawUnsafe(`UPDATE public."MediaItem" SET "status" = 'PUBLISHED', "publishedAt" = now(), "publishedById" = $2::uuid WHERE "id" = $1::uuid`, id, E1),
      /publisher lacks media.publish/);
  });
  await probe(async (tx, id) => {
    await tx.$executeRawUnsafe(`UPDATE public."MediaItem" SET "status" = 'SUBMITTED', "submittedAt" = now() WHERE "id" = $1::uuid`, id);
    await assert.rejects(tx.$executeRawUnsafe(`UPDATE public."MediaItem" SET "status" = 'PUBLISHED', "publishedAt" = now(), "publishedById" = $2::uuid WHERE "id" = $1::uuid`, id, MED),
      /cannot publish their own work|MediaItem_publication_check/);
  });
  await probe(async (tx, id) => {
    await tx.$executeRawUnsafe(`UPDATE public."MediaItem" SET "status" = 'SUBMITTED', "submittedAt" = now() WHERE "id" = $1::uuid`, id);
    await assert.rejects(tx.$executeRawUnsafe(`UPDATE public."MediaItem" SET "status" = 'PUBLISHED' WHERE "id" = $1::uuid`, id),
      /publishing sets publishedAt and publishedById together/);
  });
});
