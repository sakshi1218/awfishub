// Milestone 7C: real-PostgreSQL test of the RBAC loader (authz-data.ts) against the database functions.
// Uses the existing harness unchanged (localhost:5432/awfishub_migration_check only; opt-in):
//   node --import tsx --test src/lib/authz-data.pg.test.ts      (needs AWFISHUB_PG_TEST_URL)
// Everything runs inside one transaction that is always rolled back: nothing is committed.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { connectPgTest, pgTestSkip, pgTestTargets } from './pg-test-harness';
import { loadActorData, loadEmployeeTarget } from './authz-data';
import { accessScope, loadActorContext } from './authz-core';

const targets = pgTestTargets();
let owner: PrismaClient | undefined;
after(async () => {
  await owner?.$disconnect();
});
const SKIP_OWNER = pgTestSkip(process.env, ['owner']);

class RolledBack extends Error {}
type Tx = Prisma.TransactionClient;

async function inRolledBackTx(fn: (tx: Tx) => Promise<void>) {
  owner ??= await connectPgTest('owner', targets.owner!);
  try {
    await owner.$transaction(async (tx) => {
      await fn(tx);
      throw new RolledBack();
    }, { timeout: 60_000 });
  } catch (err) {
    if (!(err instanceof RolledBack)) throw err;
  }
}

async function employee(tx: Tx, opts: { manager?: string; director?: string; department?: string } = {}) {
  const id = randomUUID();
  const t = id.slice(0, 8);
  await tx.$executeRawUnsafe(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "status", "isDemo", "identityVerifiedAt",
                                   "reportingManagerId", "reportingDirectorId", "departmentId", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', 'ACTIVE', false, now(), $5::uuid, $6::uuid, $7::uuid, now())`,
    id, `AZT-${t}`, `Authz Test ${t}`, `azt-${t}@example.test`, opts.manager ?? null, opts.director ?? null, opts.department ?? null,
  );
  return id;
}

const roleId = async (tx: Tx, code: string) =>
  (await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT "id"::text AS id FROM public."Role" WHERE "code" = $1`, code))[0].id;
const permId = async (tx: Tx, code: string) =>
  (await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT "id"::text AS id FROM public."Permission" WHERE "code" = $1`, code))[0].id;

test('loader: active roles, grants and department grants only; reporting tree is recursive, loop-safe and includes director assignees', { skip: SKIP_OWNER }, async () => {
  await inRolledBackTx(async (tx) => {
    const dept = randomUUID();
    await tx.$executeRawUnsafe(`INSERT INTO public."Department" ("id", "name", "code", "updatedAt") VALUES ($1::uuid, $2, $3, now())`,
      dept, `AZT Dept ${dept.slice(0, 8)}`, `AZT_${dept.slice(0, 8).toUpperCase()}`);
    const founder = await employee(tx);
    const actor = await employee(tx);
    const direct = await employee(tx, { manager: actor });
    const indirect = await employee(tx, { manager: direct });
    const assignee = await employee(tx, { director: actor });
    const assigneeReport = await employee(tx, { manager: assignee });
    const stranger = await employee(tx);
    // A cycle elsewhere must not hang or leak into the result.
    const c1 = await employee(tx);
    const c2 = await employee(tx, { manager: c1 });
    await tx.$executeRawUnsafe(`UPDATE public."Employee" SET "reportingManagerId" = $2::uuid WHERE "id" = $1::uuid`, c1, c2);

    await tx.$executeRawUnsafe(
      `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
       VALUES ($1::uuid, $2::uuid, $3::uuid, NULL, 'authz test', now() - interval '1 second')`,
      randomUUID(), founder, await roleId(tx, 'FOUNDER'));
    await tx.$executeRawUnsafe(
      `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'authz test', now() - interval '1 second')`,
      randomUUID(), actor, await roleId(tx, 'MANAGER'), founder);
    // Active individual grant, an expired one, and a department grant.
    await tx.$executeRawUnsafe(
      `INSERT INTO public."EmployeePermissionGrant" ("id", "employeeId", "permissionId", "scope", "grantedById", "reason", "validFrom")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'REPORTING_TREE', $4::uuid, 'authz test', now() - interval '1 second')`,
      randomUUID(), actor, await permId(tx, 'meetings.manage'), founder);
    await tx.$executeRawUnsafe(
      `INSERT INTO public."EmployeePermissionGrant" ("id", "employeeId", "permissionId", "scope", "grantedById", "reason", "validFrom", "validTo")
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'ORG', $4::uuid, 'authz test', now() - interval '2 days', now() - interval '1 day')`,
      randomUUID(), actor, await permId(tx, 'reports.operational.view'), founder);
    await tx.$executeRawUnsafe(
      `INSERT INTO public."DepartmentAccessGrant" ("id", "employeeId", "departmentId", "permissionId", "grantedById", "reason", "validFrom")
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'authz test', now() - interval '1 second')`,
      randomUUID(), actor, dept, await permId(tx, 'leave.view'), founder);

    const data = await loadActorData(tx, actor);
    assert.deepEqual(data.actor, { id: actor, status: 'ACTIVE', isDemo: false, identityVerified: true, demoIdentity: false, developmentEnvironment: false });
    assert.deepEqual(data.roles, [{ code: 'MANAGER', isProtected: false }]);
    assert.ok(data.holdings.some((h) => h.source === 'role' && h.sourceCode === 'MANAGER' && h.permission === 'leave.approve.manager' && h.scope === 'DIRECT_REPORTS'));
    assert.ok(data.holdings.some((h) => h.source === 'grant' && h.permission === 'meetings.manage' && h.scope === 'REPORTING_TREE'));
    assert.ok(!data.holdings.some((h) => h.permission === 'reports.operational.view'), 'expired grant ignored');
    assert.deepEqual(data.departmentGrants, [{ permission: 'leave.view', departmentId: dept }]);
    assert.deepEqual(data.relations.directReportIds, [direct]);
    assert.deepEqual([...data.relations.reportingTreeIds].sort(), [direct, indirect, assignee].sort());
    assert.ok(!data.relations.reportingTreeIds.includes(assigneeReport), 'subordinates of a director assignee are not added');
    assert.ok(!data.relations.reportingTreeIds.includes(stranger) && !data.relations.reportingTreeIds.includes(c1));

    const ctx = loadActorContext(actor, data);
    assert.ok(ctx.ok);
    assert.equal(ctx.ctx.isFounder, false);
    const scope = accessScope(ctx.ctx, 'leave.view');
    assert.equal(scope.kind, 'limited');
    assert.ok(scope.kind === 'limited' && scope.employeeIds.has(direct) && !scope.employeeIds.has(indirect) && scope.departmentIds.has(dept));

    // The Founder (RBAC role, not the legacy field) is recognised.
    const f = loadActorContext(founder, await loadActorData(tx, founder));
    assert.ok(f.ok && f.ctx.isFounder);
    // Targets for grants and protected mutations: the Founder flag comes from rbac_is_founder (the RBAC role).
    assert.deepEqual(await loadEmployeeTarget(tx, founder), { id: founder, isDemo: false, identityVerified: true, status: 'ACTIVE', isFounder: true });
    assert.deepEqual(await loadEmployeeTarget(tx, actor), { id: actor, isDemo: false, identityVerified: true, status: 'ACTIVE', isFounder: false });
    assert.equal(await loadEmployeeTarget(tx, randomUUID()), null);
    // Unknown employee: the loader throws (authorizeActor turns that into 503).
    await assert.rejects(loadActorData(tx, randomUUID()));
  });
});
