// Milestone 8.1l repairs A, C and D: fixture lifecycle against the disposable database only.
//   A  a department referenced by an Employee, Task, SalesTarget or DepartmentAccessGrant is never deleted and its
//      referencing rows are never changed; an unreferenced department is deleted under a row lock.
//   C  the cleanup Founder is created, used and retired in one transaction; a fault at any checkpoint rolls all of it
//      back, leaves no Founder behind, and a re-run recovers cleanly.
//   D  an exact id is registered before its INSERT; cleanup tolerates an id whose INSERT failed, cleans an INSERT whose
//      response was lost, and tolerates an id that does not exist.
// Every fixture is recorded in a run-scoped PgFixtureLedger and cleaned by the ledger; nothing is matched by prefix.
// Run sequentially with the other .pg suites (the suites assume exclusive use of the disposable database):
//   AWFISHUB_PG_TEST_URL=<postgresql://...localhost:5432/awfishub_migration_check> \
//     node --import tsx --test src/lib/fixture-lifecycle.pg.test.ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import {
  assertFixturesClean, checkPgTestUrl, connectPgTest, PgFixtureLedger, pgTestSkip, PG_TEST_ENV,
  type FounderCheckpoint,
} from './pg-test-harness';
import { APPROVED_LEGACY_FIXTURE_IDS, unapprovedAssignmentsSql } from './pg-fixture-classification';

const rawUrl = process.env[PG_TEST_ENV.owner];
const targetUrl = rawUrl ? checkPgTestUrl('owner', rawUrl, { connectionLimit: 10 }) : undefined;
const skip = pgTestSkip(process.env, ['owner']);
let db: PrismaClient;

before(async () => {
  if (!targetUrl) return;
  db = await connectPgTest('owner', targetUrl);
});
after(async () => {
  if (db) await db.$disconnect();
});

const x = (sql: string, ...values: unknown[]) => db.$executeRawUnsafe(sql, ...values);
const q = <T>(sql: string, ...values: unknown[]) => db.$queryRawUnsafe<T[]>(sql, ...values);

/** Registers, then inserts, a verified ACTIVE employee owned by the ledger. */
async function employee(l: PgFixtureLedger, departmentId: string | null = null): Promise<string> {
  const id = l.trackEmployee(randomUUID());
  const code = l.code('RBT-FLT-');
  const t = code.slice(8);
  await x(
    `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "status", "isDemo", "identityVerifiedAt", "departmentId", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4, 'Test', 'ACTIVE', false, now(), $5::uuid, now())`,
    id, code, `FLT ${t}`, `flt-${t}@example.test`, departmentId,
  );
  return id;
}

/** Registers, then inserts, a department owned by the ledger. */
async function department(l: PgFixtureLedger): Promise<string> {
  const id = l.trackDepartment(randomUUID());
  await x(`INSERT INTO public."Department" ("id", "name", "code", "updatedAt") VALUES ($1::uuid, $2, $3, now())`,
    id, `FLT Dept ${id}`, `FLT${id.slice(0, 8)}`);
  return id;
}

/** A FOUNDER through the system procedure (assignedById NULL): a grantor for the fixtures, itself owned by the ledger. */
async function founder(l: PgFixtureLedger): Promise<string> {
  const id = await employee(l);
  await x(
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, r."id", NULL, 'fixture lifecycle founder', now() FROM public."Role" r WHERE r."code" = 'FOUNDER'`,
    randomUUID(), id,
  );
  return id;
}

async function assignDirector(employeeId: string, by: string): Promise<void> {
  await x(
    `INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
     SELECT $1::uuid, $2::uuid, r."id", $3::uuid, 'fixture lifecycle assignment', now() FROM public."Role" r WHERE r."code" = 'DIRECTOR'`,
    randomUUID(), employeeId, by,
  );
}

async function snapshot(table: 'Employee' | 'Department' | 'Task' | 'SalesTarget', id: string): Promise<unknown> {
  const [row] = await q<{ j: unknown }>(`SELECT to_jsonb(t) AS j FROM public."${table}" t WHERE t."id" = $1::uuid`, id);
  return row?.j ?? null;
}

async function departmentRow(id: string): Promise<{ isActive: boolean } | null> {
  const [row] = await q<{ isActive: boolean }>(`SELECT "isActive" FROM public."Department" WHERE "id" = $1::uuid`, id);
  return row ?? null;
}

/**
 * Runs the body with a fresh ledger. Whatever the body did, a final sweep cleans the ledger and must leave nothing active:
 * this is also the recovery check after a faulted cleanup in the body.
 */
async function withLedger(body: (l: PgFixtureLedger) => Promise<void>, suite = 'fixture-lifecycle'): Promise<void> {
  const l = new PgFixtureLedger(suite);
  let bodyError: unknown;
  try {
    await body(l);
  } catch (err) {
    bodyError = err;
  }
  const report = await l.cleanup(db);
  console.log(`# cleanup ${JSON.stringify(report)}`);
  if (bodyError) throw bodyError;
  assertFixturesClean(report);
}

// ---------- Repair A: department deletion is guarded by a locked, fresh reference check ----------

test('repair A: a department referenced by an Employee is retained and inactive; the Employee row is unchanged', { skip }, () =>
  withLedger(async (l) => {
    const d = await department(l);
    const e = await employee(l, d);
    const report = await l.cleanup(db);
    assert.deepEqual(report.failures, []);
    assert.equal(report.departmentsDeleted, 0);
    assert.equal(report.departmentsNewlyDeactivated, 1);
    assert.deepEqual(await departmentRow(d), { isActive: false }, 'retained and inactive');
    const after = (await snapshot('Employee', e)) as { departmentId: string; status: string };
    assert.equal(after.departmentId, d, 'Employee.departmentId unchanged');
    assert.equal(after.status, 'INACTIVE', 'the fixture employee itself is cleaned, not the department reference');
  }));

test('repair A: a department referenced by a Task is retained and inactive; the Task row is unchanged', { skip }, () =>
  withLedger(async (l) => {
    const d = await department(l);
    const e = await employee(l);
    const taskId = randomUUID();
    await x(
      `INSERT INTO public."Task" ("id", "taskId", "title", "description", "departmentId", "assignedById", "assignedToId", "deadline", "updatedAt")
       VALUES ($1::uuid, $2, 'FLT task', 'FLT task', $3::uuid, $4::uuid, $4::uuid, now() + interval '1 day', now())`,
      taskId, `FLT-TSK-${l.runId}-${taskId.slice(0, 8)}`, d, e,
    );
    const before = await snapshot('Task', taskId);
    const report = await l.cleanup(db);
    assert.deepEqual(report.failures, []);
    assert.equal(report.departmentsNewlyDeactivated, 1);
    assert.deepEqual(await departmentRow(d), { isActive: false });
    assert.deepEqual(await snapshot('Task', taskId), before, 'Task.departmentId and every other Task column unchanged');
  }));

test('repair A: a department referenced by a SalesTarget is retained and inactive; the SalesTarget row is unchanged', { skip }, () =>
  withLedger(async (l) => {
    const d = await department(l);
    const e = await employee(l);
    const targetId = randomUUID();
    await x(
      `INSERT INTO public."SalesTarget" ("id", "employeeId", "departmentId", "month", "year", "updatedAt") VALUES ($1::uuid, $2::uuid, $3::uuid, 1, 2099, now())`,
      targetId, e, d,
    );
    const before = await snapshot('SalesTarget', targetId);
    const report = await l.cleanup(db);
    assert.deepEqual(report.failures, []);
    assert.equal(report.departmentsNewlyDeactivated, 1);
    assert.deepEqual(await departmentRow(d), { isActive: false });
    assert.deepEqual(await snapshot('SalesTarget', targetId), before, 'SalesTarget.departmentId unchanged');
  }));

test('repair A: a department with no references is safely deleted', { skip }, () =>
  withLedger(async (l) => {
    const d = await department(l);
    const report = await l.cleanup(db);
    assert.deepEqual(report.failures, []);
    assert.equal(report.departmentsDeleted, 1);
    assert.equal(await departmentRow(d), null, 'the row is gone');
  }));

test('repair A: a department protected by a permanent grant is retained and deactivated; the grant is revoked, not deleted', { skip }, () =>
  withLedger(async (l) => {
    const d = await department(l);
    const g = await founder(l);
    const e = await employee(l);
    const grantId = randomUUID();
    await x(
      `INSERT INTO public."DepartmentAccessGrant" ("id", "employeeId", "departmentId", "permissionId", "grantedById", "reason")
       SELECT $1::uuid, $2::uuid, $3::uuid, p."id", $4::uuid, 'fixture lifecycle grant' FROM public."Permission" p WHERE p."code" = 'tasks.view'`,
      grantId, e, d, g,
    );
    const report = await l.cleanup(db);
    assert.deepEqual(report.failures, []);
    assert.equal(report.departmentsNewlyDeactivated, 1);
    assert.deepEqual(await departmentRow(d), { isActive: false });
    const [grant] = await q<{ revokedAt: Date | null }>(`SELECT "revokedAt" FROM public."DepartmentAccessGrant" WHERE "id" = $1::uuid`, grantId);
    assert.ok(grant && grant.revokedAt, 'the grant row still exists and is revoked (permanent history)');
  }));

test('repair A: cleanup of one ledger does not modify another run-owned ledger\'s departments or referencing rows', { skip }, () =>
  withLedger(async (l) => {
    const other = new PgFixtureLedger('fixture-lifecycle-other');
    try {
      const d1 = await department(l);
      await employee(l, d1);
      const d2 = await department(other);
      const e2 = await employee(other, d2);
      const beforeDept = await snapshot('Department', d2);
      const beforeEmp = await snapshot('Employee', e2);
      const report = await l.cleanup(db);
      assert.deepEqual(report.failures, []);
      assert.deepEqual(await snapshot('Department', d2), beforeDept, 'the other ledger\'s department is untouched');
      assert.deepEqual(await snapshot('Employee', e2), beforeEmp, 'the other ledger\'s employee is untouched');
    } finally {
      const otherReport = await other.cleanup(db);
      console.log(`# cleanup ${JSON.stringify(otherReport)}`);
      assertFixturesClean(otherReport);
    }
  }));

// ---------- Repair C: the cleanup Founder lives and dies inside one transaction ----------

test('repair C: a successful cleanup retires the cleanup Founder and revokes the fixtures\' assignments through it', { skip }, () =>
  withLedger(async (l) => {
    const g = await founder(l);
    const e = await employee(l);
    await assignDirector(e, g);
    const holdersBefore = await activeFounderHolders(l);
    const report = await l.cleanup(db);
    assert.deepEqual(report.failures, []);
    const f = report.cleanupFounder;
    assert.ok(f, 'a cleanup founder was used');
    const [founderRow] = await q<{ status: string; authUserId: string | null }>(
      `SELECT "status", "authUserId" FROM public."Employee" WHERE "id" = $1::uuid`, f);
    assert.deepEqual(founderRow, { status: 'INACTIVE', authUserId: null }, 'founder retired and unlinked');
    const [live] = await q<{ n: number }>(`SELECT count(*)::int AS n FROM public."EmployeeRole" WHERE "employeeId" = $1::uuid AND "revokedAt" IS NULL`, f);
    assert.equal(live.n, 0, 'the founder holds no live assignment');
    const [dirRow] = await q<{ revokedById: string | null }>(
      `SELECT "revokedById" FROM public."EmployeeRole" WHERE "employeeId" = $1::uuid AND "revokedAt" IS NOT NULL LIMIT 1`, e);
    assert.equal(dirRow.revokedById, f, 'the fixture assignment was revoked by the cleanup founder (a recorded revoker)');
    const holdersAfter = (await activeFounderHolders(l, true));
    assert.deepEqual(holdersAfter, holdersBefore, 'no other FOUNDER holder was adopted, granted or revoked');
  }));

/** Live FOUNDER holders, excluding this ledger's own employees (computed before cleanup) unless `includeOwn`. */
async function activeFounderHolders(l: PgFixtureLedger, includeOwn = false): Promise<string[]> {
  const rows = await q<{ employeeId: string }>(
    `SELECT er."employeeId" FROM public."EmployeeRole" er JOIN public."Role" r ON r."id" = er."roleId"
     WHERE r."code" = 'FOUNDER' AND er."revokedAt" IS NULL ORDER BY 1`);
  const own = new Set(l.employees);
  return rows.map((r) => r.employeeId).filter((id) => includeOwn || !own.has(id)).sort();
}

const CRASH_POINTS: FounderCheckpoint[] = [
  'before-founder-created', // crash before creation
  'after-founder-created', // crash immediately after creation
  'mid-assignment-revocation', // crash while revoking assignments
  'after-assignments-revoked', // crash after revocation
  'before-founder-retired', // crash before deactivation
];

for (const point of CRASH_POINTS) {
  test(`repair C: a fault at "${point}" rolls back the whole cleanup Founder lifecycle; no Founder persists; a re-run recovers`, { skip }, () =>
    withLedger(async (l) => {
      const g = await founder(l);
      const e = await employee(l);
      await assignDirector(e, g);
      const faulted = await l.cleanup(db, {
        checkpoint: async (p) => { if (p === point) throw new Error('simulated process death'); },
      });
      assert.ok(
        faulted.failures.some((f) => f.step === 'revoke non-protected rows through the cleanup founder'),
        'the faulted founder transaction is reported',
      );
      const f = faulted.cleanupFounder as string;
      const [present] = await q<{ n: number }>(`SELECT count(*)::int AS n FROM public."Employee" WHERE "id" = $1::uuid`, f);
      assert.equal(present.n, 0, 'no cleanup Founder persists after the abort');
      const [live] = await q<{ n: number }>(
        `SELECT count(*)::int AS n FROM public."EmployeeRole" WHERE "employeeId" = $1::uuid AND "revokedAt" IS NULL`, e);
      assert.equal(live.n, 1, 'the fixture assignment is intact: the abort rolled back its partial revocation');
      // The body returns; withLedger's final sweep is the recovery run and must leave nothing active.
    }));
}

// ---------- Repair D: exact ids are registered before the INSERT ----------

test('repair D: registration, a successful insert, then cleanup deactivates the employee', { skip }, () =>
  withLedger(async (l) => {
    const e = await employee(l);
    const report = await l.cleanup(db);
    assert.deepEqual(report.failures, []);
    assert.equal(((await snapshot('Employee', e)) as { status: string }).status, 'INACTIVE');
  }));

test('repair D: registration, then an insert that fails, then cleanup tolerates the id with no row', { skip }, () =>
  withLedger(async (l) => {
    const existing = await employee(l);
    const [{ employeeId }] = await q<{ employeeId: string }>(`SELECT "employeeId" FROM public."Employee" WHERE "id" = $1::uuid`, existing);
    const registered = l.trackEmployee(randomUUID());
    let failed = false;
    try {
      // duplicate employeeId: the INSERT must fail (unique), so the registered id never gets a row
      await x(
        `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "status", "isDemo", "identityVerifiedAt", "updatedAt")
         VALUES ($1::uuid, $2, 'dup', $3, 'Test', 'ACTIVE', false, now(), now())`,
        registered, employeeId, `dup-${registered}@example.test`,
      );
    } catch {
      failed = true;
    }
    assert.equal(failed, true, 'the duplicate insert failed');
    const report = await l.cleanup(db);
    assert.deepEqual(report.failures, [], 'a registered id without a row is not a failure');
    assert.equal(report.remaining.notInactive, 0, 'the existing fixture is cleaned');
    assert.equal(await snapshot('Employee', registered), null, 'no row was created for the registered id');
  }));

test('repair D: registration, a successful insert whose response is lost, then cleanup still finds and cleans the row', { skip }, () =>
  withLedger(async (l) => {
    const id = l.trackEmployee(randomUUID());
    const code = l.code('RBT-FLT-');
    try {
      await x(
        `INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "status", "isDemo", "identityVerifiedAt", "updatedAt")
         VALUES ($1::uuid, $2, 'lost', $3, 'Test', 'ACTIVE', false, now(), now())`,
        id, code, `lost-${id}@example.test`,
      );
      throw new Error('response lost after the insert committed');
    } catch {
      // the caller never learned that the insert committed; the id was registered beforehand, so cleanup still owns it
    }
    assert.equal(((await snapshot('Employee', id)) as { status: string }).status, 'ACTIVE', 'the row committed');
    const report = await l.cleanup(db);
    assert.deepEqual(report.failures, []);
    assert.equal(((await snapshot('Employee', id)) as { status: string }).status, 'INACTIVE', 'cleanup found and cleaned it');
  }));

test('repair D: cleanup when a registered department and employee id do not exist reports no failure and no unclean fixture', { skip }, () =>
  withLedger(async (l) => {
    l.trackEmployee(randomUUID());
    l.trackDepartment(randomUUID());
    const report = await l.cleanup(db);
    assert.deepEqual(report.failures, []);
    assert.equal(report.departmentsDeleted, 0);
    assert.doesNotThrow(() => assertFixturesClean(report));
  }));

test('catalogue classification: a live RBT-FLT- fixture assignment is approved and adds nothing to the unapproved count', { skip }, () =>
  withLedger(async (l) => {
    const countSql = unapprovedAssignmentsSql('EmployeeRole');
    const [before] = await q<{ n: number }>(countSql, APPROVED_LEGACY_FIXTURE_IDS as string[]);
    const g1 = await founder(l);
    const e = await employee(l);
    await assignDirector(e, g1);
    const [live] = await q<{ n: number }>(`SELECT count(*)::int AS n FROM public."EmployeeRole" WHERE "employeeId" = $1::uuid AND "revokedAt" IS NULL`, e);
    assert.equal(live.n, 1, 'the fixture holds a live assignment');
    const [during] = await q<{ n: number }>(countSql, APPROVED_LEGACY_FIXTURE_IDS as string[]);
    assert.equal(during.n, before.n, 'RBT-FLT- fixtures are approved');
  }));
