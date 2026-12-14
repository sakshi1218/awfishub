// HR-002C real-PostgreSQL verification. Opt-in only; pg-test-harness refuses every target except
// localhost:5432/awfishub_migration_check and checks owner/runtime login identities before use.
// Run alone with the PowerShell command reported in HR-002C. Rows are run-scoped and retained inactive
// because Employee and AuditLog records are append-only/lifecycle protected.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { assertFixturesClean, connectPgTest, PgFixtureLedger, pgTestSkip, pgTestTargets } from './pg-test-harness';
import { createEmployee, validateEmployeeCreation, type EmployeeCreateDb, type EmployeeCreateTx } from './employee-creation';

const skip = pgTestSkip(process.env, ['owner', 'app']);
const targets = skip ? {} : pgTestTargets();
const ledger = new PgFixtureLedger('employee-creation');
const emailPrefix = `rbt-ec-${ledger.runId}-`;
let owner: PrismaClient | undefined;
let app: PrismaClient | undefined;
let actorId = '';
let departmentId = '';

before(async () => {
  if (skip) return;
  owner = await connectPgTest('owner', targets.owner!);
  app = await connectPgTest('app', targets.app!);
  const migrations = await owner.$queryRawUnsafe<{ n: bigint; unresolved: bigint; hrApplied: boolean }[]>(
    `SELECT
       (SELECT COUNT(*)::bigint FROM public."_prisma_migrations"
         WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS n,
       (SELECT COUNT(*)::bigint FROM public."_prisma_migrations"
         WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS unresolved,
       EXISTS (SELECT 1 FROM public."_prisma_migrations"
                WHERE migration_name = '20261214100000_employee_number_sequence'
                  AND finished_at IS NOT NULL AND rolled_back_at IS NULL) AS "hrApplied"`);
  assert.equal(migrations[0]?.n, BigInt(30), 'the isolated local database must contain exactly 30 applied migrations');
  assert.equal(migrations[0]?.unresolved, BigInt(0), 'the isolated local database must have no unresolved failed migrations');
  assert.equal(migrations[0]?.hrApplied, true, 'the employee-number migration must already be applied');
  const founders = await app.$queryRawUnsafe<{ id: string }[]>(
    `SELECT e."id"::text AS id FROM public."Employee" e WHERE public.rbac_is_founder(e."id") AND e."status" = 'ACTIVE' ORDER BY e."createdAt" LIMIT 1`);
  assert.ok(founders[0]?.id, 'an active verified Founder fixture is required for the audit actor');
  actorId = founders[0].id;
  const departments = await app.$queryRawUnsafe<{ id: string }[]>(
    `SELECT "id"::text AS id FROM public."Department" WHERE "isActive" = true ORDER BY "name", "id" LIMIT 1`);
  assert.ok(departments[0]?.id, 'an active department fixture is required');
  departmentId = departments[0].id;
});

after(async () => {
  try {
    if (owner) {
      const rows = await owner.$queryRawUnsafe<{ id: string }[]>(
        `SELECT "id"::text AS id FROM public."Employee" WHERE "email" LIKE $1`, `${emailPrefix}%`);
      rows.forEach(({ id }) => ledger.trackEmployee(id));
      assertFixturesClean(await ledger.cleanup(owner));
    }
  } finally {
    await app?.$disconnect();
    await owner?.$disconnect();
  }
});

const db = () => app as unknown as EmployeeCreateDb;
const command = (email: string) => ({ name: 'HR-002C PostgreSQL Test', email, designation: 'Verification', departmentId, joiningDate: new Date('2026-01-15T00:00:00.000Z'), actorId, ipAddress: null });
const uniqueEmail = () => `${emailPrefix}${randomUUID().slice(0, 12)}@example.test`;

test('real concurrent sequence allocation returns unique IDs without truncation', { skip }, async () => {
  // Advance only the isolated test sequence and never lower its current value; gaps are explicitly allowed.
  await owner!.$queryRawUnsafe(
    `SELECT setval('public."EmployeeNumber_seq"'::regclass, GREATEST(last_value, 999999), true) FROM public."EmployeeNumber_seq"`);
  const results = await Promise.all(Array.from({ length: 12 }, () => createEmployee(db(), command(uniqueEmail()))));
  assert.ok(results.every((result) => result.ok));
  const created = results.filter((result) => result.ok).map((result) => result.employee);
  created.forEach((employee) => ledger.trackEmployee(employee.id));
  const ids = created.map((employee) => employee.employeeId);
  assert.equal(new Set(ids).size, 12, 'all concurrent sequence values must be unique');
  assert.ok(ids.every((id) => /^AWF-\d{7,}$/.test(id)), 'generated identifiers must retain digits beyond the six-digit minimum');
  const stored = await app!.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(DISTINCT "employeeId")::bigint AS n FROM public."Employee" WHERE "id" = ANY($1::uuid[])`, created.map((employee) => employee.id));
  assert.equal(stored[0]?.n, BigInt(12));
});

test('concurrent case-insensitive duplicate emails create exactly one employee', { skip }, async () => {
  const email = uniqueEmail();
  const make = (address: string) => {
    const parsed = validateEmployeeCreation({ name: 'HR-002C Duplicate Test', email: address, designation: 'Verification', departmentId, joiningDate: '2026-01-15' });
    assert.ok(parsed.ok);
    return createEmployee(db(), { ...parsed.value, actorId, ipAddress: null });
  };
  const [first, second] = await Promise.all([make(email.toLowerCase()), make(email.toUpperCase())]);
  const created = [first, second].filter((result) => result.ok).map((result) => result.employee);
  created.forEach((employee) => ledger.trackEmployee(employee.id));
  assert.equal(created.length, 1);
  assert.equal([first, second].filter((result) => !result.ok && result.code === 'EMAIL_EXISTS').length, 1);
});

test('runtime sequence access is USAGE only; employee numbers are immutable', { skip }, async () => {
  const result = await createEmployee(db(), command(uniqueEmail()));
  assert.ok(result.ok);
  ledger.trackEmployee(result.employee.id);
  const privileges = await app!.$queryRawUnsafe<{ usage: boolean; select: boolean; update: boolean }[]>(
    `SELECT has_sequence_privilege(current_user, 'public."EmployeeNumber_seq"', 'USAGE') AS usage,
            has_sequence_privilege(current_user, 'public."EmployeeNumber_seq"', 'SELECT') AS select,
            has_sequence_privilege(current_user, 'public."EmployeeNumber_seq"', 'UPDATE') AS update`);
  assert.deepEqual(privileges[0], { usage: true, select: false, update: false });
  await assert.rejects(app!.employee.update({ where: { id: result.employee.id }, data: { employeeId: 'AWF-IMMUTABLE-TEST' } }));
  const persisted = await app!.employee.findUnique({ where: { id: result.employee.id }, select: { employeeId: true } });
  assert.equal(persisted?.employeeId, result.employee.employeeId);
});

test('audit insert failure rolls back employee row; success leaves no RBAC or identity activation', { skip }, async () => {
  const failedEmail = uniqueEmail();
  const failing: EmployeeCreateDb = {
    $transaction: (fn) => app!.$transaction((tx) => fn({
      employee: tx.employee,
      department: tx.department,
      auditLog: { create: async () => { throw new Error('injected audit failure'); } },
      $queryRaw: tx.$queryRaw.bind(tx),
    } as unknown as EmployeeCreateTx)),
  };
  const auditsBefore = await owner!.auditLog.count({ where: { entity: 'Employee', action: 'EMPLOYEE_CREATE' } });
  await assert.rejects(createEmployee(failing, command(failedEmail)));
  assert.equal(await owner!.employee.count({ where: { email: failedEmail } }), 0, 'failed audit must roll back the employee insert');
  assert.equal(await owner!.auditLog.count({ where: { entity: 'Employee', action: 'EMPLOYEE_CREATE' } }), auditsBefore, 'failed audit must leave no employee creation audit');

  const result = await createEmployee(db(), command(uniqueEmail()));
  assert.ok(result.ok);
  ledger.trackEmployee(result.employee.id);
  const row = await app!.employee.findUnique({ where: { id: result.employee.id }, select: { identityVerifiedAt: true, authUserId: true, status: true, roleAssignments: { where: { revokedAt: null }, select: { id: true } }, permissionGrants: { where: { revokedAt: null }, select: { id: true } }, bundleGrants: { where: { revokedAt: null }, select: { id: true } }, departmentGrants: { where: { revokedAt: null }, select: { id: true } } } });
  assert.ok(row);
  assert.equal(row.identityVerifiedAt, null);
  assert.equal(row.authUserId, null);
  assert.equal(row.status, 'ACTIVE', 'employment status is active, while account access remains unprovisioned');
  assert.deepEqual([row.roleAssignments, row.permissionGrants, row.bundleGrants, row.departmentGrants], [[], [], [], []]);
  assert.equal(await owner!.auditLog.count({ where: { entityId: result.employee.id, action: 'EMPLOYEE_CREATE', userId: actorId } }), 1);
  const audit = await owner!.auditLog.findFirst({ where: { entityId: result.employee.id, action: 'EMPLOYEE_CREATE' }, select: { details: true } });
  const details = JSON.parse(audit?.details ?? '{}') as { identityVerified?: boolean; authLinked?: boolean };
  assert.equal(details.identityVerified, false);
  assert.equal(details.authLinked, false);
});
