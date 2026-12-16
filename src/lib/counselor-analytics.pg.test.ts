// Run only through the guarded local Counselor runner against the existing 44-migration test database.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { handleCounselorAnalytics } from './counselor-analytics';
import { loadActorData } from './authz-data';
import { loadActorContext } from './authz-core';
import { performAdmissionConversion } from './counselor-admission-conversion';
import {
  counselorAnalyticsCompletedSessionInterval,
  counselorAnalyticsInquiryContact,
  counselorAnalyticsInquiryReference,
  counselorAnalyticsReportDateRange,
} from './counselor-analytics-fixtures';

const ownerUrl = process.env.AWFISHUB_COUNSELOR_PG_URL;
const runtimeUrl = process.env.AWFISHUB_COUNSELOR_RUNTIME_URL;
const founderId = process.env.AWFISHUB_COUNSELOR_FOUNDER_ID;
const counselorId = process.env.AWFISHUB_COUNSELOR_EMPLOYEE_ID;
const otherCounselorId = process.env.AWFISHUB_COUNSELOR_OTHER_EMPLOYEE_ID;
const courseId = process.env.AWFISHUB_COUNSELOR_COURSE_ID;
const batchId = process.env.AWFISHUB_COUNSELOR_BATCH_ID;
const skip = ownerUrl && runtimeUrl ? false : 'Local Counselor analytics runner credentials are required';
const owner = ownerUrl ? new PrismaClient({ datasources: { db: { url: ownerUrl } } }) : null;
const runtime = runtimeUrl ? new PrismaClient({ datasources: { db: { url: runtimeUrl } } }) : null;
class Rollback extends Error {}

function assertLocalUrl(value: string, username: string) {
  const url = new URL(value);
  assert.equal(url.hostname, '127.0.0.1'); assert.equal(url.port || '5432', '5432');
  assert.equal(url.pathname, '/awfishub_trainer_batch3_validation_v2'); assert.equal(decodeURIComponent(url.username), username);
}
after(async () => { await owner?.$disconnect(); await runtime?.$disconnect(); });

test('Counselor analytics PostgreSQL: exact metrics, assignment isolation, Founder org scope, filters and CSV export', { skip }, async () => {
  assert.ok(ownerUrl && runtimeUrl && owner && runtime);
  assertLocalUrl(ownerUrl, 'awfishub_dev'); assertLocalUrl(runtimeUrl, 'awfishub_t_app');
  for (const id of [founderId, counselorId, otherCounselorId, courseId, batchId]) assert.match(id ?? '', /^[0-9a-f-]{36}$/i);
  const migrationState = await owner.$queryRaw<{ applied: bigint; unresolved: bigint }[]>`
    SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS applied,
      count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS unresolved
    FROM public."_prisma_migrations"`;
  assert.equal(Number(migrationState[0]?.applied), 44); assert.equal(Number(migrationState[0]?.unresolved), 0);
  const key = randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase();
  const numericKey = randomUUID().replace(/\D/g, '').padEnd(4, '0');
  const date = new Date(); const day = date.toISOString().slice(0, 10).replaceAll('-', '');
  const { from: reportFrom, to: reportTo } = counselorAnalyticsReportDateRange(date);
  const course = await runtime.course.findUniqueOrThrow({ where: { id: courseId! }, select: { title: true } });
  const reference = (suffix: string) => counselorAnalyticsInquiryReference(day, key.slice(0, 8), suffix);
  try {
    await runtime.$transaction(async (tx) => {
      const actor = async (id: string, reason = '') => { await tx.$queryRaw`SELECT set_config('awfishub.counselor_actor_id',${id},true),set_config('awfishub.counselor_reason',${reason},true)`; };
      await actor(founderId!);
      const addInquiry = async (suffix: string, assignedId: string | null, name: string) => {
        const phoneSuffix = suffix === 'A001' ? '1' : suffix === 'B001' ? '2' : '3';
        const { mobileNumber, mobileNormalized, email, emailNormalized } = counselorAnalyticsInquiryContact(name, key, numericKey, phoneSuffix);
        assert.equal(mobileNormalized, mobileNumber.replace(/\D/g, ''));
        assert.equal(emailNormalized, email.trim().toLowerCase());
        const row = await tx.studentInquiry.create({ data: {
          reference: reference(suffix), prospectiveStudentName: name, mobileNumber,
          mobileNormalized, email, emailNormalized, educationalQualification: 'Undergraduate',
          interestedCourse: course.title, inquirySource: 'CNS-010 analytics integration', createdById: founderId!,
        } });
        if (assignedId) { await actor(founderId!, 'CNS-010 synthetic assignment'); await tx.studentInquiry.update({ where: { id: row.id }, data: { assignedCounselorId: assignedId } }); }
        return row;
      };
      const ownInquiry = await addInquiry('A001', counselorId!, 'CNS Analytics Counselor A');
      const admittedInquiry = await addInquiry('B001', otherCounselorId!, 'CNS Analytics Counselor B');
      await addInquiry('C001', null, 'CNS Analytics Unassigned');

      await actor(counselorId!);
      const { startsAt, endsAt } = counselorAnalyticsCompletedSessionInterval(date);
      const session = await tx.counselingSession.create({ data: { inquiryId: ownInquiry.id, responsibleCounselorId: counselorId!, createdById: counselorId!, startsAt, endsAt, interactionMethod: 'ONLINE', notes: 'Synthetic analytics session' } });
      await tx.counselingSession.update({ where: { id: session.id }, data: { status: 'COMPLETED', outcome: 'Completed synthetic analytics session' } });
      const followUp = await tx.counselorFollowUp.create({ data: { inquiryId: ownInquiry.id, assignedCounselorId: counselorId!, createdById: counselorId!, dueAt: new Date(), interactionMethod: 'PHONE', purpose: 'Synthetic analytics follow-up' } });
      await tx.counselorFollowUp.update({ where: { id: followUp.id }, data: { status: 'COMPLETED', completedAt: new Date(), outcome: 'Synthetic completion' } });

      await actor(otherCounselorId!);
      await tx.studentInquiry.update({ where: { id: admittedInquiry.id }, data: { status: 'CONTACTED' } });
      await tx.studentInquiry.update({ where: { id: admittedInquiry.id }, data: { status: 'COUNSELING_SCHEDULED' } });
      await tx.studentInquiry.update({ where: { id: admittedInquiry.id }, data: { status: 'COUNSELED' } });
      await tx.studentInquiry.update({ where: { id: admittedInquiry.id }, data: { status: 'INTERESTED' } });
      await tx.studentInquiry.update({ where: { id: admittedInquiry.id }, data: { status: 'ADMISSION_PENDING' } });
      const admission = await tx.admissionApplication.create({ data: {
        admissionReference: `ADM-${day}-${key.slice(0, 12)}`, inquiryId: admittedInquiry.id, studentName: 'CNS Analytics Counselor B',
        email: admittedInquiry.email, phone: admittedInquiry.mobileNumber, selectedCourseId: courseId!, proposedBatchId: batchId!,
        assignedCounselorId: otherCounselorId!, createdById: otherCounselorId!,
      } });
      await tx.admissionApplication.update({ where: { id: admission.id }, data: { status: 'SUBMITTED', submittedAt: new Date() } });
      await actor(founderId!);
      await tx.admissionApplication.update({ where: { id: admission.id }, data: { status: 'UNDER_REVIEW' } });
      await tx.admissionApplication.update({ where: { id: admission.id }, data: { status: 'APPROVED', reviewedById: founderId!, reviewReason: 'Synthetic analytics approval', decisionAt: new Date() } });
      await performAdmissionConversion(tx, admission.id, founderId!);

      const contextFor = async (id: string) => {
        const result = loadActorContext(id, await loadActorData(tx, id));
        assert.ok(result.ok, 'synthetic actor must resolve to verified authorization context');
        return result.ctx;
      };
      const ownContext = await contextFor(counselorId!); const otherContext = await contextFor(otherCounselorId!); const founderContext = await contextFor(founderId!);
      const response = async (context: Awaited<ReturnType<typeof contextFor>>, query = '') => {
        const req = new Request(`http://localhost/api/counselor/analytics${query}`);
        return handleCounselorAnalytics(req, { authorize: async () => ({ ok: true as const, ctx: context }), db: tx });
      };
      const own = await (await response(ownContext)).json();
      assert.deepEqual(own.metrics, { inquiries: 1, sessions: 1, followUps: 1, admissions: 0, admissionsFromInquiries: 0, inquiryToAdmissionRate: 0 });
      assert.ok(own.activity.every((item: { person: string }) => item.person !== 'CNS Analytics Counselor B' && item.person !== 'CNS Analytics Unassigned'));
      const other = await (await response(otherContext)).json();
      assert.deepEqual(other.metrics, { inquiries: 1, sessions: 0, followUps: 0, admissions: 1, admissionsFromInquiries: 100, inquiryToAdmissionRate: 100 });
      const founder = await (await response(founderContext)).json();
      assert.deepEqual(founder.metrics, { inquiries: 3, sessions: 1, followUps: 1, admissions: 1, admissionsFromInquiries: 33.3, inquiryToAdmissionRate: 33.3 });
      assert.ok(founder.activity.some((item: { person: string }) => item.person === 'CNS Analytics Unassigned'));
      const filtered = await (await response(ownContext, `?from=${reportFrom}&to=${reportTo}&course=${encodeURIComponent(course.title)}&status=COMPLETED`)).json();
      assert.equal(filtered.metrics.inquiries, 0); assert.equal(filtered.metrics.sessions, 1); assert.equal(filtered.metrics.followUps, 1);
      const csv = await response(ownContext, '?format=csv');
      assert.equal(csv.status, 200); assert.match(csv.headers.get('content-type') ?? '', /text\/csv/);
      assert.match(csv.headers.get('content-disposition') ?? '', /counselor-analytics\.csv/);
      const csvText = await csv.text(); assert.match(csvText, /^"Inquiries","1"$/m); assert.match(csvText, /"CNS Analytics Counselor A"/);
      assert.doesNotMatch(csvText, /CNS Analytics Counselor B|CNS Analytics Unassigned/);
      await actor(founderId!); throw new Rollback();
    }, { isolationLevel: 'Serializable', timeout: 60_000 }).catch((error: unknown) => { if (!(error instanceof Rollback)) throw error; });
  } finally {
    // The complete scenario, conversion and all audit rows roll back in the single fixture transaction.
  }
});
