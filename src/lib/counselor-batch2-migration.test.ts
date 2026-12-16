import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

let root=__dirname;
while(!existsSync(path.join(root,'prisma/schema.prisma'))&&path.dirname(root)!==root)root=path.dirname(root);
assert.ok(existsSync(path.join(root,'prisma/schema.prisma')),'repository root must be located for migration assertions');
const migration=readFileSync(path.join(root,'prisma/migrations/20261224100000_counselor_batch2_operations/migration.sql'),'utf8');
const schema=readFileSync(path.join(root,'prisma/schema.prisma'),'utf8');

test('CNS-004/005 migration creates scoped session and follow-up records with append-only audit',()=>{
 for(const table of ['CounselingSession','CounselorFollowUp','CounselorOperationHistory']){
  assert.match(migration,new RegExp(`CREATE TABLE public\\."${table}"`));
  assert.match(migration,new RegExp(`ALTER TABLE public\\."${table}" ENABLE ROW LEVEL SECURITY`));
  assert.match(schema,new RegExp(`model ${table} \\{`));
 }
 assert.match(migration,/Counseling sessions for this Counselor cannot overlap/);
 assert.match(migration,/Counselor operation history is append-only/);
 assert.match(migration,/counselor_inquiry_assert_actor\(\)/);
 assert.match(migration,/Follow-up rescheduling requires a reason/);
 assert.match(migration,/current_setting\('awfishub\.counselor_reason',true\)/);
 const followup=migration.split('CREATE FUNCTION public.counselor_batch2_followup_guard()')[1]?.split('CREATE FUNCTION public.counselor_batch2_operation_history()')[0] ?? '';
 assert.doesNotMatch(followup,/selectedCourseId|proposedBatchId/,'follow-up trigger must not reference admission-only fields');
 assert.match(followup,/current_assignee IS NULL/,'revoked assignment must block follow-up writes');
});

test('CNS-006/007 protect approval, identity resolution, duplicate applications, and controlled ADMITTED conversion',()=>{
 assert.match(migration,/CounselorAdmissionHistory/);
 assert.match(migration,/AdmissionApplication_one_active_per_inquiry/);
 assert.match(migration,/independent reviewer and reason/);
 assert.match(migration,/Only a completed Founder-approved enrollment conversion may admit an inquiry/);
 assert.match(migration,/counselor_admission_conversion_id/);
 assert.match(migration,/Admission decision evidence is immutable/);
 assert.match(migration,/Submitted admission identity and academic selection are immutable until rejection/);
 assert.match(migration,/Admission assignment must follow the current inquiry assignment/);
 assert.match(migration,/e\."studentId"=NEW\."studentId" AND e\."batchId"=NEW\."proposedBatchId"/);
 assert.match(migration,/Admission course and proposed academic batch are incompatible/);
 assert.match(migration,/IF TG_OP='UPDATE' THEN[\s\S]*IF NEW\."conversionStatus" IS DISTINCT FROM OLD\./,'conversion guard must not read OLD on INSERT');
 assert.match(schema,/enrollmentId\s+String\?\s+@unique/);
});

test('CNS-008 keeps trigger functions invoker-only, search-path pinned, and PUBLIC execution revoked',()=>{
 assert.match(migration,/search_path=pg_catalog,public,pg_temp/);
 assert.match(migration,/REVOKE ALL ON FUNCTION %s FROM PUBLIC/);
 assert.match(migration,/Batch 2 trigger function PUBLIC EXECUTE self-check failed/);
 assert.doesNotMatch(migration,/SECURITY DEFINER|TO PUBLIC/);
 assert.match(migration,/GRANT SELECT,INSERT,UPDATE ON public\."CounselingSession",public\."CounselorFollowUp",public\."AdmissionApplication" TO awfishub_app/);
 assert.match(migration,/GRANT SELECT,INSERT ON public\."CounselorOperationHistory",public\."CounselorAdmissionHistory" TO awfishub_app/);
});

test('admission identity checks are attached only to AdmissionApplication',()=>{
 const followup=migration.split('CREATE TABLE public."CounselorFollowUp" (')[1]?.split('CREATE TABLE public."CounselorOperationHistory" (')[0] ?? '';
 const admission=migration.split('CREATE TABLE public."AdmissionApplication" (')[1]?.split('CREATE TABLE public."CounselorAdmissionHistory" (')[0] ?? '';
 assert.doesNotMatch(followup,/AdmissionApplication_(?:email|phone|notes_identity)_check|"email"|"phone"|"studentName"/,
  'follow-up table cannot define admission-only constraints or reference absent columns');
 assert.match(admission,/CONSTRAINT "AdmissionApplication_email_check" CHECK \("email"/);
 assert.match(admission,/CONSTRAINT "AdmissionApplication_phone_check" CHECK \(length\(regexp_replace\("phone"/);
 assert.match(admission,/CONSTRAINT "AdmissionApplication_notes_identity_check" CHECK \(length\("studentName"\)<=200\)/);
});
