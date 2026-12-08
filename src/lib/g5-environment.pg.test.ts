// Real-PostgreSQL tests for the Phase 8.3 G5 migration 20261210100000_development_environment_guard.
// Opt-in: skipped unless AWFISHUB_PG_TEST_URL is set; the harness refuses any target other than the disposable
// localhost:5432/awfishub_migration_check and verifies each session.
//
// NOTHING IS COMMITTED. Each test applies the migration inside an owner transaction that is ALWAYS rolled back,
// so awfishub_migration_check keeps its applied migrations unchanged. Run this file on its own (not in parallel).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { assertFixturesClean, connectPgTest, PgFixtureLedger, pgTestSkip, pgTestTargets } from './pg-test-harness';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { loadIsDevelopment } from './demo-identity';
import { loadActorData } from './authz-data';
import { loadActorContext } from './authz-core';

const skip = pgTestSkip(process.env, ['owner']);
const targets = skip ? {} : pgTestTargets();
let owner: PrismaClient;
const ledger = new PgFixtureLedger('g5-environment');
const PREFIX = 'RBT-G5-';

/** Same splitter as g3-migrations.pg.test.ts (not imported: importing a test file would run its tests). */
function statementsOf(sql: string): string[] {
  const text = sql.replace(/\r\n/g, '\n').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');
  const out: string[] = [];
  let current = '';
  let inBody = false;
  for (let i = 0; i < text.length; i++) {
    if (text.startsWith('$$', i)) { inBody = !inBody; current += '$$'; i++; continue; }
    if (text[i] === ';' && !inBody) { if (current.trim()) out.push(current.trim()); current = ''; continue; }
    current += text[i];
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

type Tx = Pick<PrismaClient, '$executeRawUnsafe' | '$queryRawUnsafe' | '$queryRaw'>;
const G5 = statementsOf(readFileSync(path.resolve(__dirname, '..', '..', 'prisma', 'migrations',
  '20261210100000_development_environment_guard', 'migration.sql'), 'utf8'));
const applyG5 = async (tx: Tx) => { for (const s of G5) await tx.$executeRawUnsafe(s); };
const LOCAL_REF = 'local-awfishub-migration-check';
const setMarker = (tx: Tx, env: string, ref = LOCAL_REF) =>
  tx.$executeRawUnsafe(`INSERT INTO public."DeploymentEnvironment" ("id", "environment", "projectRef") VALUES (1, $1, $2)`, env, ref);

class Rollback extends Error {}
async function rolledBack(fn: (tx: Tx) => Promise<void>) {
  await owner.$transaction(async (tx) => {
    await fn(tx as unknown as Tx);
    throw new Rollback();
  }, { timeout: 60_000, maxWait: 10_000 }).catch((e: unknown) => { if (!(e instanceof Rollback)) throw e; });
}
/** Expects a refusal; the transaction is unusable afterwards, so call it last. */
const refusedLast = (p: Promise<unknown>, pattern: RegExp) =>
  assert.rejects(p, (e: unknown) => pattern.test(String((e as Error)?.message ?? e)));

async function mkEmployee(tx: Tx, opts: { demo?: 'both' | 'code' | 'email'; verified?: boolean } = {}) {
  const id = randomUUID();
  const base = ledger.code(PREFIX);
  ledger.trackEmployee(id);
  const code = opts.demo === 'both' || opts.demo === 'code' ? `DEMO-${base}` : base;
  const email = opts.demo === 'both' || opts.demo === 'email' ? `${base.toLowerCase()}@awfishub.test` : `${base.toLowerCase()}@example.test`;
  await tx.$executeRawUnsafe(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "role", "status", "isDemo", "identityVerifiedAt", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', 'EMPLOYEE', 'ACTIVE', false, ${opts.verified === false ? 'NULL' : 'now()'}, now())`,
    id, code, `G5 Test ${base}`, email);
  return id;
}
/** Protected roles (FOUNDER) by the system procedure (assignedById NULL); other roles need an assigning Founder. */
const assignRole = (tx: Tx, employeeId: string, role: string, by: string | null = null) => tx.$executeRawUnsafe(
  `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
   SELECT $1::uuid, $2::uuid, r."id", $4::uuid, 'g5 pg test', now() - interval '1 second'
   FROM public."Role" r WHERE r."code" = $3`, randomUUID(), employeeId, role, by);
async function mkFounder(tx: Tx) {
  const id = await mkEmployee(tx);
  assert.equal(await assignRole(tx, id, 'FOUNDER'), 1);
  return id;
}
const tdsAccess = (tx: Tx, employeeId: string, grantor: string) => tx.$executeRawUnsafe(
  `INSERT INTO public."TdsAccess" ("id", "employeeId", "permission", "grantedById", "updatedAt") VALUES ($1::uuid, $2::uuid, 'VIEW', $3::uuid, now())`,
  randomUUID(), employeeId, grantor);
const tdsCredential = (tx: Tx, employeeId: string) => tx.$executeRawUnsafe(
  `INSERT INTO public."TdsCredential" ("id", "employeeId", "updatedAt") VALUES ($1::uuid, $2::uuid, now())`, randomUUID(), employeeId);

before(async () => {
  if (skip) return;
  owner = await connectPgTest('owner', targets.owner!);
});
after(async () => {
  if (skip || !owner) return;
  try {
    const report = await ledger.cleanup(owner);
    console.log(`# cleanup ${JSON.stringify(report)}`);
    assertFixturesClean(report);
  } finally {
    await owner.$disconnect();
  }
});

test('G5 pg: the test database does not have the G5 migration (nothing persisted); the app check fails closed there', { skip }, async () => {
  const [r] = await owner.$queryRawUnsafe<{ t: boolean; f: boolean }[]>(
    `SELECT pg_catalog.to_regclass('public."DeploymentEnvironment"') IS NOT NULL AS t,
            pg_catalog.to_regprocedure('public.awfishub_is_development()') IS NOT NULL AS f`);
  assert.deepEqual(r, { t: false, f: false });
  assert.equal(await loadIsDevelopment(owner), false, 'missing function => not development');
});

test('G5 pg: migration applies with its self-check; marker starts absent; runtime holds SELECT only (rolled back)', { skip }, async () => {
  await rolledBack(async (tx) => {
    await applyG5(tx);
    const [p] = await tx.$queryRawUnsafe<Record<string, boolean>[]>(
      `SELECT ${['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'].map((x) =>
        `pg_catalog.has_table_privilege('awfishub_app', 'public."DeploymentEnvironment"', '${x}') AS "${x}"`).join(', ')},
              public.awfishub_is_development() AS dev`);
    assert.deepEqual(p, { SELECT: true, INSERT: false, UPDATE: false, DELETE: false, TRUNCATE: false, dev: false });
    assert.equal(await loadIsDevelopment(tx), false, 'missing marker => not development');
  });
});

test('G5 pg: the actual runtime test login (awfishub_t_app, member of awfishub_app) can only SELECT the marker (rolled back)', { skip }, async () => {
  await rolledBack(async (tx) => {
    await applyG5(tx);
    const [m] = await tx.$queryRawUnsafe<{ login: boolean; member: boolean }[]>(
      `SELECT r.rolcanlogin AS login, pg_catalog.pg_has_role(r.oid, 'awfishub_app', 'USAGE') AS member FROM pg_catalog.pg_roles r WHERE r.rolname = 'awfishub_t_app'`);
    assert.deepEqual(m, { login: true, member: true });
    const [p] = await tx.$queryRawUnsafe<Record<string, boolean>[]>(
      `SELECT ${['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'].map((x) =>
        `pg_catalog.has_table_privilege('awfishub_t_app', 'public."DeploymentEnvironment"', '${x}') AS "${x}"`).join(', ')},
              pg_catalog.has_any_column_privilege('awfishub_t_app', 'public."DeploymentEnvironment"', 'INSERT') AS "colInsert",
              pg_catalog.has_any_column_privilege('awfishub_t_app', 'public."DeploymentEnvironment"', 'UPDATE') AS "colUpdate",
              EXISTS (SELECT 1 FROM pg_catalog.pg_policy pol WHERE pol.polrelid = 'public."DeploymentEnvironment"'::regclass AND pol.polcmd <> 'r') AS "writePolicy"`);
    assert.deepEqual(p, { SELECT: true, INSERT: false, UPDATE: false, DELETE: false, TRUNCATE: false, REFERENCES: false, TRIGGER: false,
      colInsert: false, colUpdate: false, writePolicy: false });
  });
});

test('G5 pg: the marker accepts one well-formed row only', { skip }, async () => {
  await rolledBack(async (tx) => {
    await applyG5(tx);
    await setMarker(tx, 'development');
    await refusedLast(setMarker(tx, 'development'), /Key \(id\)=\(1\) already exists/);
  });
  await rolledBack(async (tx) => { await applyG5(tx); await refusedLast(setMarker(tx, 'staging'), /environment_check/); });
  await rolledBack(async (tx) => { await applyG5(tx); await refusedLast(setMarker(tx, 'development', 'Not A Ref'), /project_ref_check/); });
  await rolledBack(async (tx) => {
    await applyG5(tx);
    await refusedLast(tx.$executeRawUnsafe(`INSERT INTO public."DeploymentEnvironment" ("id", "environment", "projectRef") VALUES (2, 'development', $1)`, LOCAL_REF), /single_row_check/);
  });
});

test('G5 pg: the runtime cannot write the marker (probe as awfishub_rbac_system with the app grants; rolled back)', { skip }, async () => {
  await rolledBack(async (tx) => {
    await applyG5(tx);
    // The owner cannot grant membership in awfishub_app here, so the probe gets exactly what the migration gives the app.
    await tx.$executeRawUnsafe(`GRANT SELECT ON public."DeploymentEnvironment" TO awfishub_rbac_system`);
    await tx.$executeRawUnsafe(`CREATE POLICY g5_probe ON public."DeploymentEnvironment" FOR SELECT TO awfishub_rbac_system USING (true)`);
    await tx.$executeRawUnsafe(`GRANT EXECUTE ON FUNCTION public.awfishub_is_development() TO awfishub_rbac_system`);
    await tx.$executeRawUnsafe(`SET LOCAL ROLE awfishub_rbac_system`);
    const [r] = await tx.$queryRawUnsafe<{ dev: boolean }[]>(`SELECT public.awfishub_is_development() AS dev`);
    assert.equal(r.dev, false, 'the runtime may read');
    await refusedLast(setMarker(tx, 'development'), /permission denied for table DeploymentEnvironment/);
  });
});

test('G5 pg: missing marker => a demo employee cannot be created', { skip }, async () => {
  await rolledBack(async (tx) => {
    await applyG5(tx);
    await refusedLast(mkEmployee(tx, { demo: 'both' }), /demo identities exist only in the marked development environment/);
  });
});

test('G5 pg: production marker => a demo employee cannot be created', { skip }, async () => {
  await rolledBack(async (tx) => {
    await applyG5(tx);
    await setMarker(tx, 'production', 'dvhunjdjfvowkbtmmvsf');
    await refusedLast(mkEmployee(tx, { demo: 'both' }), /demo identities exist only in the marked development environment/);
  });
});

test('G5 pg: development marker => a demo employee may be created, get a role, a link token, and act through RBAC', { skip }, async () => {
  await rolledBack(async (tx) => {
    await applyG5(tx);
    await setMarker(tx, 'development');
    const founder = await mkFounder(tx);
    const demo = await mkEmployee(tx, { demo: 'both' });
    assert.equal(await assignRole(tx, demo, 'EMPLOYEE', founder), 1);
    assert.equal(await tx.$executeRawUnsafe(
      `INSERT INTO public."AccountLinkToken" ("id", "employeeId", "tokenHash", "purpose", "issuedById", "expiresAt") VALUES ($1::uuid, $2::uuid, $3, 'INVITE', $4::uuid, now() + interval '1 hour')`,
      randomUUID(), demo, 'a'.repeat(64), founder), 1);
    const raw = await loadActorData(tx as never, demo);
    assert.equal(raw.actor.demoIdentity, true);
    assert.equal(raw.actor.developmentEnvironment, true);
    const ctx = loadActorContext(demo, raw);
    assert.ok(ctx.ok && ctx.ctx.eligible);
  });
});

test('G5 pg: mixed markers are refused in both directions, even in development', { skip }, async () => {
  for (const demo of ['code', 'email'] as const) {
    await rolledBack(async (tx) => {
      await applyG5(tx);
      await setMarker(tx, 'development');
      await refusedLast(mkEmployee(tx, { demo }), /needs both a DEMO- employee code and an @awfishub.test email/);
    });
  }
  await rolledBack(async (tx) => {
    await applyG5(tx);
    await setMarker(tx, 'development');
    const id = await mkEmployee(tx, { demo: 'both' });
    await refusedLast(tx.$executeRawUnsafe(`UPDATE public."Employee" SET "email" = 'x@example.test' WHERE "id" = $1::uuid`, id), /needs both/);
  });
});

test('G5 pg: TDS access and TDS credentials are refused for a demo identity even in development', { skip }, async () => {
  for (const kind of ['access', 'credential'] as const) {
    await rolledBack(async (tx) => {
      await applyG5(tx);
      await setMarker(tx, 'development');
      const grantor = await mkEmployee(tx);
      const demo = await mkEmployee(tx, { demo: 'both' });
      await refusedLast(kind === 'access' ? tdsAccess(tx, demo, grantor) : tdsCredential(tx, demo),
        /demo identities never receive TDS access or credentials/);
    });
  }
});

test('G5 pg: once the marker is removed, a demo identity gets no role, no link token, and RBAC refuses it (403)', { skip }, async () => {
  const setup = async (tx: Tx) => {
    await applyG5(tx);
    await setMarker(tx, 'development');
    const founder = await mkFounder(tx);
    const demo = await mkEmployee(tx, { demo: 'both' });
    const roleId = randomUUID();
    assert.equal(await tx.$executeRawUnsafe(
      `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
       SELECT $1::uuid, $2::uuid, r."id", NULL, 'g5 demo founder', now() - interval '1 second' FROM public."Role" r WHERE r."code" = 'FOUNDER'`,
      roleId, demo), 1, 'a demo Founder, created in development');
    await tx.$executeRawUnsafe(`DELETE FROM public."DeploymentEnvironment"`);
    return { demo, founder, roleId };
  };
  await rolledBack(async (tx) => {
    const { demo, founder } = await setup(tx);
    const raw = await loadActorData(tx as never, demo);
    assert.equal(raw.actor.developmentEnvironment, false);
    assert.deepEqual(loadActorContext(demo, raw), { ok: false, status: 403, error: 'Your employee record is not verified for access.' });
    await refusedLast(assignRole(tx, demo, 'EMPLOYEE', founder), /EmployeeRole: demo identities receive roles, grants and links only/);
  });
  await rolledBack(async (tx) => {
    const { demo } = await setup(tx);
    // A demo Founder cannot act as the assigner either.
    const target = await mkEmployee(tx);
    await refusedLast(assignRole(tx, target, 'EMPLOYEE', demo), /EmployeeRole: demo identities receive/);
  });
  await rolledBack(async (tx) => {
    const { demo } = await setup(tx);
    await refusedLast(tx.$executeRawUnsafe(
      `INSERT INTO public."AccountLinkToken" ("id", "employeeId", "tokenHash", "purpose", "expiresAt") VALUES ($1::uuid, $2::uuid, $3, 'BOOTSTRAP', now() + interval '1 hour')`,
      randomUUID(), demo, 'b'.repeat(64)), /AccountLinkToken: demo identities/);
  });
  await rolledBack(async (tx) => {
    const { demo, roleId } = await setup(tx);
    // Retiring it is always allowed (roles revoked first, as the existing RBAC rules require); re-activating is not.
    assert.equal(await tx.$executeRawUnsafe(
      `UPDATE public."EmployeeRole" SET "revokedAt" = now(), "revokedById" = NULL, "revokeReason" = 'g5 retire demo' WHERE "id" = $1::uuid`, roleId), 1);
    assert.equal(await tx.$executeRawUnsafe(`UPDATE public."Employee" SET "status" = 'INACTIVE', "updatedAt" = now() WHERE "id" = $1::uuid`, demo), 1);
    await refusedLast(tx.$executeRawUnsafe(`UPDATE public."Employee" SET "status" = 'ACTIVE', "updatedAt" = now() WHERE "id" = $1::uuid`, demo), /demo identities exist only/);
  });
});

type GrantKind = 'EmployeePermissionGrant' | 'EmployeeBundleGrant' | 'DepartmentAccessGrant';
const GRANT_KINDS: GrantKind[] = ['EmployeePermissionGrant', 'EmployeeBundleGrant', 'DepartmentAccessGrant'];
async function mkDepartment(tx: Tx) {
  const d = randomUUID();
  await tx.$executeRawUnsafe(`INSERT INTO public."Department" ("id", "name", "code", "updatedAt") VALUES ($1::uuid, $2, $3, now())`,
    d, `G5 Dept ${d.slice(0, 8)}`, `G5_${d.slice(0, 8).toUpperCase()}`);
  return d;
}
function grant(tx: Tx, kind: GrantKind, employeeId: string, grantedById: string, dept: string) {
  switch (kind) {
    case 'EmployeePermissionGrant':
      return tx.$executeRawUnsafe(
        `INSERT INTO public."EmployeePermissionGrant" ("id", "employeeId", "permissionId", "scope", "grantedById", "reason", "validFrom")
         SELECT $1::uuid, $2::uuid, p."id", 'OWN', $3::uuid, 'g5 pg test', now() - interval '1 second' FROM public."Permission" p WHERE p."code" = 'tasks.view'`,
        randomUUID(), employeeId, grantedById);
    case 'EmployeeBundleGrant':
      return tx.$executeRawUnsafe(
        `INSERT INTO public."EmployeeBundleGrant" ("id", "employeeId", "bundleId", "grantedById", "reason", "validFrom")
         SELECT $1::uuid, $2::uuid, b."id", $3::uuid, 'g5 pg test', now() - interval '1 second' FROM public."PermissionBundle" b WHERE b."code" = 'ELEVATED_DIRECTOR'`,
        randomUUID(), employeeId, grantedById);
    case 'DepartmentAccessGrant':
      return tx.$executeRawUnsafe(
        `INSERT INTO public."DepartmentAccessGrant" ("id", "employeeId", "departmentId", "permissionId", "grantedById", "reason", "validFrom")
         SELECT $1::uuid, $2::uuid, $3::uuid, p."id", $4::uuid, 'g5 pg test', now() - interval '1 second' FROM public."Permission" p WHERE p."code" = 'tasks.view'`,
        randomUUID(), employeeId, dept, grantedById);
  }
}

for (const kind of GRANT_KINDS) {
  test(`G5 pg: ${kind}: a demo target is granted in development, refused once the marker is removed (rolled back)`, { skip }, async () => {
    await rolledBack(async (tx) => {
      await applyG5(tx);
      await setMarker(tx, 'development');
      const founder = await mkFounder(tx);
      const dept = await mkDepartment(tx);
      const first = await mkEmployee(tx, { demo: 'both' });
      const second = await mkEmployee(tx, { demo: 'both' });
      assert.equal(await grant(tx, kind, first, founder, dept), 1, 'development: allowed');
      await tx.$executeRawUnsafe(`DELETE FROM public."DeploymentEnvironment"`);
      await refusedLast(grant(tx, kind, second, founder, dept), new RegExp(`${kind}: demo identities receive roles, grants and links only`));
    });
  });
  test(`G5 pg: ${kind}: refused for a demo target under a production marker, and a demo grantor is refused too (rolled back)`, { skip }, async () => {
    await rolledBack(async (tx) => {
      await applyG5(tx);
      await setMarker(tx, 'production', 'dvhunjdjfvowkbtmmvsf');
      const founder = await mkFounder(tx);
      const dept = await mkDepartment(tx);
      assert.equal(await grant(tx, kind, await mkEmployee(tx), founder, dept), 1, 'normal target under production: unaffected');
      // A demo row cannot be created here, so plant one with the G5 Employee trigger disabled for this (rolled-back) step only.
      await tx.$executeRawUnsafe(`ALTER TABLE public."Employee" DISABLE TRIGGER "Employee_demo_identity_guard"`);
      const demo = await mkEmployee(tx, { demo: 'both' });
      await tx.$executeRawUnsafe(`ALTER TABLE public."Employee" ENABLE TRIGGER "Employee_demo_identity_guard"`);
      await refusedLast(grant(tx, kind, demo, founder, dept), new RegExp(`${kind}: demo identities receive`));
    });
    await rolledBack(async (tx) => {
      await applyG5(tx);
      await setMarker(tx, 'development');
      const dept = await mkDepartment(tx);
      const demoFounder = await mkEmployee(tx, { demo: 'both' });
      assert.equal(await assignRole(tx, demoFounder, 'FOUNDER'), 1);
      const target = await mkEmployee(tx);
      await tx.$executeRawUnsafe(`DELETE FROM public."DeploymentEnvironment"`);
      await refusedLast(grant(tx, kind, target, demoFounder, dept), new RegExp(`${kind}: demo identities receive`));
    });
  });
}

test('G5 pg: normal employees and a real Founder are unaffected without a marker (role, TDS, RBAC)', { skip }, async () => {
  await rolledBack(async (tx) => {
    await applyG5(tx);
    const founder = await mkFounder(tx);
    const emp = await mkEmployee(tx);
    assert.equal(await assignRole(tx, emp, 'EMPLOYEE', founder), 1);
    assert.equal(await tdsAccess(tx, emp, founder), 1);
    assert.equal(await tdsCredential(tx, emp), 1);
    const raw = await loadActorData(tx as never, founder);
    assert.equal(raw.actor.demoIdentity, false);
    const ctx = loadActorContext(founder, raw);
    assert.ok(ctx.ok && ctx.ctx.eligible && ctx.ctx.isFounder);
  });
});

test('G5 pg: existing protections still hold (unverified employees remain ineligible for a role)', { skip }, async () => {
  await rolledBack(async (tx) => {
    await applyG5(tx);
    await setMarker(tx, 'development');
    const unverified = await mkEmployee(tx, { verified: false });
    await refusedLast(assignRole(tx, unverified, 'FOUNDER'), /rbac:/);
  });
});

test('G5 pg: the migration refuses to run when a demo marker already exists (precondition; rolled back)', { skip }, async () => {
  await rolledBack(async (tx) => {
    await mkEmployee(tx, { demo: 'both' }); // no G5 trigger yet
    await refusedLast(applyG5(tx), /already carries a demo identity marker/);
  });
});
