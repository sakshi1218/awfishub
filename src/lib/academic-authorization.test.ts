// Run: node --import tsx --test src/lib/academic-authorization.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { academicScope, indiaDayBounds, narrowAcademicBatchIds } from './academic-authz';
import { loadActorContext, type RawActorData } from './authz-core';

const id = '11111111-1111-4111-8111-111111111111';
const ROOT = process.env.AWFISHUB_TEST_ROOT ?? path.resolve(__dirname, '..', '..');
const source = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

function actor(roles: string[], holdings: { permission: string; scope: string; sourceCode: string }[]) {
  const data: RawActorData = {
    actor: { id, status: 'ACTIVE', isDemo: false, identityVerified: true },
    roles: roles.map((code) => ({ code, isProtected: code === 'FOUNDER' })), bundles: [], departmentGrants: [],
    holdings: holdings.map((h) => ({ source: 'role', sourceCode: h.sourceCode, permission: h.permission, scope: h.scope, isSensitive: false })),
    relations: { directReportIds: [], reportingTreeIds: [] },
  };
  const result = loadActorContext(id, data);
  assert.ok(result.ok);
  return result.ctx;
}

test('academic authorization recognizes explicit Trainer batch scopes and Founder organization scopes only', () => {
  const trainer = actor(['TRAINER'], [
    { permission: 'academic.batches.view', scope: 'ASSIGNED_BATCHES', sourceCode: 'TRAINER' },
    { permission: 'academic.sessions.schedule', scope: 'ASSIGNED_BATCHES', sourceCode: 'TRAINER' },
  ]);
  assert.equal(academicScope(trainer, 'academic.batches.view'), 'ASSIGNED_BATCHES');
  assert.equal(academicScope(trainer, 'academic.sessions.schedule'), 'ASSIGNED_BATCHES');
  assert.equal(academicScope(trainer, 'academic.students.manage'), null);
  const designationOnly = actor(['EMPLOYEE'], [{ permission: 'academic.batches.view', scope: 'OWN', sourceCode: 'EMPLOYEE' }]);
  assert.equal(academicScope(designationOnly, 'academic.batches.view'), null);
  const founder = actor(['FOUNDER'], [{ permission: 'academic.sessions.manage', scope: 'ORG', sourceCode: 'FOUNDER' }]);
  assert.equal(academicScope(founder, 'academic.sessions.manage'), 'ORG');
});

test('academic requested-batch filters only narrow the server-authorized assignment set', () => {
  assert.deepEqual(narrowAcademicBatchIds(['batch-a', 'batch-b', 'batch-a'], null), ['batch-a', 'batch-b']);
  assert.deepEqual(narrowAcademicBatchIds(['batch-a', 'batch-b'], 'batch-b'), ['batch-b']);
  assert.deepEqual(narrowAcademicBatchIds(['batch-a'], 'batch-other'), []);
});

test('India day boundaries use Asia/Kolkata even when the host runs in another timezone', () => {
  const { start, end } = indiaDayBounds(new Date('2026-12-14T18:45:00.000Z'));
  assert.equal(start.toISOString(), '2026-12-14T18:30:00.000Z');
  assert.equal(end.toISOString(), '2026-12-15T18:30:00.000Z');
});

test('academic foundation migrations contain restrictive integrity, Data API revokes, and scoped permissions', () => {
  const migrations = [
    'prisma/migrations/20261221100000_academic_rbac_contract/migration.sql',
    'prisma/migrations/20261221110000_academic_foundation/migration.sql',
    'prisma/migrations/20261221120000_academic_sessions_attendance/migration.sql',
    'prisma/migrations/20261221130000_academic_session_integrity/migration.sql',
  ].map(source).join('\n');
  for (const token of ['ASSIGNED_BATCHES', 'academic.sessions.schedule', 'academic.attendance.correct', 'ON DELETE RESTRICT', 'ENABLE ROW LEVEL SECURITY', 'academic_batch_assignment_guard', 'academic_course_freeze_guard', 'academic_session_topic_guard', 'academic_attendance_batch_guard']) {
    assert.ok(migrations.includes(token), `migration must include ${token}`);
  }
  assert.match(migrations, /REVOKE ALL ON TABLE public\."TrainingSession", public\."StudentAttendance" FROM PUBLIC/);
  assert.doesNotMatch(migrations, /CREATE TABLE public\."(CourseProgress|Assessment|AssessmentResult)"/);
});

test('Batch 3 migration adds the exact fourteen-permission Trainer scope and protected Founder outcome scope', () => {
  const migration = source('prisma/migrations/20261222100000_trainer_batch3_academic_outcomes/migration.sql');
  for (const code of ['academic.progress.view', 'academic.progress.update', 'academic.assessments.view', 'academic.assessments.manage', 'academic.results.view', 'academic.results.grade', 'academic.results.release', 'academic.reports.view']) assert.ok(migration.includes(code));
  assert.match(migration, /CREATE TABLE public\."CourseProgress"/);
  assert.match(migration, /CREATE TABLE public\."Assessment"/);
  assert.match(migration, /CREATE TABLE public\."AssessmentResult"/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL ON public\."CourseProgress",public\."Assessment",public\."AssessmentResult" FROM PUBLIC/);
  assert.match(migration, /'academic\.reports\.view'\]\) THEN RETURN NEW/);
  assert.doesNotMatch(migration, /FOR SHARE OF[^;]*"Role"/);
});

test('session integrity migration serializes writes by batch and protects date bounds and overlap', () => {
  const migration = source('prisma/migrations/20261221130000_academic_session_integrity/migration.sql');
  assert.match(migration, /SELECT b\."startsAt", b\."endsAt"[\s\S]*?WHERE b\."id"=NEW\."batchId" FOR UPDATE/);
  assert.match(migration, /NEW\."startsAt" < batch_start OR NEW\."endsAt" > batch_end/);
  assert.match(migration, /s\."batchId"=NEW\."batchId"[\s\S]*?s\."status" <> 'CANCELLED'[\s\S]*?s\."startsAt" < NEW\."endsAt"[\s\S]*?s\."endsAt" > NEW\."startsAt"/);
  assert.match(migration, /TG_OP <> 'UPDATE' OR s\."id" <> OLD\."id"/);
  assert.match(migration, /BEFORE INSERT OR UPDATE OF "batchId", "startsAt", "endsAt", "status"/);
  assert.match(migration, /REVOKE ALL ON TABLE public\.%I FROM service_role/);
  assert.match(migration, /BEGIN;\s*CREATE FUNCTION[\s\S]*COMMIT;\s*$/);
});

test('session writes precheck date bounds and same-batch overlap; editing existing sessions remains Founder-only', () => {
  const create = source('src/app/api/academic/sessions/route.ts');
  assert.match(create, /startsAt < batch\.startsAt \|\| endsAt > batch\.endsAt/);
  assert.match(create, /batchId, status: \{ not: 'CANCELLED' \}, startsAt: \{ lt: endsAt \}, endsAt: \{ gt: startsAt \}/);
  assert.match(create, /assertAcademicBatch\(tx, auth\.ctx[\s\S]*?true\)/);
  const update = source('src/app/api/academic/sessions/[id]/route.ts');
  assert.match(update, /auth\.ctx\.isFounder \|\| !hasAcademicOrg\(auth\.ctx, 'academic\.sessions\.manage'\)/);
  assert.match(update, /nextStart < batch\.startsAt \|\| nextEnd > batch\.endsAt/);
  assert.match(update, /id: \{ not: current\.id \}, batchId: current\.batchId, status: \{ not: 'CANCELLED' \}/);
  assert.match(update, /ACADEMIC_SESSION_RESCHEDULE/);
});

test('academic API paths enforce scope, minimal student fields, creator identity, and transactional audit writes', () => {
  const students = source('src/app/api/academic/students/route.ts');
  const studentSelect = /student:\s*\{\s*select:\s*\{([^}]+)\}/.exec(students);
  assert.ok(studentSelect, 'directory has a student-specific allowlist');
  assert.match(studentSelect[1], /studentCode: true, fullName: true, status: true/);
  assert.doesNotMatch(studentSelect[1], /email|phone/);
  const sessions = source('src/app/api/academic/sessions/route.ts');
  assert.match(sessions, /academic\.sessions\.schedule/);
  assert.match(sessions, /assertAcademicBatch\(tx, auth\.ctx/);
  assert.match(sessions, /createdById: auth\.ctx\.actorId/);
  assert.match(sessions, /tx\.auditLog\.create/);
  const attendance = source('src/app/api/academic/attendance/route.ts');
  assert.match(attendance, /new Set\(rosterIds\)/);
  assert.match(attendance, /Previously recorded attendance cannot be overwritten/);
  assert.match(attendance, /tx\.auditLog\.create/);
  const correction = source('src/app/api/academic/attendance/[id]/correction/route.ts');
  assert.match(correction, /auth\.ctx\.isFounder/);
  assert.match(correction, /previousStatus: previous\.status, newStatus: status, reason/);
});

test('Batch 3 APIs keep assigned-batch filters, releases and Founder corrections fail-closed', () => {
  const assessments = source('src/app/api/academic/assessments/route.ts');
  assert.match(assessments, /narrowAcademicBatchIds\(ids,requested\)/);
  assert.match(assessments, /assertAcademicBatch\(tx,auth\.ctx,'academic\.assessments\.manage'/);
  const lifecycle = source('src/app/api/academic/assessments/[id]/route.ts');
  assert.match(lifecycle, /isValidAssessmentTransition/);
  assert.match(lifecycle, /Only draft assessments can be edited/);
  const results = source('src/app/api/academic/assessments/[id]/results/route.ts');
  assert.match(results, /assessment\.batch\.enrollments\.map/);
  const gradeApi = source('src/lib/academic-results-api.ts');
  assert.match(gradeApi, /assessment\.status !== 'PUBLISHED'/);
  assert.match(gradeApi, /assertResultNotReleased\(old\?\.releasedAt \?\? null\)/);
  assert.match(gradeApi, /isolationLevel: 'Serializable'/);
  assert.match(results, /return postGradeResults\(request, context\)/);
  const release = source('src/app/api/academic/assessments/[id]/release/route.ts');
  assert.match(release, /assessmentReadyForRelease/);
  assert.match(release, /enrollment:\s*\{\s*status:\s*'ENROLLED'/);
  const resultCorrection = source('src/app/api/academic/assessments/[id]/results/correction/route.ts');
  assert.match(resultCorrection, /auth\.ctx\.isFounder/);
  assert.match(resultCorrection, /reason\.trim\(\)\.length < 5/);
  assert.match(resultCorrection, /ACADEMIC_RELEASED_RESULT_CORRECTION/);
  assert.match(resultCorrection, /releasedAt: result\.releasedAt, releasedById: result\.releasedById/);
  assert.match(resultCorrection, /isolationLevel: 'Serializable'/);
  const progressCorrection = source('src/app/api/academic/progress/correction/route.ts');
  assert.match(progressCorrection, /auth\.ctx\.isFounder/);
  assert.match(progressCorrection, /ACADEMIC_PROGRESS_CORRECTION/);
  assert.match(source('src/app/api/academic/progress/route.ts'), /Founder progress changes must use the reasoned correction workflow/);
  const reports = source('src/app/api/academic/reports/route.ts');
  assert.match(reports, /narrowAcademicBatchIds\(ids, requested\)/);
  assert.doesNotMatch(reports, /email|phone/);
});

test('Migration 41 deployment verifier checks outcome policies separately from all academic policies', () => {
  const deploy = source('scripts/qa/deploy-trainer-batch3.ps1');
  assert.match(deploy, /\$policies = \[int\].*tablename IN \('CourseProgress','Assessment','AssessmentResult'\).*\n\s*if \(\$policies -ne 3\)/);
  assert.match(deploy, /\$allAcademicPolicies = \[int\].*'Course','CourseModule'.*'CourseProgress','Assessment','AssessmentResult'.*\n\s*if \(\$allAcademicPolicies -ne 12\)/);
});

test('Trainer write authorization locks only rows the restricted runtime can update', () => {
  const authz = source('src/lib/academic-authz.ts');
  assert.match(authz, /FOR SHARE OF er, e/);
  assert.doesNotMatch(authz, /FOR SHARE OF er, r, e/);
  assert.match(authz, /FOR SHARE`\)/);
  const sessions = source('src/app/api/academic/sessions/route.ts');
  const attendance = source('src/app/api/academic/attendance/route.ts');
  assert.match(sessions, /assertAcademicBatch\(tx, auth\.ctx,[\s\S]*?true\)/);
  assert.match(attendance, /assertAcademicBatch\(tx, auth\.ctx,[\s\S]*?true\)/);
});
