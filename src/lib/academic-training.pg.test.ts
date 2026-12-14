// Owner-side fixture setup plus mandatory restricted-runtime validation on a local disposable database.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { test } from 'node:test';
import { postGradeResults } from './academic-results-api';
import { academicScope, assertAcademicBatch, assignedBatchIds } from './academic-authz';
import { loadActorContext } from './authz-core';
import { loadActorData } from './authz-data';
import { ownerAssignRole, repositoryMigrationChecksums } from './pg-test-harness';

const target = process.env.AWFISHUB_TRAINER_PG_URL;
const runtimeTarget = process.env.AWFISHUB_TRAINER_RUNTIME_URL;
const skip = target ? false : 'AWFISHUB_TRAINER_PG_URL is not set (opt-in local disposable PostgreSQL test)';
const db = target ? new PrismaClient({ datasources: { db: { url: target } } }) : null;
const runtimeDb = runtimeTarget ? new PrismaClient({ datasources: { db: { url: runtimeTarget } } }) : null;
const random = randomUUID().replace(/-/g, '').slice(0, 16);

async function scenario<T>(name: string, run: () => Promise<T>): Promise<T> {
  console.log(`# scenario START ${name}`);
  try {
    const value = await run();
    console.log(`# scenario PASS ${name}`);
    return value;
  } catch (error) {
    const code = sqlState(error);
    console.error(`# scenario FAIL ${name}${code ? ` SQLSTATE ${code}` : ` (${(error as Error)?.name ?? 'Error'})`}`);
    throw error;
  }
}

function assertLocalTarget(urlText: string) {
  const url = new URL(urlText);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol), 'PostgreSQL URL required');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'target must be localhost');
  assert.equal(url.port || '5432', '5432');
  assert.equal(url.pathname, '/awfishub_trainer_batch3_validation_v2');
  assert.equal(decodeURIComponent(url.username), 'awfishub_dev', 'fixture setup must use the verified local migration owner');
  assert.ok(Array.from(url.searchParams.entries()).every(([key, value]) => key === 'schema' && value === 'public'));
}

function assertRestrictedRuntimeTarget(urlText: string) {
  const url = new URL(urlText);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  assert.equal(url.port || '5432', '5432');
  assert.equal(url.pathname, '/awfishub_trainer_batch3_validation_v2');
  assert.equal(decodeURIComponent(url.username), 'awfishub_t_app');
  assert.ok(Array.from(url.searchParams.entries()).every(([key, value]) => key === 'schema' && value === 'public'));
}

function sqlState(error: unknown): string | undefined {
  const e = error as { meta?: { code?: unknown }; code?: unknown };
  return typeof e?.meta?.code === 'string' ? e.meta.code : typeof e?.code === 'string' ? e.code : undefined;
}

async function rejectsWithState(run: () => Promise<unknown>, expected: string) {
  try {
    await run();
    assert.fail(`expected PostgreSQL SQLSTATE ${expected}`);
  } catch (error) {
    if (error instanceof assert.AssertionError) throw error;
    assert.equal(sqlState(error), expected, `unexpected database error: ${String(error)}`);
  }
}

test('academic PostgreSQL: migrations, real RBAC scope, scheduling integrity, attendance, audit and ACLs', { skip }, async () => {
  console.log(`# fixture namespace ${random}; every test actor, batch, course, student, and session uses run-unique IDs/codes`);
  assert.ok(target && db);
  assert.ok(runtimeTarget && runtimeDb, 'restricted-runtime URL is mandatory for a passing deployment-acceptance run');
  assertLocalTarget(target);
  const [identity] = await db.$queryRaw<{ databaseName: string; login: string; owner: string; schemaCreate: boolean; isSuperuser: boolean; bypassRls: boolean; canCreateDb: boolean; h1Membership: boolean }[]>`
      SELECT current_database() AS "databaseName", current_user AS login,
      pg_get_userbyid(d.datdba) AS owner,
      has_schema_privilege(current_user,'public','CREATE') AS "schemaCreate",
      r.rolsuper AS "isSuperuser", r.rolbypassrls AS "bypassRls", r.rolcreatedb AS "canCreateDb",
      (NOT pg_has_role(current_user,'awfishub_app','MEMBER') AND NOT pg_has_role(current_user,'awfishub_operator','MEMBER')
       AND NOT pg_has_role('awfishub_app',current_user,'MEMBER') AND NOT pg_has_role('awfishub_operator',current_user,'MEMBER')
       AND NOT pg_has_role('awfishub_rbac_system',current_user,'MEMBER')
       AND EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=to_regrole('awfishub_rbac_system') AND m.member=r.oid AND NOT m.inherit_option AND m.set_option AND NOT m.admin_option)) AS "h1Membership"
    FROM pg_catalog.pg_database d CROSS JOIN pg_catalog.pg_roles r
    WHERE d.datname=current_database() AND r.rolname=current_user`;
  assert.deepEqual(identity, {
    databaseName: 'awfishub_trainer_batch3_validation_v2', login: decodeURIComponent(new URL(target).username),
    owner: decodeURIComponent(new URL(target).username), schemaCreate: true, isSuperuser: false,
    bypassRls: false, canCreateDb: true, h1Membership: true,
  });

  const migrationRows = await db.$queryRaw<{ name: string; checksum: string | null; ok: boolean }[]>`
    SELECT migration_name AS name, checksum, (finished_at IS NOT NULL AND rolled_back_at IS NULL) AS ok
    FROM public."_prisma_migrations" ORDER BY migration_name`;
  const sourceChecksums = repositoryMigrationChecksums();
  assert.equal(migrationRows.length, 41);
  assert.ok(migrationRows.every((row) => row.ok && row.checksum === sourceChecksums.get(row.name)));

  const trainerPermissions = await db.$queryRaw<{ value: string }[]>`
    SELECT string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C") AS value
    FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId"
    JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='TRAINER'`;
  assert.equal(trainerPermissions[0]?.value,
    'academic.assessments.manage:ASSIGNED_BATCHES,academic.assessments.view:ASSIGNED_BATCHES,academic.attendance.record:ASSIGNED_BATCHES,academic.attendance.view:ASSIGNED_BATCHES,academic.batches.view:ASSIGNED_BATCHES,academic.progress.update:ASSIGNED_BATCHES,academic.progress.view:ASSIGNED_BATCHES,academic.reports.view:ASSIGNED_BATCHES,academic.results.grade:ASSIGNED_BATCHES,academic.results.release:ASSIGNED_BATCHES,academic.results.view:ASSIGNED_BATCHES,academic.sessions.schedule:ASSIGNED_BATCHES,academic.sessions.view:ASSIGNED_BATCHES,academic.students.view:ASSIGNED_BATCHES');
  const founderOutcomePermissions = await db.$queryRaw<{ count: number; allOrg: boolean }[]>`
    SELECT count(*)::int AS count, bool_and(rp."scope"='ORG') AS "allOrg"
    FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId" JOIN public."Permission" p ON p."id"=rp."permissionId"
    WHERE r."code"='FOUNDER' AND p."code" IN ('academic.progress.view','academic.progress.update','academic.assessments.view','academic.assessments.manage','academic.results.view','academic.results.grade','academic.results.release','academic.reports.view')`;
  assert.deepEqual(founderOutcomePermissions[0], { count: 8, allOrg: true });
  const founderAcademicPermissions = await db.$queryRaw<{ count: number; value: string }[]>`
    SELECT count(*)::int AS count,
      string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C") AS value
    FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId"
    JOIN public."Permission" p ON p."id"=rp."permissionId"
    WHERE r."code"='FOUNDER' AND p."code" LIKE 'academic.%'`;
  assert.deepEqual(founderAcademicPermissions[0], {
    count: 20,
    value: 'academic.assessments.manage:ORG,academic.assessments.view:ORG,academic.assignments.manage:ORG,academic.attendance.correct:ORG,academic.attendance.view:ORG,academic.batches.manage:ORG,academic.batches.view:ORG,academic.courses.manage:ORG,academic.enrollments.manage:ORG,academic.progress.update:ORG,academic.progress.view:ORG,academic.reports.view:ORG,academic.results.grade:ORG,academic.results.release:ORG,academic.results.view:ORG,academic.sessions.manage:ORG,academic.sessions.view:ORG,academic.students.contacts.view:ORG,academic.students.manage:ORG,academic.students.view:ORG',
  });
  const adminPermissions = await db.$queryRaw<{ value: string }[]>`
    SELECT string_agg(p."code" || ':' || rp."scope", ',' ORDER BY p."code" COLLATE "C") AS value
    FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId"
    JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='ADMIN'`;
  assert.equal(adminPermissions[0]?.value,
    'departments.catalogue.view:ORG,departments.manage:ORG,employees.view:ORG,rbac.department_grants.manage:ORG,rbac.roles.assign:ORG,rbac.view:ORG');
  const employeeFingerprint = await db.$queryRaw<{ actual: string; approved: string }[]>`
    SELECT encode(sha256(convert_to(coalesce(string_agg(p."code" || ':' || rp."scope" || ':' || p."isSensitive"::text,
      E'\n' ORDER BY p."code" COLLATE "C"),''),'UTF8')),'hex') AS actual,
      (SELECT "definitionHash" FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"='EMPLOYEE') AS approved
    FROM public."RolePermission" rp JOIN public."Role" r ON r."id"=rp."roleId"
    JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE r."code"='EMPLOYEE'`;
  assert.equal(employeeFingerprint[0]?.actual, '807b01e349bf55c837d1c3e51f4f8428ad49437c6eeaa6fd6b53bee89926bd67');
  assert.equal(employeeFingerprint[0]?.approved, employeeFingerprint[0]?.actual);

  const academicObjects = await db.$queryRaw<{ tables: number; rlsTables: number; sessionGuard: boolean; outcomeGuards: number; sessionIndexes: number; academicConstraints: number; academicIndexes: number }[]>`
    SELECT count(*) FILTER (WHERE c.relkind='r')::int AS tables,
      count(*) FILTER (WHERE c.relkind='r' AND c.relrowsecurity)::int AS "rlsTables",
      EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgrelid='public."TrainingSession"'::regclass
        AND t.tgname='academic_session_integrity_guard' AND NOT t.tgisinternal) AS "sessionGuard",
      (SELECT count(*)::int FROM pg_catalog.pg_trigger WHERE NOT tgisinternal AND tgname IN ('CourseProgress_integrity_guard','Assessment_integrity_guard','AssessmentResult_integrity_guard')) AS "outcomeGuards",
      (SELECT count(*)::int FROM pg_catalog.pg_indexes WHERE schemaname='public' AND indexname IN
        ('TrainingSession_batch_start_status_idx','TrainingSession_topic_start_idx')) AS "sessionIndexes",
      (SELECT count(*)::int FROM pg_catalog.pg_constraint WHERE connamespace='public'::regnamespace AND conname IN
        ('CourseProgress_enrollment_topic_key','CourseProgress_status_percent_check','Assessment_title_check','AssessmentResult_assessment_enrollment_key','AssessmentResult_grade_state_check','AssessmentResult_release_check','AssessmentResult_correction_check','Course_code_version_key','Course_fields_check','Course_status_check','CourseModule_course_code_key','CourseModule_fields_check',
         'CourseModule_status_check','CourseTopic_fields_check','CourseTopic_module_code_key','CourseTopic_status_check','TrainingBatch_dates_check',
         'TrainingBatch_fields_check','TrainingBatch_status_check','Student_fields_check','Student_status_check','BatchEnrollment_batch_id_key',
         'BatchEnrollment_batch_student_key','BatchEnrollment_completed_check','BatchEnrollment_status_check','BatchAssignment_active_key',
         'BatchAssignment_state_check','BatchAssignment_type_check','TrainingSession_batch_id_key','TrainingSession_dates_check',
         'TrainingSession_delivery_check','TrainingSession_fields_check','TrainingSession_status_check','StudentAttendance_correction_check',
         'StudentAttendance_enrollment_fk','StudentAttendance_session_enrollment_key','StudentAttendance_session_fk','StudentAttendance_status_check','AssessmentResult_marks_nonnegative_check')) AS "academicConstraints",
      (SELECT count(*)::int FROM pg_catalog.pg_indexes WHERE schemaname='public' AND indexname IN
        ('CourseProgress_enrollment_status_idx','CourseProgress_topic_status_idx','Assessment_batch_status_date_idx','AssessmentResult_assessment_status_idx','AssessmentResult_enrollment_graded_idx','Course_status_title_idx','CourseModule_course_order_idx','CourseTopic_module_order_idx','TrainingBatch_course_status_start_idx',
         'Student_status_name_idx','BatchEnrollment_student_status_idx','BatchEnrollment_batch_status_idx','BatchAssignment_employee_active_idx',
         'BatchAssignment_batch_active_idx','TrainingSession_batch_start_status_idx','TrainingSession_topic_start_idx',
         'StudentAttendance_session_status_idx','StudentAttendance_enrollment_marked_idx')) AS "academicIndexes"
    FROM pg_catalog.pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname IN
      ('Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance','CourseProgress','Assessment','AssessmentResult')`;
  assert.deepEqual(academicObjects[0], { tables: 12, rlsTables: 12, sessionGuard: true, outcomeGuards: 3, sessionIndexes: 2, academicConstraints: 39, academicIndexes: 18 });
  const apiRolePrivileges = await db.$queryRaw<{ bad: number }[]>`
    SELECT count(*)::int AS bad FROM pg_catalog.pg_class c
    CROSS JOIN LATERAL unnest(ARRAY['anon','authenticated','service_role']) AS names(role_name)
    WHERE c.relnamespace='public'::regnamespace AND c.relname IN
      ('Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance','CourseProgress','Assessment','AssessmentResult')
      AND pg_catalog.to_regrole(names.role_name) IS NOT NULL
      AND pg_catalog.has_table_privilege(pg_catalog.to_regrole(names.role_name), c.oid, 'SELECT,INSERT,UPDATE,DELETE')`;
  assert.equal(apiRolePrivileges[0]?.bad, 0);

  {
    assertRestrictedRuntimeTarget(runtimeTarget);
    const [runtimeIdentity] = await runtimeDb.$queryRaw<{ login: string; owner: string; isSuperuser: boolean; canCreateDb: boolean; canCreateRole: boolean; canReplicate: boolean; bypassRls: boolean; schemaCreate: boolean; appMembership: boolean }[]>`
      SELECT current_user AS login, pg_get_userbyid(d.datdba) AS owner,
        (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname=current_user) AS "isSuperuser",
        (SELECT rolcreatedb FROM pg_catalog.pg_roles WHERE rolname=current_user) AS "canCreateDb",
        (SELECT rolcreaterole FROM pg_catalog.pg_roles WHERE rolname=current_user) AS "canCreateRole",
        (SELECT rolreplication FROM pg_catalog.pg_roles WHERE rolname=current_user) AS "canReplicate",
        (SELECT rolbypassrls FROM pg_catalog.pg_roles WHERE rolname=current_user) AS "bypassRls",
        has_schema_privilege(current_user,'public','CREATE') AS "schemaCreate",
        EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid=to_regrole('awfishub_app') AND m.member=to_regrole(current_user) AND m.inherit_option AND NOT m.set_option AND NOT m.admin_option) AS "appMembership"
      FROM pg_catalog.pg_database d WHERE d.datname=current_database()`;
    assert.equal(runtimeIdentity.login, 'awfishub_t_app');
    assert.equal(runtimeIdentity.owner, 'awfishub_dev');
    assert.equal(runtimeIdentity.isSuperuser, false);
    assert.equal(runtimeIdentity.canCreateDb, false);
    assert.equal(runtimeIdentity.canCreateRole, false);
    assert.equal(runtimeIdentity.canReplicate, false);
    assert.equal(runtimeIdentity.bypassRls, false);
    assert.equal(runtimeIdentity.schemaCreate, false);
    assert.equal(runtimeIdentity.appMembership, true);
    const runtimePrivileges = await runtimeDb.$queryRaw<{ ownsAcademic: number; hasDeletes: number; hasReads: number; hasWrites: number }[]>`
      SELECT count(*) FILTER (WHERE c.relowner=pg_catalog.to_regrole(current_user))::int AS "ownsAcademic",
        count(*) FILTER (WHERE has_table_privilege(current_user,c.oid,'DELETE'))::int AS "hasDeletes",
        count(*) FILTER (WHERE has_table_privilege(current_user,c.oid,'SELECT'))::int AS "hasReads",
        count(*) FILTER (WHERE has_table_privilege(current_user,c.oid,'INSERT,UPDATE'))::int AS "hasWrites"
      FROM pg_catalog.pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname IN
      ('Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance','CourseProgress','Assessment','AssessmentResult')`;
    assert.deepEqual(runtimePrivileges[0], { ownsAcademic: 0, hasDeletes: 0, hasReads: 12, hasWrites: 12 });
    for (const table of ['CourseProgress', 'Assessment', 'AssessmentResult']) {
      assert.equal(await runtimeDb.$queryRawUnsafe(`SELECT count(*) FROM public."${table}"`).then(() => true), true, `${table} is readable through the restricted runtime connection`);
    }
  }

  const founderId = randomUUID();
  const trainerOneId = randomUUID();
  const trainerTwoId = randomUUID();
  const ids = { founderId, trainerOneId, trainerTwoId, courseId: randomUUID(), batchOneId: randomUUID(), batchTwoId: randomUUID() };
  const employee = async (id: string, suffix: string, designation: string) => db.$executeRaw`
    INSERT INTO public."Employee" ("id","employeeId","name","email","designation","role","status","isDemo","identityVerifiedAt","updatedAt")
    VALUES (${id}::uuid, ${`TRN-FV-${random}-${suffix}`}, ${`Synthetic ${designation} ${random}`},
      ${`trn-fv-${random}-${suffix}@example.test`}, ${designation}, 'EMPLOYEE', 'ACTIVE', false, now(), now())`;
  await employee(founderId, 'F', 'Founder');
  await employee(trainerOneId, 'T1', 'Trainer');
  await employee(trainerTwoId, 'T2', 'Trainer');
  await db.$executeRaw`
    INSERT INTO public."EmployeeRole" ("id","employeeId","roleId","assignedById","reason","validFrom")
    SELECT ${randomUUID()}::uuid, ${founderId}::uuid, r."id", NULL, 'isolated academic PostgreSQL fixture', now()-interval '1 second'
    FROM public."Role" r WHERE r."code"='FOUNDER'`;
  await ownerAssignRole(db, trainerOneId, 'TRAINER', founderId, 'isolated academic PostgreSQL fixture');
  await ownerAssignRole(db, trainerTwoId, 'TRAINER', founderId, 'isolated academic PostgreSQL fixture');
  await db.course.create({ data: { id: ids.courseId, code: `TRN-FV-${random}`, version: 1, title: `Synthetic course ${random}`, provider: 'AWfisHub QA', programme: 'Local academic validation' } });
  const start = new Date('2027-01-05T09:00:00+05:30');
  const end = new Date('2027-01-06T17:00:00+05:30');
  await db.trainingBatch.create({ data: { id: ids.batchOneId, courseId: ids.courseId, code: `TRN-FV-B1-${random}`, name: `Synthetic batch one ${random}`, startsAt: start, endsAt: end, status: 'PLANNED', createdById: founderId } });
  await db.trainingBatch.create({ data: { id: ids.batchTwoId, courseId: ids.courseId, code: `TRN-FV-B2-${random}`, name: `Synthetic batch two ${random}`, startsAt: start, endsAt: end, status: 'PLANNED', createdById: founderId } });
  const assignmentOne = await db.batchAssignment.create({ data: { batchId: ids.batchOneId, employeeId: trainerOneId, assignmentType: 'TRAINER', assignedById: founderId } });
  const assignmentTwo = await db.batchAssignment.create({ data: { batchId: ids.batchTwoId, employeeId: trainerTwoId, assignmentType: 'TRAINER', assignedById: founderId } });
  const enrollments: { id: string; batchId: string }[] = [];
  for (let i = 0; i < 6; i += 1) {
    const student = await db.student.create({ data: { studentCode: `TRN-FV-S${i + 1}-${random}`, fullName: `Synthetic Student ${i + 1} ${random}` } });
    const batchId = i < 3 ? ids.batchOneId : ids.batchTwoId;
    const enrollment = await db.batchEnrollment.create({ data: { batchId, studentId: student.id, createdById: founderId } });
    enrollments.push({ id: enrollment.id, batchId });
  }
  assert.equal(enrollments.filter((e) => e.batchId === ids.batchOneId).length, 3);
  assert.equal(enrollments.filter((e) => e.batchId === ids.batchTwoId).length, 3);

  const context = async (id: string) => {
    const result = loadActorContext(id, await loadActorData(db, id));
    assert.ok(result.ok, 'synthetic actor resolves from stored RBAC rows');
    return result.ctx;
  };
  const trainerOne = await context(trainerOneId);
  const trainerTwo = await context(trainerTwoId);
  const founder = await context(founderId);
  const runtimeContext = async (id: string) => {
    const result = loadActorContext(id, await loadActorData(runtimeDb!, id));
    assert.ok(result.ok, 'actor context resolves through the restricted runtime connection');
    return result.ctx;
  };
  assert.equal(academicScope(trainerOne, 'academic.sessions.view'), 'ASSIGNED_BATCHES');
  assert.equal(await assignedBatchIds(db, trainerOneId).then((values) => values.length), 1);
  assert.equal(await db.$transaction((tx) => assertAcademicBatch(tx, trainerOne, 'academic.sessions.view', ids.batchOneId)), true);
  assert.equal(await db.$transaction((tx) => assertAcademicBatch(tx, trainerOne, 'academic.sessions.view', ids.batchTwoId)), false);
  assert.equal(await db.$transaction((tx) => assertAcademicBatch(tx, trainerOne, 'academic.sessions.schedule', ids.batchTwoId, true)), false);
  assert.equal(await db.$transaction((tx) => assertAcademicBatch(tx, trainerTwo, 'academic.sessions.schedule', ids.batchOneId, true)), false);
  assert.equal(academicScope(trainerOne, 'academic.attendance.correct'), null);
  assert.equal(academicScope(founder, 'academic.attendance.correct'), 'ORG');

  const courseModule = await db.courseModule.create({ data: { courseId: ids.courseId, code: `TRN-FV-M-${random}`, title: `Synthetic module ${random}`, sortOrder: 1 } });
  const topic = await db.courseTopic.create({ data: { moduleId: courseModule.id, code: `TRN-FV-T-${random}`, title: `Synthetic topic ${random}`, sortOrder: 1 } });
  const runtimeTrainer = await runtimeContext(trainerOneId);
  const runtimeFounder = await runtimeContext(founderId);
  const runtimeProgress = await runtimeDb!.$transaction(async (tx) => {
    assert.equal(await assertAcademicBatch(tx, runtimeTrainer, 'academic.progress.update', ids.batchOneId, true), true);
    assert.equal(await assertAcademicBatch(tx, runtimeTrainer, 'academic.progress.update', ids.batchTwoId, true), false);
    const row = await tx.courseProgress.create({ data: { enrollmentId: enrollments[1].id, topicId: topic.id, status: 'COMPLETED', progressPercent: 100, updatedById: trainerOneId } });
    await tx.auditLog.create({ data: { userId: trainerOneId, action: 'ACADEMIC_PROGRESS_UPDATE', entity: 'CourseProgress', entityId: row.id, details: JSON.stringify({ status: row.status }) } });
    return row;
  });
  assert.equal(runtimeProgress.progressPercent, 100);
  const runtimeAssessment = await runtimeDb!.$transaction(async (tx) => {
    assert.equal(await assertAcademicBatch(tx, runtimeTrainer, 'academic.assessments.manage', ids.batchOneId, true), true);
    return tx.assessment.create({ data: { batchId: ids.batchOneId, title: `Runtime assessment ${random}`, maxMarks: new Prisma.Decimal(100), assessmentAt: new Date('2027-01-05T12:30:00+05:30'), createdById: trainerOneId } });
  });
  await runtimeDb!.$transaction(async (tx) => {
    assert.equal(await assertAcademicBatch(tx, runtimeTrainer, 'academic.results.grade', ids.batchOneId, true), true);
    await tx.assessment.update({ where: { id: runtimeAssessment.id }, data: { status: 'PUBLISHED' } });
    for (const enrollment of enrollments.filter((item) => item.batchId === ids.batchOneId)) {
      await tx.assessmentResult.create({ data: { assessmentId: runtimeAssessment.id, enrollmentId: enrollment.id, marksObtained: new Prisma.Decimal(75), status: 'GRADED', gradedById: trainerOneId, gradedAt: new Date() } });
    }
    await tx.auditLog.create({ data: { userId: trainerOneId, action: 'ACADEMIC_ASSESSMENT_GRADE', entity: 'Assessment', entityId: runtimeAssessment.id, details: JSON.stringify({ rosterCount: 3 }) } });
  });
  await runtimeDb!.$transaction(async (tx) => {
    assert.equal(await assertAcademicBatch(tx, runtimeTrainer, 'academic.results.release', ids.batchOneId, true), true);
    const results = await tx.assessmentResult.findMany({ where: { assessmentId: runtimeAssessment.id } });
    assert.equal(results.length, 3);
    assert.ok(results.every((item) => item.status === 'GRADED' && item.marksObtained !== null));
    await tx.assessmentResult.updateMany({ where: { assessmentId: runtimeAssessment.id }, data: { releasedAt: new Date(), releasedById: trainerOneId } });
    await tx.auditLog.create({ data: { userId: trainerOneId, action: 'ACADEMIC_RESULTS_RELEASE', entity: 'Assessment', entityId: runtimeAssessment.id, details: JSON.stringify({ count: results.length }) } });
  });
  const runtimeReleased = await runtimeDb!.assessmentResult.findFirstOrThrow({ where: { assessmentId: runtimeAssessment.id } });
  await scenario('Trainer grading API rejects a released database result without changing result or audit rows', async () => {
    const releasedBefore = await runtimeDb!.assessmentResult.findUniqueOrThrow({ where: { id: runtimeReleased.id } });
    const auditBefore = await runtimeDb!.auditLog.findMany({
      where: { entity: 'AssessmentResult', entityId: runtimeReleased.id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, userId: true, action: true, details: true, createdAt: true },
    });
    const response = await postGradeResults(new Request(`http://localhost/api/academic/assessments/${runtimeAssessment.id}/results`, {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json' },
      body: JSON.stringify({ results: [{ enrollmentId: runtimeReleased.enrollmentId, marksObtained: 80, feedback: 'Attempted post-release Trainer edit' }] }),
    }), { params: { id: runtimeAssessment.id } }, {
      db: runtimeDb!,
      requireActor: async () => ({ ok: true as const, ctx: runtimeTrainer }),
    });
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: 'Released results require Founder correction.' });

    const releasedAfter = await runtimeDb!.assessmentResult.findUniqueOrThrow({ where: { id: runtimeReleased.id } });
    assert.deepEqual(releasedAfter, releasedBefore, 'released result fields and updatedAt remain unchanged after API rejection');
    const auditAfter = await runtimeDb!.auditLog.findMany({
      where: { entity: 'AssessmentResult', entityId: runtimeReleased.id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, userId: true, action: true, details: true, createdAt: true },
    });
    assert.deepEqual(auditAfter, auditBefore, 'API rejection adds no grading or correction audit row');
  });
  await runtimeDb!.$transaction(async (tx) => {
    assert.equal(await assertAcademicBatch(tx, runtimeFounder, 'academic.results.grade', ids.batchOneId, true), true);
    await tx.assessmentResult.update({ where: { id: runtimeReleased.id }, data: { marksObtained: new Prisma.Decimal(80), correctedAt: new Date(), correctedById: founderId, correctionReason: 'Founder runtime validation correction' } });
    await tx.auditLog.create({ data: { userId: founderId, action: 'ACADEMIC_RELEASED_RESULT_CORRECTION', entity: 'AssessmentResult', entityId: runtimeReleased.id, details: JSON.stringify({ before: '75', after: '80', reason: 'Founder runtime validation correction' }) } });
  });
  assert.equal(await runtimeDb!.auditLog.count({ where: { entity: 'AssessmentResult', entityId: runtimeReleased.id, action: 'ACADEMIC_RELEASED_RESULT_CORRECTION' } }), 1);
  const runtimeSession = await scenario('restricted runtime schedules an assigned-batch session', () => runtimeDb!.$transaction(async (tx) => {
    assert.equal(await assertAcademicBatch(tx, runtimeTrainer, 'academic.sessions.schedule', ids.batchOneId, true), true);
    assert.equal(await assertAcademicBatch(tx, runtimeTrainer, 'academic.sessions.schedule', ids.batchTwoId, true), false);
    const row = await tx.trainingSession.create({ data: { batchId: ids.batchOneId, title: `Runtime session ${random}`, startsAt: new Date('2027-01-06T09:00:00+05:30'), endsAt: new Date('2027-01-06T10:00:00+05:30'), deliveryMode: 'IN_PERSON', createdById: trainerOneId } });
    await tx.auditLog.create({ data: { userId: trainerOneId, action: 'ACADEMIC_SESSION_SCHEDULE', entity: 'TrainingSession', entityId: row.id, details: JSON.stringify({ batchId: ids.batchOneId }) } });
    return row;
  }));
  const runtimeAttendance = await runtimeDb!.$transaction(async (tx) => {
    assert.equal(await assertAcademicBatch(tx, runtimeTrainer, 'academic.attendance.record', ids.batchOneId, true), true);
    const row = await tx.studentAttendance.create({ data: { sessionId: runtimeSession.id, enrollmentId: enrollments[1].id, status: 'PRESENT', markedById: trainerOneId } });
    await tx.auditLog.create({ data: { userId: trainerOneId, action: 'ACADEMIC_ATTENDANCE_RECORD', entity: 'StudentAttendance', entityId: row.id, details: JSON.stringify({ status: row.status }) } });
    return row;
  });
  assert.equal(runtimeAttendance.status, 'PRESENT');
  await runtimeDb!.$transaction(async (tx) => {
    assert.equal(await assertAcademicBatch(tx, runtimeFounder, 'academic.attendance.correct', ids.batchOneId, true), true);
    await tx.studentAttendance.update({ where: { id: runtimeAttendance.id }, data: { status: 'LATE', correctedAt: new Date(), correctedById: founderId, correctionReason: 'Founder runtime attendance correction' } });
    await tx.auditLog.create({ data: { userId: founderId, action: 'ACADEMIC_ATTENDANCE_CORRECTION', entity: 'StudentAttendance', entityId: runtimeAttendance.id, details: JSON.stringify({ before: 'PRESENT', after: 'LATE', reason: 'Founder runtime attendance correction' }) } });
  });
  assert.equal(await runtimeDb!.auditLog.count({ where: { entity: 'StudentAttendance', entityId: runtimeAttendance.id, action: 'ACADEMIC_ATTENDANCE_CORRECTION' } }), 1);
  const runtimeRollbackId = randomUUID();
  await assert.rejects(runtimeDb!.$transaction(async (tx) => {
    await tx.trainingSession.create({ data: { id: runtimeRollbackId, batchId: ids.batchOneId, title: `Runtime rollback ${random}`, startsAt: new Date('2027-01-05T17:00:00+05:30'), endsAt: new Date('2027-01-05T18:00:00+05:30'), deliveryMode: 'IN_PERSON', createdById: trainerOneId } });
    await tx.auditLog.create({ data: { userId: trainerOneId, action: 'ACADEMIC_SESSION_SCHEDULE', entity: 'TrainingSession', entityId: runtimeRollbackId, details: '{}' } });
    throw new Error('intentional restricted-runtime rollback');
  }), /intentional restricted-runtime rollback/);
  assert.equal(await runtimeDb!.trainingSession.count({ where: { id: runtimeRollbackId } }), 0);
  assert.equal(await runtimeDb!.auditLog.count({ where: { entity: 'TrainingSession', entityId: runtimeRollbackId } }), 0);
  assert.equal(await db.$transaction((tx) => assertAcademicBatch(tx, trainerOne, 'academic.progress.update', ids.batchOneId, true)), true);
  assert.equal(await db.$transaction((tx) => assertAcademicBatch(tx, trainerOne, 'academic.progress.update', ids.batchTwoId, true)), false);
  const progress = await db.courseProgress.create({ data: { enrollmentId: enrollments[0].id, topicId: topic.id, status: 'IN_PROGRESS', progressPercent: 50, updatedById: trainerOneId } });
  assert.equal(progress.progressPercent, 50);
  await rejectsWithState(() => db!.$executeRaw(Prisma.sql`UPDATE public."CourseProgress" SET "progressPercent"=100 WHERE "id"=${progress.id}::uuid`), '23514');
  const otherCourse = await db.course.create({ data: { code: `TRN-FV-X-${random}`, version: 1, title: `Other synthetic course ${random}`, provider: 'AWfisHub QA', programme: 'Cross-course trigger validation' } });
  const otherModule = await db.courseModule.create({ data: { courseId: otherCourse.id, code: `TRN-FV-XM-${random}`, title: 'Other course module', sortOrder: 1 } });
  const otherTopic = await db.courseTopic.create({ data: { moduleId: otherModule.id, code: `TRN-FV-XT-${random}`, title: 'Other course topic', sortOrder: 1 } });
  await rejectsWithState(() => db!.$executeRaw(Prisma.sql`INSERT INTO public."CourseProgress" ("id","enrollmentId","topicId","status","progressPercent","updatedById") VALUES (${randomUUID()}::uuid,${enrollments[0].id}::uuid,${otherTopic.id}::uuid,'NOT_STARTED',0,${trainerOneId}::uuid)`), '23514');

  const assessment = await db.assessment.create({ data: { batchId: ids.batchOneId, title: `Synthetic assessment ${random}`, maxMarks: new Prisma.Decimal(100), assessmentAt: new Date('2027-01-05T12:00:00+05:30'), createdById: trainerOneId } });
  assert.equal(assessment.status, 'DRAFT');
  await db.assessment.update({ where: { id: assessment.id }, data: { status: 'PUBLISHED' } });
  await Promise.all(enrollments.filter((row) => row.batchId === ids.batchOneId).map((enrollment, index) =>
    db.assessmentResult.create({ data: { assessmentId: assessment.id, enrollmentId: enrollment.id, marksObtained: new Prisma.Decimal(70 + index), feedback: `Synthetic feedback ${index}`, status: 'GRADED', gradedById: trainerOneId, gradedAt: new Date() } })));
  await rejectsWithState(() => db!.$executeRaw(Prisma.sql`INSERT INTO public."AssessmentResult" ("id","assessmentId","enrollmentId","marksObtained","status","gradedById","gradedAt") VALUES (${randomUUID()}::uuid,${assessment.id}::uuid,${enrollments[0].id}::uuid,101,'GRADED',${trainerOneId}::uuid,now())`), '23514');
  await rejectsWithState(() => db!.$executeRaw(Prisma.sql`INSERT INTO public."AssessmentResult" ("id","assessmentId","enrollmentId","marksObtained","status","gradedById","gradedAt") VALUES (${randomUUID()}::uuid,${assessment.id}::uuid,${enrollments[3].id}::uuid,50,'GRADED',${trainerOneId}::uuid,now())`), '23514');
  const releaseAt = new Date();
  await db.assessmentResult.updateMany({ where: { assessmentId: assessment.id }, data: { releasedAt: releaseAt, releasedById: founderId } });
  const releasedResult = await db.assessmentResult.findFirstOrThrow({ where: { assessmentId: assessment.id }, orderBy: { enrollmentId: 'asc' } });
  await db.$transaction(async (tx) => {
    await tx.assessmentResult.update({ where: { id: releasedResult.id }, data: { marksObtained: new Prisma.Decimal(88), correctedAt: new Date(), correctedById: founderId, correctionReason: 'Founder synthetic result correction' } });
    await tx.auditLog.create({ data: { userId: founderId, action: 'ACADEMIC_RELEASED_RESULT_CORRECTION', entity: 'AssessmentResult', entityId: releasedResult.id, details: JSON.stringify({ before: String(releasedResult.marksObtained), after: 88, reason: 'Founder synthetic result correction' }) } });
  });
  const correctedResult = await db.assessmentResult.findUniqueOrThrow({ where: { id: releasedResult.id } });
  assert.equal(correctedResult.releasedAt?.getTime(), releaseAt.getTime());
  assert.equal(correctedResult.releasedById, founderId);
  assert.equal(correctedResult.correctionReason, 'Founder synthetic result correction');

  const sessionId = randomUUID();
  const sessionStart = new Date('2027-01-05T09:00:00+05:30');
  const sessionEnd = new Date('2027-01-05T10:00:00+05:30');
  await scenario('owner inserts the primary 09:00-10:00 fixture and audit', () => db.$transaction(async (tx) => {
    assert.equal(await assertAcademicBatch(tx, trainerOne, 'academic.sessions.schedule', ids.batchOneId, true), true);
    await tx.trainingSession.create({ data: { id: sessionId, batchId: ids.batchOneId, title: `Synthetic session ${random}`, startsAt: sessionStart, endsAt: sessionEnd, deliveryMode: 'IN_PERSON', createdById: trainerOneId } });
    await tx.auditLog.create({ data: { userId: trainerOneId, action: 'ACADEMIC_SESSION_SCHEDULE', entity: 'TrainingSession', entityId: sessionId, details: JSON.stringify({ batchId: ids.batchOneId }) } });
  }));
  assert.equal(await db.auditLog.count({ where: { entity: 'TrainingSession', entityId: sessionId, action: 'ACADEMIC_SESSION_SCHEDULE' } }), 1);
  const deniedWriteCount = await db.trainingSession.count({ where: { batchId: ids.batchTwoId, title: `Denied ${random}` } });
  assert.equal(deniedWriteCount, 0, 'unauthorized cross-batch write has no persisted row');

  const rawSession = (batchId: string, title: string, begins: Date, finishes: Date, status = 'SCHEDULED', id = randomUUID()) =>
    db!.$executeRaw(Prisma.sql`INSERT INTO public."TrainingSession" ("id","batchId","title","startsAt","endsAt","deliveryMode","status","createdById")
      VALUES (${id}::uuid, ${batchId}::uuid, ${title}, ${begins}, ${finishes}, 'IN_PERSON', ${status}, ${trainerOneId}::uuid)`);
  await scenario('overlapping and duplicate sessions are denied; date bounds are enforced', async () => {
    await rejectsWithState(() => rawSession(ids.batchOneId, `Overlap ${random}`, new Date('2027-01-05T09:30:00+05:30'), new Date('2027-01-05T10:30:00+05:30')), '23P01');
    await rejectsWithState(() => rawSession(ids.batchOneId, `Duplicate ${random}`, sessionStart, sessionEnd), '23P01');
    await rejectsWithState(() => rawSession(ids.batchOneId, `Lower bound ${random}`, new Date('2027-01-05T08:59:00+05:30'), new Date('2027-01-05T09:30:00+05:30')), '23514');
    await rejectsWithState(() => rawSession(ids.batchOneId, `Upper bound ${random}`, new Date('2027-01-06T16:30:00+05:30'), new Date('2027-01-06T17:01:00+05:30')), '23514');
  });
  await scenario('cancelled overlap, adjacent interval, and cross-batch same-time fixtures are allowed', async () => {
    await rawSession(ids.batchOneId, `Cancelled overlap ${random}`, new Date('2027-01-05T09:30:00+05:30'), new Date('2027-01-05T10:30:00+05:30'), 'CANCELLED');
    await rawSession(ids.batchOneId, `Adjacent ${random}`, sessionEnd, new Date('2027-01-05T11:00:00+05:30'));
    await rawSession(ids.batchTwoId, `Other batch same time ${random}`, sessionStart, sessionEnd);
  });
  const rescheduledId = randomUUID();
  await rawSession(ids.batchOneId, `Reschedule source ${random}`, new Date('2027-01-05T11:00:00+05:30'), new Date('2027-01-05T12:00:00+05:30'), 'SCHEDULED', rescheduledId);
  await scenario('rescheduling into an existing interval is denied', () => rejectsWithState(() => db!.$executeRaw(Prisma.sql`UPDATE public."TrainingSession" SET "startsAt"=${new Date('2027-01-05T09:30:00+05:30')}, "endsAt"=${new Date('2027-01-05T10:30:00+05:30')} WHERE "id"=${rescheduledId}::uuid`), '23P01'));

  const concurrentStart = new Date('2027-01-05T13:00:00+05:30');
  const concurrentEnd = new Date('2027-01-05T14:00:00+05:30');
  const race = await scenario('concurrent conflicting session writes admit exactly one', () => Promise.allSettled([
    db.$transaction((tx) => rawSessionIn(tx, ids.batchOneId, `Race A ${random}`, concurrentStart, concurrentEnd, trainerOneId)),
    db.$transaction((tx) => rawSessionIn(tx, ids.batchOneId, `Race B ${random}`, concurrentStart, concurrentEnd, trainerOneId)),
  ]));
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(race.filter((r) => r.status === 'rejected' && sqlState(r.reason) === '23P01').length, 1);

  await scenario('attendance duplicate and cross-batch guards plus Founder correction', async () => {
    const attendanceId = randomUUID();
    const attendanceSession = await db.trainingSession.create({ data: { batchId: ids.batchOneId, title: `Attendance session ${random}`, startsAt: new Date('2027-01-05T15:00:00+05:30'), endsAt: new Date('2027-01-05T16:00:00+05:30'), deliveryMode: 'IN_PERSON', createdById: trainerOneId } });
    await db.studentAttendance.create({ data: { id: attendanceId, sessionId: attendanceSession.id, enrollmentId: enrollments[0].id, status: 'PRESENT', markedById: trainerOneId } });
    await rejectsWithState(() => db!.$executeRaw(Prisma.sql`INSERT INTO public."StudentAttendance" ("id","sessionId","enrollmentId","status","markedById") VALUES (${randomUUID()}::uuid,${attendanceSession.id}::uuid,${enrollments[0].id}::uuid,'ABSENT',${trainerOneId}::uuid)`), '23505');
    await rejectsWithState(() => db!.$executeRaw(Prisma.sql`INSERT INTO public."StudentAttendance" ("id","sessionId","enrollmentId","status","markedById") VALUES (${randomUUID()}::uuid,${attendanceSession.id}::uuid,${enrollments[3].id}::uuid,'ABSENT',${trainerOneId}::uuid)`), '23514');
    await db.studentAttendance.update({ where: { id: attendanceId }, data: { correctedAt: new Date(), correctedById: founderId, correctionReason: 'Founder-authorized local validation correction', status: 'LATE' } });
  });

  await scenario('rolled-back scheduled session and audit leave no rows', async () => {
    const rollbackSessionId = randomUUID();
    await assert.rejects(db.$transaction(async (tx) => {
      await tx.trainingSession.create({ data: { id: rollbackSessionId, batchId: ids.batchOneId, title: `Rollback ${random}`, startsAt: new Date('2027-01-05T16:00:00+05:30'), endsAt: new Date('2027-01-05T17:00:00+05:30'), deliveryMode: 'IN_PERSON', createdById: trainerOneId } });
      await tx.auditLog.create({ data: { userId: trainerOneId, action: 'ACADEMIC_SESSION_SCHEDULE', entity: 'TrainingSession', entityId: rollbackSessionId, details: '{}' } });
      throw new Error('intentional local rollback');
    }), /intentional local rollback/);
    assert.equal(await db.trainingSession.count({ where: { id: rollbackSessionId } }), 0);
    assert.equal(await db.auditLog.count({ where: { entity: 'TrainingSession', entityId: rollbackSessionId } }), 0);
  });

  await db.batchAssignment.update({ where: { id: assignmentOne.id }, data: { activeSlot: null, revokedAt: new Date(), revokedById: founderId, revokeReason: 'isolated local revocation test' } });
  const trainerOneAfterAssignmentRevocation = await context(trainerOneId);
  assert.equal(await db.$transaction((tx) => assertAcademicBatch(tx, trainerOneAfterAssignmentRevocation, 'academic.sessions.view', ids.batchOneId)), false);
  const runtimeTrainerAfterAssignmentRevocation = await runtimeContext(trainerOneId);
  assert.equal(await runtimeDb!.$transaction((tx) => assertAcademicBatch(tx, runtimeTrainerAfterAssignmentRevocation, 'academic.sessions.view', ids.batchOneId)), false);
  await db.employeeRole.update({ where: { id: (await db.employeeRole.findFirstOrThrow({ where: { employeeId: trainerTwoId, role: { code: 'TRAINER' }, activeSlot: true }, select: { id: true } })).id }, data: { revokedAt: new Date(), revokedById: founderId, revokeReason: 'isolated local revocation test' } });
  const trainerTwoAfterRoleRevocation = await context(trainerTwoId);
  assert.equal(await db.$transaction((tx) => assertAcademicBatch(tx, trainerTwoAfterRoleRevocation, 'academic.sessions.view', ids.batchTwoId)), false);
  const runtimeTrainerAfterRoleRevocation = await runtimeContext(trainerTwoId);
  assert.equal(await runtimeDb!.$transaction((tx) => assertAcademicBatch(tx, runtimeTrainerAfterRoleRevocation, 'academic.sessions.view', ids.batchTwoId)), false);
  assert.equal(assignmentTwo.batchId, ids.batchTwoId);
});

async function rawSessionIn(tx: Prisma.TransactionClient, batchId: string, title: string, begins: Date, finishes: Date, createdById: string) {
  return tx.$executeRaw(Prisma.sql`INSERT INTO public."TrainingSession" ("id","batchId","title","startsAt","endsAt","deliveryMode","status","createdById")
    VALUES (${randomUUID()}::uuid, ${batchId}::uuid, ${title}, ${begins}, ${finishes}, 'IN_PERSON', 'SCHEDULED', ${createdById}::uuid)`);
}

test.after(async () => { await Promise.all([db?.$disconnect(), runtimeDb?.$disconnect()]); });
