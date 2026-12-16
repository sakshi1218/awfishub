/** Run-scoped synthetic identities for the local Counselor Batch 1 PostgreSQL suite. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { assertFixturesClean, ownerAssignRole, PgFixtureLedger } from '../../src/lib/pg-test-harness';

const databaseUrl = process.env.AWFISHUB_COUNSELOR_PG_URL;
if (!databaseUrl) throw new Error('Owner database URL is required.');
const target = new URL(databaseUrl);
assert.equal(target.hostname, '127.0.0.1');
assert.equal(target.port || '5432', '5432');
assert.equal(target.pathname, '/awfishub_trainer_batch3_validation_v2');
assert.equal(decodeURIComponent(target.username), 'awfishub_dev');

const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const suite = process.env.AWFISHUB_COUNSELOR_FIXTURE_SUITE ?? 'counselor-b1';
assert.match(suite, /^counselor-b[12]$/, 'fixture suite must be an approved Counselor Batch 1 or Batch 2 namespace');

function sanitizeDiagnostic(value: string): string {
  return value
    .replace(/(postgres(?:ql)?:\/\/)[^\s/@]+:[^\s/@]+@/gi, '$1<credentials-redacted>@')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '<email>')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, 600);
}

function describeFailure(error: unknown, step: string): Error {
  const e = error as { code?: unknown; meta?: { code?: unknown; message?: unknown }; message?: unknown; name?: unknown } | null;
  const prismaCode = typeof e?.code === 'string' ? e.code : 'Error';
  const messageState = typeof e?.meta?.message === 'string' ? e.meta.message.match(/(?:SQLSTATE|Code):?\s*([0-9A-Z]{5})/i)?.[1] : undefined;
  const sqlState = typeof e?.meta?.code === 'string' ? e.meta.code : messageState;
  const dbMessage = typeof e?.meta?.message === 'string' ? e.meta.message : undefined;
  const rawMessage = dbMessage ?? (typeof e?.message === 'string' ? e.message : 'No database diagnostic was returned.');
  const diagnostic = sanitizeDiagnostic(rawMessage);
  return new Error(`fixture step "${step}" failed (${prismaCode}${sqlState ? ` / SQLSTATE ${sqlState}` : ''}): ${diagnostic}`);
}

async function verifyOwnerTarget(): Promise<void> {
  const [identity] = await db.$queryRaw<{ databaseName: string; login: string; owner: string }[]>`
    SELECT current_database() AS "databaseName", current_user AS login,
      pg_get_userbyid(d.datdba) AS owner
    FROM pg_catalog.pg_database d WHERE d.datname=current_database()`;
  assert.equal(identity?.databaseName, 'awfishub_trainer_batch3_validation_v2');
  assert.equal(identity?.login, 'awfishub_dev');
  assert.equal(identity?.owner, 'awfishub_dev');
}

async function createEmployee(ledger: PgFixtureLedger, designation: string): Promise<string> {
  const id = ledger.trackEmployee(randomUUID());
  const code = ledger.code('CNS-B1-');
  const suffix = code.replace(/[^a-z0-9]/gi, '').toLowerCase();
  await db.$executeRaw`
    INSERT INTO public."Employee" ("id", "employeeId", "name", "email", "designation", "role", "status", "isDemo", "identityVerifiedAt", "updatedAt")
    VALUES (${id}::uuid, ${code}, ${`Synthetic ${designation} ${suffix}`}, ${`cns-${suffix}@example.test`}, ${designation}, 'EMPLOYEE', 'ACTIVE', false, now(), now())`;
  return id;
}

async function retireAcademicFixture(fixture: { courseId: string; batchId: string; courseCode: string; batchCode: string }): Promise<void> {
  await db.trainingBatch.deleteMany({ where: { id: fixture.batchId, code: fixture.batchCode, courseId: fixture.courseId, status: 'PLANNED' } });
  const batch = await db.trainingBatch.findUnique({ where: { id: fixture.batchId }, select: { id: true, code: true, courseId: true } });
  if (batch) throw new Error('run-specific academic batch remains after cleanup; refusing to alter other records');
  const course = await db.course.findUnique({ where: { id: fixture.courseId }, select: { id: true, code: true, status: true } });
  if (course && course.code !== fixture.courseCode) throw new Error('academic fixture ID no longer matches its run-specific course code');
  if (course && course.status !== 'ARCHIVED') {
    await db.course.updateMany({ where: { id: fixture.courseId, code: fixture.courseCode, status: 'ACTIVE' }, data: { status: 'ARCHIVED' } });
  }
  const verified = await db.course.findUnique({ where: { id: fixture.courseId }, select: { id: true, code: true, status: true } });
  if (verified && (verified.code !== fixture.courseCode || verified.status !== 'ARCHIVED')) throw new Error('run-specific academic course was not verified in the ARCHIVED lifecycle state');
}

async function provision(): Promise<void> {
  const ledger = new PgFixtureLedger(suite);
  let academicFixture: { courseId: string; batchId: string; courseCode: string; batchCode: string } | undefined;
  let currentStep = 'verify exact owner database identity';
  try {
    await verifyOwnerTarget();
    currentStep = `insert synthetic ${suite} Founder employee`;
    const founderId = await createEmployee(ledger, 'Founder');
    currentStep = 'assign protected FOUNDER role to synthetic Founder';
    await db.$executeRaw`
      INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
      SELECT ${randomUUID()}::uuid, ${founderId}::uuid, r."id", NULL, ${`${suite} local integration fixture`}, now()
      FROM public."Role" r WHERE r."code"='FOUNDER' AND r."isActive"`;
    currentStep = 'insert first synthetic Counselor employee';
    const counselorId = await createEmployee(ledger, 'Counselor');
    currentStep = 'insert second synthetic Counselor employee';
    const otherCounselorId = await createEmployee(ledger, 'Counselor');
    if (suite === 'counselor-b2') {
      currentStep = 'create run-unique eligible academic Course and TrainingBatch';
      const runKey = randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase();
      const courseCode = `CNS-B2-${runKey}`;
      const batchCode = `CNS-B2-B-${runKey}`;
      academicFixture = { courseId: randomUUID(), batchId: randomUUID(), courseCode, batchCode };
      const course = await db.course.create({ data: {
        id: academicFixture.courseId, code: courseCode, version: 1, title: `Synthetic Counselor Batch 2 ${runKey}`,
        provider: 'AWfisHub QA', programme: 'Counselor Batch 2 integration', status: 'ACTIVE',
      }, select: { id: true, status: true } });
      const startsAt = new Date(Date.now() + 7 * 86_400_000);
      const batch = await db.trainingBatch.create({ data: {
        id: academicFixture.batchId, courseId: course.id, code: batchCode, name: `Synthetic Counselor Batch 2 ${runKey}`,
        startsAt, endsAt: new Date(startsAt.getTime() + 86_400_000), status: 'PLANNED', createdById: founderId,
      }, select: { id: true, courseId: true, status: true } });
      assert.equal(course.status, 'ACTIVE');
      assert.equal(batch.courseId, course.id);
      assert.equal(batch.status, 'PLANNED');
      assert.equal(course.id, academicFixture.courseId); assert.equal(batch.id, academicFixture.batchId);
    }
    currentStep = 'assign COUNSELOR role through the owner fixture utility';
    await ownerAssignRole(db, counselorId, 'COUNSELOR', founderId, `${suite} local integration fixture`);
    currentStep = 'assign COUNSELOR role to the second synthetic Counselor';
    await ownerAssignRole(db, otherCounselorId, 'COUNSELOR', founderId, `${suite} local integration fixture`);

    currentStep = 'verify active status, identity verification, and all three role assignments';
    const [state] = await db.$queryRaw<{ founder: number; counselors: number }[]>`
      SELECT
        (SELECT count(*)::int FROM public."Employee" e
          JOIN public."EmployeeRole" er ON er."employeeId"=e."id"
          JOIN public."Role" r ON r."id"=er."roleId"
          WHERE e."id"=${founderId}::uuid AND e."status"='ACTIVE' AND NOT e."isDemo"
            AND e."identityVerifiedAt" IS NOT NULL AND r."code"='FOUNDER' AND r."isActive"
            AND er."activeSlot" AND er."validFrom"<=now() AND (er."validTo" IS NULL OR er."validTo">now())) AS founder,
        (SELECT count(DISTINCT e."id")::int FROM public."Employee" e
          JOIN public."EmployeeRole" er ON er."employeeId"=e."id"
          JOIN public."Role" r ON r."id"=er."roleId"
          WHERE e."id" IN (${counselorId}::uuid,${otherCounselorId}::uuid)
            AND e."status"='ACTIVE' AND NOT e."isDemo" AND e."identityVerifiedAt" IS NOT NULL
            AND r."code"='COUNSELOR' AND r."isActive" AND er."activeSlot"
            AND er."validFrom"<=now() AND (er."validTo" IS NULL OR er."validTo">now())) AS counselors`;
    assert.equal(state?.founder, 1, 'synthetic Founder must be active, verified, and role-assigned');
    assert.equal(state?.counselors, 2, 'both synthetic Counselors must be active, verified, and role-assigned');
    // UUIDs are consumed only by the parent process to populate child-process environment variables.
    process.stdout.write(`${JSON.stringify({ founderId, counselorId, otherCounselorId, ...(academicFixture ?? {}) })}\n`);
  } catch (error) {
    let cleanupDiagnostic = '';
    if (academicFixture) {
      try {
        await retireAcademicFixture(academicFixture);
      } catch (cleanupError) { cleanupDiagnostic = ` Academic fixture cleanup failed: ${sanitizeDiagnostic(cleanupError instanceof Error ? cleanupError.message : String(cleanupError))}`; }
    }
    try {
      const report = await ledger.cleanup(db);
      assertFixturesClean(report);
    } catch (cleanupError) {
      cleanupDiagnostic += ` Cleanup also reported: ${sanitizeDiagnostic(cleanupError instanceof Error ? cleanupError.message : String(cleanupError))}`;
    }
    const failure = describeFailure(error, currentStep);
    if (cleanupDiagnostic) failure.message += cleanupDiagnostic;
    throw failure;
  }
}

async function cleanup(): Promise<void> {
  await verifyOwnerTarget();
  const ids = [process.env.AWFISHUB_COUNSELOR_FOUNDER_ID, process.env.AWFISHUB_COUNSELOR_EMPLOYEE_ID,
    process.env.AWFISHUB_COUNSELOR_OTHER_EMPLOYEE_ID];
  assert.ok(ids.every((id) => id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)), 'exact run fixture IDs are required');
  assert.equal(new Set(ids).size, 3, 'fixture IDs must be distinct');
  if (suite === 'counselor-b2') {
    const courseId = process.env.AWFISHUB_COUNSELOR_COURSE_ID;
    const batchId = process.env.AWFISHUB_COUNSELOR_BATCH_ID;
    const courseCode = process.env.AWFISHUB_COUNSELOR_COURSE_CODE;
    const batchCode = process.env.AWFISHUB_COUNSELOR_BATCH_CODE;
    assert.ok(courseId && batchId && courseCode && batchCode, 'exact academic fixture identities are required');
    await retireAcademicFixture({ courseId, batchId, courseCode, batchCode });
    assert.equal(await db.trainingBatch.count({ where: { id: batchId } }), 0, 'only the run-specific synthetic batch is retired');
    const retiredCourse = await db.course.findUnique({ where: { id: courseId }, select: { code: true, status: true } });
    assert.ok(!retiredCourse || (retiredCourse.code === courseCode && retiredCourse.status === 'ARCHIVED'), 'run-specific Course is absent or verified archived');
  }
  const ledger = new PgFixtureLedger(suite);
  ids.forEach((id) => ledger.trackEmployee(id!));
  const report = await ledger.cleanup(db);
  assertFixturesClean(report);
  process.stdout.write('PASS: exact Counselor Batch 1 synthetic identities were retired and cleanup verified.\n');
}

async function main(): Promise<void> {
  try {
    const mode = process.argv[2];
    if (mode === 'provision') await provision();
    else if (mode === 'cleanup') await cleanup();
    else throw new Error('Expected provision or cleanup mode.');
  } finally {
    await db.$disconnect();
  }
}

void main().catch((error: unknown) => {
  const candidate = error as { code?: unknown; name?: unknown } | null;
  const name = typeof candidate?.name === 'string' ? candidate.name : 'Error';
  const code = typeof candidate?.code === 'string' ? ` (${candidate.code})` : '';
  const detail = error instanceof Error ? sanitizeDiagnostic(error.message) : sanitizeDiagnostic(String(error));
  process.stderr.write(`Counselor fixture helper failed: ${name}${code}: ${detail}\n`);
  process.exitCode = 1;
});
