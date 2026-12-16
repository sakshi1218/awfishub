// Opt-in rollback-only PostgreSQL coverage for CNS-004 through CNS-008.
// Runs only through the local guarded runner as awfishub_t_app for application writes.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { after, test } from 'node:test';
import { performAdmissionConversion } from './counselor-admission-conversion';
import { inquiryAccessDecision } from './counselor-inquiry-domain';
import { loadActorContext } from './authz-core';
import { loadActorData } from './authz-data';

const ownerUrl = process.env.AWFISHUB_COUNSELOR_PG_URL;
const runtimeUrl = process.env.AWFISHUB_COUNSELOR_RUNTIME_URL;
const founderId = process.env.AWFISHUB_COUNSELOR_FOUNDER_ID;
const counselorId = process.env.AWFISHUB_COUNSELOR_EMPLOYEE_ID;
const otherCounselorId = process.env.AWFISHUB_COUNSELOR_OTHER_EMPLOYEE_ID;
const courseId = process.env.AWFISHUB_COUNSELOR_COURSE_ID;
const batchId = process.env.AWFISHUB_COUNSELOR_BATCH_ID;
const skip = ownerUrl && runtimeUrl ? false : 'Local Counselor Batch 2 runner credentials are required';
const owner = ownerUrl ? new PrismaClient({ datasources: { db: { url: ownerUrl } } }) : null;
const runtime = runtimeUrl ? new PrismaClient({ datasources: { db: { url: runtimeUrl } } }) : null;
class Rollback extends Error {}

function assertLocalUrl(value: string, username: string) {
  const u = new URL(value);
  assert.equal(u.hostname, '127.0.0.1'); assert.equal(u.port || '5432', '5432');
  assert.equal(u.pathname, '/awfishub_trainer_batch3_validation_v2');
  assert.equal(decodeURIComponent(u.username), username);
}

after(async () => { await owner?.$disconnect(); await runtime?.$disconnect(); });

test('Counselor Batch 2 PostgreSQL: sessions, follow-ups, admission review and idempotent academic conversion', { skip }, async () => {
  assert.ok(ownerUrl && runtimeUrl && owner && runtime);
  assertLocalUrl(ownerUrl, 'awfishub_dev'); assertLocalUrl(runtimeUrl, 'awfishub_t_app');
  for (const id of [founderId, counselorId, otherCounselorId]) assert.match(id ?? '', /^[0-9a-f-]{36}$/i);
  const history = await owner.$queryRaw<{ count: bigint; batch2: boolean }[]>`
    SELECT count(*) AS count,
      bool_or(migration_name='20261224100000_counselor_batch2_operations' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) AS batch2
    FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
  assert.equal(Number(history[0]?.count), 44); assert.equal(history[0]?.batch2, true);
  const identity = await runtime.$queryRaw<{ db: string; login: string; owner: string }[]>`
    SELECT current_database() AS db,current_user AS login,pg_get_userbyid(d.datdba) AS owner
    FROM pg_database d WHERE d.datname=current_database()`;
  assert.deepEqual(identity[0], { db: 'awfishub_trainer_batch3_validation_v2', login: 'awfishub_t_app', owner: 'awfishub_dev' });
  assert.match(courseId ?? '', /^[0-9a-f-]{36}$/i); assert.match(batchId ?? '', /^[0-9a-f-]{36}$/i);
  const [academic] = await runtime.$queryRaw<{ courseId: string; batchId: string; courseStatus: string; batchStatus: string }[]>`
    SELECT c.id::text AS "courseId",b.id::text AS "batchId",c.status AS "courseStatus",b.status AS "batchStatus" FROM public."Course" c
    JOIN public."TrainingBatch" b ON b."courseId"=c.id
    WHERE c.id=${courseId!}::uuid AND b.id=${batchId!}::uuid AND c.status IN ('PUBLISHED','ACTIVE') AND b.status IN ('PLANNED','ACTIVE')`;
  assert.ok(academic, 'the exact run-scoped academic fixture must be eligible for admission conversion');
  assert.equal(academic.courseId, courseId); assert.equal(academic.batchId, batchId);
  assert.ok(['PUBLISHED','ACTIVE'].includes(academic.courseStatus)); assert.ok(['PLANNED','ACTIVE'].includes(academic.batchStatus));
  const key = randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase();
  const inquiryReference = `INQ-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-${key.slice(0,12)}`;
  const admissionReference = `ADM-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-${key.slice(0,12)}`;
  try {
    await runtime.$transaction(async (tx) => {
      const setActor = async (id: string, reason = '') => { await tx.$queryRaw`SELECT set_config('awfishub.counselor_actor_id',${id},true),set_config('awfishub.counselor_reason',${reason},true)`; };
      await setActor(founderId!);
      const inquiry = await tx.studentInquiry.create({ data: {
        reference: inquiryReference, prospectiveStudentName: `Batch 2 Applicant ${key}`, mobileNumber: '+91 98765 00000', mobileNormalized: '919876500000',
        email: `b2-${key.toLowerCase()}@example.invalid`, emailNormalized: `b2-${key.toLowerCase()}@example.invalid`,
        educationalQualification: 'Undergraduate', interestedCourse: 'Counselor Batch 2 integration', inquirySource: 'Automated integration', createdById: founderId!,
      } });
      await tx.$queryRaw`SELECT set_config('awfishub.counselor_reason','Batch 2 test assignment',true)`;
      await tx.studentInquiry.update({ where: { id: inquiry.id }, data: { assignedCounselorId: counselorId! } });
      const counselorContext = loadActorContext(counselorId!, await loadActorData(tx,counselorId!));
      const otherContext = loadActorContext(otherCounselorId!, await loadActorData(tx,otherCounselorId!));
      const founderContext = loadActorContext(founderId!, await loadActorData(tx,founderId!));
      assert.ok(counselorContext.ok && otherContext.ok && founderContext.ok);
      assert.equal(inquiryAccessDecision(counselorContext.ctx,'counselor.inquiries.view',counselorId!), 'allow');
      assert.equal(inquiryAccessDecision(otherContext.ctx,'counselor.inquiries.view',counselorId!), 'not_found');
      assert.equal(inquiryAccessDecision(founderContext.ctx,'counselor.inquiries.view',counselorId!), 'allow');

      await setActor(counselorId!);
      const startsAt = new Date(Date.now()+3_600_000); const endsAt = new Date(startsAt.getTime()+3_600_000);
      const session = await tx.counselingSession.create({ data: { inquiryId: inquiry.id, responsibleCounselorId: counselorId!, createdById: counselorId!, startsAt, endsAt, interactionMethod: 'ONLINE', notes: 'Synthetic Batch 2 session' } });
      await tx.$executeRawUnsafe('SAVEPOINT counselor_batch2_overlap');
      await assert.rejects(tx.counselingSession.create({ data: { inquiryId: inquiry.id, responsibleCounselorId: counselorId!, createdById: counselorId!, startsAt: new Date(startsAt.getTime()+1), endsAt, interactionMethod: 'PHONE' } }), /overlap|P20|P2010/i);
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT counselor_batch2_overlap'); await tx.$executeRawUnsafe('RELEASE SAVEPOINT counselor_batch2_overlap');
      await tx.counselingSession.update({ where: { id: session.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancellationReason: 'Synthetic session cancellation' } });
      assert.equal(await tx.counselorOperationHistory.count({ where: { entityType: 'SESSION', entityId: session.id } }), 2);

      const followup = await tx.counselorFollowUp.create({ data: { inquiryId: inquiry.id, assignedCounselorId: counselorId!, createdById: counselorId!, dueAt: new Date(Date.now()+86_400_000), interactionMethod: 'EMAIL', purpose: 'Confirm academic documents' } });
      await tx.counselorFollowUp.update({ where: { id: followup.id }, data: { status: 'COMPLETED', completedAt: new Date(), outcome: 'Documents confirmed', nextFollowUpAt: new Date(Date.now()+172_800_000) } });
      assert.equal(await tx.counselorOperationHistory.count({ where: { entityType: 'FOLLOW_UP', entityId: followup.id } }), 2);

      await tx.studentInquiry.update({ where: { id: inquiry.id }, data: { status: 'CONTACTED' } });
      await tx.studentInquiry.update({ where: { id: inquiry.id }, data: { status: 'COUNSELING_SCHEDULED' } });
      await tx.studentInquiry.update({ where: { id: inquiry.id }, data: { status: 'COUNSELED' } });
      await tx.studentInquiry.update({ where: { id: inquiry.id }, data: { status: 'INTERESTED' } });
      const admission = await tx.admissionApplication.create({ data: {
        admissionReference, inquiryId: inquiry.id, studentName: `Batch 2 Applicant ${key}`, email: `b2-${key.toLowerCase()}@example.invalid`, phone: '+91 98765 00000',
        selectedCourseId: academic.courseId, proposedBatchId: academic.batchId, assignedCounselorId: counselorId!, createdById: counselorId!,
      } });
      await tx.admissionApplication.update({ where: { id: admission.id }, data: { status: 'SUBMITTED', submittedAt: new Date() } });
      await tx.studentInquiry.update({ where: { id: inquiry.id }, data: { status: 'ADMISSION_PENDING' } });
      await tx.$executeRawUnsafe('SAVEPOINT counselor_batch2_self_review');
      await assert.rejects(tx.admissionApplication.update({ where: { id: admission.id }, data: { status: 'UNDER_REVIEW' } }));
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT counselor_batch2_self_review'); await tx.$executeRawUnsafe('RELEASE SAVEPOINT counselor_batch2_self_review');

      await setActor(founderId!);
      await tx.admissionApplication.update({ where: { id: admission.id }, data: { status: 'UNDER_REVIEW' } });
      await tx.admissionApplication.update({ where: { id: admission.id }, data: { status: 'APPROVED', reviewReason: 'Verified eligibility and documents', reviewedById: founderId!, decisionAt: new Date() } });
      const first = await performAdmissionConversion(tx,admission.id,founderId!);
      const second = await performAdmissionConversion(tx,admission.id,founderId!);
      assert.equal(first.alreadyConverted,false); assert.equal(second.alreadyConverted,true);
      assert.equal(first.enrollmentId,second.enrollmentId); assert.equal(first.studentId,second.studentId);
      assert.equal((await tx.studentInquiry.findUniqueOrThrow({where:{id:inquiry.id}})).status,'ADMITTED');
      assert.equal(await tx.batchEnrollment.count({where:{id:first.enrollmentId,studentId:first.studentId,batchId:academic.batchId}}),1);
      assert.ok(await tx.counselorAdmissionHistory.findFirst({where:{admissionId:admission.id,action:'ENROLLMENT_CONVERTED'}}));
      await setActor(founderId!,'Batch 2 integration assignment revocation');
      await tx.studentInquiry.update({where:{id:inquiry.id},data:{assignedCounselorId:null}});
      assert.equal(inquiryAccessDecision(counselorContext.ctx,'counselor.inquiries.view',null),'not_found');
      assert.ok(await tx.counselorInquiryAssignmentHistory.findFirst({where:{inquiryId:inquiry.id,previousCounselorId:counselorId!,newCounselorId:null,reason:'Batch 2 integration assignment revocation'}}));
      await setActor(counselorId!);
      await tx.$executeRawUnsafe('SAVEPOINT counselor_batch2_revoked_access');
      await assert.rejects(tx.counselingSession.update({where:{id:session.id},data:{notes:'revoked counselor edit'}}));
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT counselor_batch2_revoked_access'); await tx.$executeRawUnsafe('RELEASE SAVEPOINT counselor_batch2_revoked_access');
      throw new Rollback();
    },{isolationLevel:'Serializable',timeout:45_000}).catch((error: unknown) => { if (!(error instanceof Rollback)) throw error; });
  } finally {
    // All operation records are rolled back together; fixture Employee rows are retired by the guarded runner.
  }
});
