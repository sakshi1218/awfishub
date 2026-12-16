// Creates one unverified synthetic Employee record in the explicitly approved dev project.
// Run with QA_OWNER_DATABASE_URL (or a verified DIRECT_URL) supplied through secret injection.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { FIXTURE_PROFILES, isSupportedQaProvisioningUrl, parseProvisionEmployeeArgs } from './provision-employee-options';
import {
  assertConnectionProject,
  assertProject,
  createEnvironmentMarkerReader,
  EXPECTED_PROJECT_REF,
  ProjectAssertionError,
  ReadOnlyQueryError,
  redactDatabaseError,
} from '../db/assert-project';

const ENV_FILE_HINT = 'Load .env.supabase-dev.local with Node --env-file; provide QA_OWNER_DATABASE_URL via an approved secret store.';

class ProvisioningError extends Error {}

async function main() {
  let options;
  try { options = parseProvisionEmployeeArgs(process.argv.slice(2)); }
  catch (error) { throw new ProvisioningError(error instanceof Error ? error.message : 'Invalid provisioning options.'); }
  const { runId, dryRun, employeeId, name, profile } = options;
  const fixture = FIXTURE_PROFILES[profile];
  if (process.env.NODE_ENV === 'production') throw new ProvisioningError('Refusing to run with NODE_ENV=production.');
  const raw = process.env.QA_OWNER_DATABASE_URL || process.env.DIRECT_URL;
  if (!raw) throw new ProvisioningError(`No owner-capable database URL is configured. ${ENV_FILE_HINT}`);
  if (!isSupportedQaProvisioningUrl(raw)) {
    throw new ProvisioningError('QA provisioning requires the approved direct project host or the approved Session Pooler host, scoped migration owner, database postgres, port 5432, and sslmode=require.');
  }
  const identity = assertConnectionProject(raw, EXPECTED_PROJECT_REF);
  if (identity.port !== '5432' || (identity.kind === 'pooler' && identity.login !== `awfishub_owner.${EXPECTED_PROJECT_REF}`)) throw new ProvisioningError('QA provisioning requires the approved project migration-owner connection on port 5432.');

  const markerReader = createEnvironmentMarkerReader(raw);
  let prisma: PrismaClient | undefined;
  try {
    await assertProject(raw, markerReader.read);
    prisma = new PrismaClient({ datasourceUrl: raw, log: [] });
    const expectedPoolerRole = identity.kind === 'pooler' ? "current_user = 'awfishub_owner' AND" : '';
    const privileges = await prisma.$queryRawUnsafe<{ authorized: boolean }[]>(`
      SELECT ${expectedPoolerRole} current_user = pg_get_userbyid(e.relowner)
        AND has_table_privilege(current_user, e.oid, 'SELECT,INSERT')
        AND has_table_privilege(current_user, d.oid, 'SELECT') AS "authorized"
      FROM pg_class e CROSS JOIN pg_class d
      WHERE e.oid = 'public."Employee"'::regclass AND d.oid = 'public."Department"'::regclass
    `);
    if (privileges.length !== 1 || !privileges[0].authorized) {
      throw new ProvisioningError('The connected identity or required Employee/Department privileges are not authorized; no fixture was written.');
    }

    const email = fixture.email(runId);
    const departmentCode = 'departmentCode' in fixture ? fixture.departmentCode : undefined;
    const department = departmentCode
      ? await prisma.department.findUnique({ where: { code: departmentCode }, select: { id: true, code: true, name: true, isActive: true } })
      : fixture.department
        ? await prisma.department.findUnique({ where: { name: fixture.department }, select: { id: true, code: true, name: true, isActive: true } })
        : null;
    if ((departmentCode || fixture.department) && !department) throw new ProvisioningError(`Approved fixture department not found: ${departmentCode ?? fixture.department}.`);
    if (department && !department.isActive) throw new ProvisioningError(`Approved fixture department is inactive: ${department.code ?? departmentCode ?? fixture.department}.`);
    const existing = await prisma.employee.findUnique({ where: { employeeId }, select: { id: true, employeeId: true, email: true, name: true, designation: true, departmentId: true, status: true, isDemo: true, identityVerifiedAt: true, authUserId: true } });
    if (existing && (existing.email !== email || existing.name !== name || existing.designation !== fixture.designation
      || existing.departmentId !== (department?.id ?? null)
      || existing.status !== 'ACTIVE' || existing.isDemo || existing.identityVerifiedAt !== null || existing.authUserId !== null)) {
      throw new ProvisioningError('The run identifier already belongs to a record that does not match the expected unverified QA fixture; no changes were made.');
    }
    if (await prisma.employee.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } }) && !existing) {
      throw new ProvisioningError('The approved synthetic email is already used by another record; no changes were made.');
    }
    if (await prisma.employee.findFirst({ where: { name, designation: fixture.designation }, select: { id: true } }) && !existing) throw new ProvisioningError('A conflicting identity already uses this approved fixture name and designation.');

    const outcome = existing ? 'already-present' : dryRun ? 'would-create' : 'created';
    const departmentSummary = department ? { id: department.id, code: department.code, name: department.name } : null;
    if (dryRun) {
      process.stdout.write(JSON.stringify({ outcome, projectRef: EXPECTED_PROJECT_REF, employeeId, department: departmentSummary, status: 'ACTIVE', identityVerified: false, authLinked: false }) + '\n');
      return;
    }

    const employee = existing ?? await prisma.employee.create({ data: {
      id: randomUUID(), employeeId, email, name,
      designation: fixture.designation, departmentId: department?.id ?? null, role: 'EMPLOYEE', status: 'ACTIVE', isDemo: false,
      identityVerifiedAt: null, identityVerifiedById: null, authUserId: null,
    }, select: { id: true, employeeId: true, email: true, name: true, status: true, isDemo: true, identityVerifiedAt: true, authUserId: true } });

    const manifestPath = path.resolve(process.cwd(), '.qa-fixtures', 'manifest.json');
    await mkdir(path.dirname(manifestPath), { recursive: true });
    let manifest: { projectRef: string; fixtures: Array<Record<string, unknown>> } = { projectRef: EXPECTED_PROJECT_REF, fixtures: [] };
    try {
      manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (manifest.projectRef !== EXPECTED_PROJECT_REF || !Array.isArray(manifest.fixtures)) throw new ProvisioningError('The QA fixture manifest has an unexpected format or project marker.');
    if (!manifest.fixtures.some((entry) => entry.employeeId === employee.employeeId)) {
      manifest.fixtures.push({ employeeId: employee.employeeId, employeeUuid: employee.id, email: employee.email, status: employee.status, createdAt: new Date().toISOString(), identityVerified: false, authLinked: false });
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'w', mode: 0o600 });
    }
    process.stdout.write(JSON.stringify({ outcome, projectRef: EXPECTED_PROJECT_REF, employeeId: employee.employeeId, department: departmentSummary, status: employee.status, identityVerified: employee.identityVerifiedAt !== null, authLinked: employee.authUserId !== null }) + '\n');
  } finally {
    await prisma?.$disconnect();
    await markerReader.close();
  }
}

main().catch((error: unknown) => {
  if (error instanceof ProvisioningError || error instanceof ProjectAssertionError || error instanceof ReadOnlyQueryError) {
    process.stderr.write(`${error.message}\n`);
  } else {
    const { category, code } = redactDatabaseError(error);
    process.stderr.write(`QA provisioning failed (${category}${code ? ` ${code}` : ''}).\n`);
  }
  process.exitCode = 1;
});
