// Opt-in PostgreSQL verification for migration 33 and Founder-only employee email correction.
// pg-test-harness refuses any target except localhost:5432/awfishub_migration_check.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { assertFixturesClean, connectPgTest, PgFixtureLedger, pgTestSkip, pgTestTargets } from '../pg-test-harness';
import { loadActorContext, type ActorContext } from '../authz-core';
import { loadActorData } from '../authz-data';
import { issueLinkToken, type LinkingDb } from '../account-linking';
import { encryptInvitationToken } from '../hr-invitation-email';
import { correctEmployeeEmail, handleCorrectEmployeeEmail } from './employee-email-correction';

const skip = pgTestSkip(process.env, ['owner', 'app']);
const targets = skip ? {} : pgTestTargets();
const ledger = new PgFixtureLedger('employee-email-correction');
const encryptionKey = randomBytes(32);
let owner: PrismaClient | undefined;
let app: PrismaClient | undefined;
let founderId = '';
let founderContext: ActorContext;

before(async () => {
  if (skip) return;
  owner = await connectPgTest('owner', targets.owner!);
  app = await connectPgTest('app', targets.app!);
  const migrationState = await owner.$queryRawUnsafe<{ applied: bigint; unresolved: bigint; migration33: boolean }[]>(
    `SELECT
       (SELECT count(*)::bigint FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS applied,
       (SELECT count(*)::bigint FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS unresolved,
       EXISTS (SELECT 1 FROM public."_prisma_migrations" WHERE migration_name='20261217100000_founder_employee_email_correction' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) AS migration33`);
  assert.equal(migrationState[0]?.applied, BigInt(33), 'all 32 prior migrations and migration 33 must be successfully applied');
  assert.equal(migrationState[0]?.unresolved, BigInt(0), 'there must be no unresolved failed migrations');
  assert.equal(migrationState[0]?.migration33, true);

  founderId = ledger.trackEmployee(randomUUID());
  const suffix = `${ledger.runId}-${randomUUID().slice(0, 8)}`;
  await owner.employee.create({ data: {
    id: founderId, employeeId: `RBT-EC-F-${suffix}`, name: `Email correction Founder ${suffix}`,
    email: `rbt-ec-founder-${suffix}@example.test`, designation: 'Local test Founder', role: 'EMPLOYEE',
    status: 'ACTIVE', isDemo: false, identityVerifiedAt: new Date(), authUserId: randomUUID(),
  } });
  await owner.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id","employeeId","roleId","assignedById","reason","validFrom")
     SELECT $1::uuid,$2::uuid,r."id",NULL,'HR email correction local Founder fixture (owner-authorized)',now()-interval '1 second'
       FROM public."Role" r WHERE r."code"='FOUNDER'`, randomUUID(), founderId);
  const actorData = await loadActorData(app, founderId);
  const auth = loadActorContext(founderId, actorData);
  assert.ok(auth.ok, 'the local Founder fixture must load as an eligible effective Founder');
  founderContext = auth.ctx;
});

async function makeEmployee(label: string, email = uniqueEmail()) {
  const id = ledger.trackEmployee(randomUUID());
  const suffix = `${ledger.runId}-${randomUUID().slice(0, 8)}`;
  await owner!.employee.create({ data: {
    id, employeeId: `RBT-EC-${suffix}`, name: `Email correction ${label} ${suffix}`, email,
    designation: 'Email correction integration test', role: 'EMPLOYEE', status: 'ACTIVE', isDemo: false,
    identityVerifiedAt: new Date(), identityVerifiedById: founderId,
  } });
  return id;
}

function uniqueEmail() { return `rbt-ec-${ledger.runId}-${randomUUID().slice(0, 10)}@example.test`; }
const db = () => app!;
const command = (employeeId: string, email = uniqueEmail()) => ({ actorId: founderId, employeeId, email, reason: 'Local Founder email correction integration test', ipAddress: null });

after(async () => {
  try { if (owner) assertFixturesClean(await ledger.cleanup(owner)); }
  finally { await app?.$disconnect(); await owner?.$disconnect(); }
});

test('real correction invalidates account-link invitations and encrypted payloads, clears identity verification and audits', { skip }, async () => {
  const employeeId = await makeEmployee('invite');
  const issued = await issueLinkToken(db() as unknown as LinkingDb, {
    purpose: 'INVITE', employeeId, issuedById: founderId, ipAddress: null,
    onIssued: async (tx, invitation) => {
      await tx.employeeInvitationDelivery.create({ data: {
        tokenId: invitation.tokenId, recipientEmail: invitation.employee.email,
        encryptedToken: encryptInvitationToken(invitation.token, encryptionKey),
      } });
    },
  });
  assert.equal(issued.ok, true);
  if (!issued.ok) return;
  const result = await correctEmployeeEmail(db(), command(employeeId));
  assert.equal(result.invalidatedInvitations, 1);
  assert.equal(result.identityVerified, false);
  const employee = await app!.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { email: true, identityVerifiedAt: true, identityVerifiedById: true } });
  assert.equal(employee.email, result.email);
  assert.equal(employee.identityVerifiedAt, null);
  assert.equal(employee.identityVerifiedById, null);
  const token = await app!.accountLinkToken.findUniqueOrThrow({ where: { id: issued.tokenId }, select: { revokedAt: true, usedAt: true } });
  assert.ok(token.revokedAt);
  assert.equal(token.usedAt, null);
  const delivery = await app!.employeeInvitationDelivery.findUniqueOrThrow({ where: { tokenId: issued.tokenId }, select: { encryptedToken: true } });
  assert.equal(delivery.encryptedToken, null);
  const audit = await app!.auditLog.findFirst({ where: { action: 'EMPLOYEE_EMAIL_CORRECT', entityId: employeeId }, select: { id: true, userId: true, details: true } });
  assert.equal(audit?.userId, founderId);
  assert.match(audit?.details ?? '', /Local Founder email correction integration test/);
});

test('Founder correction gives a DEMO-coded QA employee a reachable email while its identity remains development-only', { skip }, async () => {
  const id = ledger.trackEmployee(randomUUID());
  const suffix = `${ledger.runId}-${randomUUID().slice(0, 8)}`;
  const email = `qa+${suffix}@awfishub.test`;
  await owner!.employee.create({ data: {
    id, employeeId: `DEMO-EC-${suffix}`, name: `Email correction DEMO ${suffix}`, email,
    designation: 'Local synthetic QA employee', role: 'EMPLOYEE', status: 'ACTIVE', isDemo: false,
    identityVerifiedAt: new Date(), identityVerifiedById: founderId,
  } });
  const [environment] = await app!.$queryRawUnsafe<{ development: boolean }[]>(`SELECT public.awfishub_is_development() AS development`);
  assert.equal(environment?.development, true, 'a DEMO fixture may be corrected only in a marked development database');
  const result = await correctEmployeeEmail(db(), command(id, `hr-${suffix}@example.test`));
  assert.equal(result.email, `hr-${suffix}@example.test`);
  const identity = await app!.$queryRawUnsafe<{ isDemo: boolean }[]>(`SELECT public.awfishub_is_demo_employee($1::uuid) AS "isDemo"`, id);
  assert.equal(identity[0]?.isDemo, true, 'the immutable DEMO- employee code continues to classify the identity as demo');
});

test('case-insensitive unique index and concurrent corrections allow only one employee to claim an address', { skip }, async () => {
  const first = await makeEmployee('race-first');
  const second = await makeEmployee('race-second');
  const address = `rbt-ec-race-${ledger.runId}@example.test`;
  const outcomes = await Promise.allSettled([
    correctEmployeeEmail(db(), command(first, address.toUpperCase())),
    correctEmployeeEmail(db(), command(second, address)),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
  assert.equal(await app!.employee.count({ where: { email: { equals: address, mode: 'insensitive' } } }), 1);
  const duplicate = await owner!.employee.create({ data: {
    id: randomUUID(), employeeId: `RBT-EC-DUP-${ledger.runId}-${randomUUID().slice(0, 6)}`,
    name: 'Expected duplicate rejection', email: address.toUpperCase(), designation: 'Test', status: 'ACTIVE', isDemo: false,
  } }).then(() => false, () => true);
  assert.equal(duplicate, true, 'database index must reject case-insensitive collisions from other write paths');
});

test('linked, protected and actively authorized employees are refused without changing access', { skip }, async () => {
  const linked = await makeEmployee('linked');
  await owner!.employee.update({ where: { id: linked }, data: { authUserId: randomUUID() } });
  await assert.rejects(() => correctEmployeeEmail(db(), command(linked)), /linked employee email cannot be changed/);

  await assert.rejects(() => correctEmployeeEmail(db(), command(founderId)), /Protected employee identities/);

  const assigned = await makeEmployee('active-access');
  await owner!.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id","employeeId","roleId","assignedById","reason","validFrom")
     SELECT $1::uuid,$2::uuid,r."id",$3::uuid,'fixture for email correction access guard',now()-interval '1 second'
       FROM public."Role" r WHERE r."code"='EMPLOYEE'`, randomUUID(), assigned, founderId);
  await assert.rejects(() => correctEmployeeEmail(db(), command(assigned)), /Revoke the employee’s active roles and grants/);
  const assignment = await app!.employeeRole.findFirst({ where: { employeeId: assigned, revokedAt: null }, select: { id: true } });
  assert.ok(assignment, 'email correction never revokes employee access');
});

test('audit insertion failure rolls back the email, verification and invitation changes', { skip }, async () => {
  const employeeId = await makeEmployee('audit-rollback');
  const triggerName = `email_correction_test_${ledger.runId.replace(/-/g, '_')}`;
  await owner!.$executeRawUnsafe(`CREATE FUNCTION public.${triggerName}() RETURNS trigger LANGUAGE plpgsql AS $body$ BEGIN IF NEW."action"='EMPLOYEE_EMAIL_CORRECT' THEN RAISE EXCEPTION 'expected test audit failure'; END IF; RETURN NEW; END $body$`);
  await owner!.$executeRawUnsafe(`CREATE TRIGGER ${triggerName} BEFORE INSERT ON public."AuditLog" FOR EACH ROW EXECUTE FUNCTION public.${triggerName}()`);
  try {
    const response = await handleCorrectEmployeeEmail(new Request(`http://localhost:3000/api/rbac/employees/${employeeId}/correct-email`, {
      method: 'POST', headers: { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: JSON.stringify({ email: uniqueEmail(), reason: 'Rollback test for required transactional audit' }),
    }), employeeId, { db: db(), authorize: async () => ({ ok: true, ctx: founderContext }) });
    assert.equal(response.status, 503);
    const employee = await app!.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { email: true, identityVerifiedAt: true } });
    assert.match(employee.email, /^rbt-ec-/);
    assert.ok(employee.identityVerifiedAt);
    assert.equal(await app!.auditLog.count({ where: { action: 'EMPLOYEE_EMAIL_CORRECT', entityId: employeeId } }), 0);
  } finally {
    await owner!.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${triggerName} ON public."AuditLog"`);
    await owner!.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${triggerName}()`);
  }
});
