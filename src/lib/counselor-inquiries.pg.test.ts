// Opt-in, transaction-rolled-back PostgreSQL coverage for CNS-002/CNS-003.
// Requires a separately authorized local target with the Counselor migration already applied.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { after, test } from 'node:test';
import { loadActorContext } from './authz-core';
import { loadActorData } from './authz-data';
import { inquiryAccessDecision } from './counselor-inquiry-domain';

const url = process.env.AWFISHUB_COUNSELOR_PG_URL;
const runtimeUrl = process.env.AWFISHUB_COUNSELOR_RUNTIME_URL;
const founderId = process.env.AWFISHUB_COUNSELOR_FOUNDER_ID;
const counselorId = process.env.AWFISHUB_COUNSELOR_EMPLOYEE_ID;
const otherCounselorId = process.env.AWFISHUB_COUNSELOR_OTHER_EMPLOYEE_ID;
const skip = url ? false : 'AWFISHUB_COUNSELOR_PG_URL is not set; no database was contacted';
const db = url ? new PrismaClient({ datasources: { db: { url } } }) : null;
const runtimeDb = runtimeUrl ? new PrismaClient({ datasources: { db: { url: runtimeUrl } } }) : null;
class Rollback extends Error {}

function verifyLocalTarget(value: string, expectedLogin = 'awfishub_dev') {
  const target = new URL(value);
  assert.ok(['postgres:', 'postgresql:'].includes(target.protocol));
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname), 'Counselor PostgreSQL validation must use localhost');
  assert.equal(target.port || '5432', '5432');
  assert.equal(target.pathname, '/awfishub_trainer_batch3_validation_v2');
  assert.equal(decodeURIComponent(target.username), expectedLogin);
  assert.ok(!target.searchParams.has('sslmode') || target.searchParams.get('sslmode') !== 'require');
}

after(async () => { await db?.$disconnect(); await runtimeDb?.$disconnect(); });

test('Counselor PostgreSQL: create, duplicate candidate, assignment, transitions, and transactional audit', { skip }, async () => {
  assert.ok(url && db && runtimeUrl && runtimeDb); verifyLocalTarget(url); verifyLocalTarget(runtimeUrl, 'awfishub_t_app');
  assert.match(founderId ?? '', /^[0-9a-f-]{36}$/i, 'founder UUID fixture is required');
  assert.match(counselorId ?? '', /^[0-9a-f-]{36}$/i, 'active verified Counselor UUID fixture is required');
  assert.match(otherCounselorId ?? '', /^[0-9a-f-]{36}$/i, 'second active verified Counselor UUID fixture is required');
  const identity = await db.$queryRaw<{
    databaseName: string;
    login: string;
    owner: string;
    migrations: bigint;
    batch1MigrationApplied: boolean;
    actorHelperMigrationApplied: boolean;
  }[]>`
    SELECT current_database() AS "databaseName", current_user AS login,
      pg_get_userbyid(d.datdba) AS owner,
      (SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS migrations,
      EXISTS (SELECT 1 FROM public."_prisma_migrations"
        WHERE migration_name='20261223100000_counselor_batch1_inquiries' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) AS "batch1MigrationApplied",
      EXISTS (SELECT 1 FROM public."_prisma_migrations"
        WHERE migration_name='20261223110000_counselor_actor_helper_execute' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) AS "actorHelperMigrationApplied"
    FROM pg_catalog.pg_database d WHERE d.datname=current_database()`;
  assert.equal(identity[0]?.databaseName, 'awfishub_trainer_batch3_validation_v2');
  assert.equal(identity[0]?.login, 'awfishub_dev');
  assert.equal(identity[0]?.owner, 'awfishub_dev');
  assert.equal(Number(identity[0]?.migrations), 43, 'The verified local baseline must contain exactly 43 successful migrations');
  assert.equal(identity[0]?.batch1MigrationApplied, true, 'Counselor Batch 1 migration must be successfully applied');
  assert.equal(identity[0]?.actorHelperMigrationApplied, true, 'Counselor actor-helper corrective migration 43 must be successfully applied');
  const runtimeIdentity = await runtimeDb.$queryRaw<{ databaseName: string; login: string; owner: string }[]>`
    SELECT current_database() AS "databaseName", current_user AS login,
      pg_get_userbyid(d.datdba) AS owner FROM pg_catalog.pg_database d WHERE d.datname=current_database()`;
  assert.equal(runtimeIdentity[0]?.databaseName, 'awfishub_trainer_batch3_validation_v2');
  assert.equal(runtimeIdentity[0]?.login, 'awfishub_t_app');
  assert.equal(runtimeIdentity[0]?.owner, 'awfishub_dev');

  const unique = randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
  const reference = `INQ-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${unique}`;
  try {
    await runtimeDb.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('awfishub.counselor_actor_id', ${founderId!}, true), set_config('awfishub.counselor_reason', '', true)`;
      const inquiry = await tx.studentInquiry.create({ data: {
        reference, prospectiveStudentName: 'Integration prospective student', mobileNumber: '+91 98765 12345', mobileNormalized: '919876512345',
        email: `${unique.toLowerCase()}@example.invalid`, emailNormalized: `${unique.toLowerCase()}@example.invalid`,
        educationalQualification: 'Undergraduate', interestedCourse: 'Integration course', inquirySource: 'Automated integration',
        createdById: founderId!,
      } });

      const duplicate = await tx.studentInquiry.findFirst({ where: { archivedAt: null, OR: [{ emailNormalized: inquiry.emailNormalized }, { mobileNormalized: inquiry.mobileNormalized }] }, select: { id: true } });
      assert.equal(duplicate?.id, inquiry.id, 'normalized email/mobile candidate lookup identifies duplicates without merging');
      const counselorContextResult = loadActorContext(counselorId!, await loadActorData(tx, counselorId!));
      const otherCounselorContextResult = loadActorContext(otherCounselorId!, await loadActorData(tx, otherCounselorId!));
      const founderContextResult = loadActorContext(founderId!, await loadActorData(tx, founderId!));
      assert.ok(counselorContextResult.ok && otherCounselorContextResult.ok && founderContextResult.ok);
      assert.equal(inquiryAccessDecision(counselorContextResult.ctx, 'counselor.inquiries.view', inquiry.assignedCounselorId), 'not_found', 'an unassigned inquiry is hidden from a Counselor');
      await tx.$queryRaw`SELECT set_config('awfishub.counselor_reason', 'Founder test assignment', true)`;
      await tx.studentInquiry.update({ where: { id: inquiry.id }, data: { assignedCounselorId: counselorId! } });
      const assignmentAudit = await tx.counselorInquiryAssignmentHistory.findFirst({ where: { inquiryId: inquiry.id, previousCounselorId: null, newCounselorId: counselorId!, actorId: founderId! } });
      assert.equal(assignmentAudit?.reason, 'Founder test assignment', 'Founder assignment must record its reason and actor');
      assert.equal(inquiryAccessDecision(counselorContextResult.ctx, 'counselor.inquiries.view', counselorId!), 'allow');
      assert.equal(inquiryAccessDecision(otherCounselorContextResult.ctx, 'counselor.inquiries.view', counselorId!), 'not_found', 'cross-Counselor access is denied');
      assert.equal(inquiryAccessDecision(founderContextResult.ctx, 'counselor.inquiries.view', counselorId!), 'allow', 'Founder ORG scope sees all inquiries');
      assert.equal(await tx.counselorInquiryStatusHistory.count({ where: { inquiryId: inquiry.id, previousStatus: null, newStatus: 'NEW_INQUIRY' } }), 1);
      assert.equal(await tx.counselorInquiryActivity.count({ where: { inquiryId: inquiry.id, action: 'INQUIRY_CREATED' } }), 1);

      await tx.$queryRaw`SELECT set_config('awfishub.counselor_actor_id', ${counselorId!}, true), set_config('awfishub.counselor_reason', '', true)`;
      await tx.studentInquiry.update({ where: { id: inquiry.id }, data: { interestedCourse: 'Updated integration course' } });
      await tx.studentInquiry.update({ where: { id: inquiry.id }, data: { status: 'CONTACTED' } });
      const statusAudit = await tx.counselorInquiryStatusHistory.findFirst({ where: { inquiryId: inquiry.id, previousStatus: 'NEW_INQUIRY', newStatus: 'CONTACTED', actorId: counselorId! } });
      assert.ok(statusAudit, 'status transition must write actor and previous/new state in the same transaction');
      assert.ok(await tx.counselorInquiryActivity.findFirst({ where: { inquiryId: inquiry.id, action: 'INQUIRY_UPDATED' } }));
      const deniedUpdate = async (status: string) => {
        await tx.$executeRawUnsafe('SAVEPOINT counselor_expected_denial');
        await assert.rejects(tx.studentInquiry.update({ where: { id: inquiry.id }, data: { status } }));
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT counselor_expected_denial');
        await tx.$executeRawUnsafe('RELEASE SAVEPOINT counselor_expected_denial');
      };
      await deniedUpdate('ADMITTED');
      await deniedUpdate('CLOSED');
      await tx.$queryRaw`SELECT set_config('awfishub.counselor_actor_id', ${founderId!}, true), set_config('awfishub.counselor_reason', 'Revoke test assignment', true)`;
      await tx.studentInquiry.update({ where: { id: inquiry.id }, data: { assignedCounselorId: null } });
      assert.equal(inquiryAccessDecision(counselorContextResult.ctx, 'counselor.inquiries.view', null), 'not_found', 'revoked Counselor access is denied');
      const revocationAudit = await tx.counselorInquiryAssignmentHistory.findFirst({ where: { inquiryId: inquiry.id, previousCounselorId: counselorId!, newCounselorId: null, actorId: founderId!, reason: 'Revoke test assignment' } });
      assert.ok(revocationAudit, 'assignment revocation is reasoned and audited');
      throw new Rollback();
    }, { timeout: 30_000 }).catch((error: unknown) => { if (!(error instanceof Rollback)) throw error; });
  } finally {
    // The outer transaction rollback is the only fixture cleanup; no persistent rows are deleted.
  }
});
