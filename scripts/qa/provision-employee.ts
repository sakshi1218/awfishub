// Creates one unverified synthetic Employee record in the explicitly approved dev project.
// Run with QA_OWNER_DATABASE_URL (or a verified DIRECT_URL) supplied through secret injection.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import {
  assertConnectionProject,
  assertProject,
  createEnvironmentMarkerReader,
  EXPECTED_PROJECT_REF,
  ProjectAssertionError,
  ReadOnlyQueryError,
  redactDatabaseError,
} from '../db/assert-project';

const RUN_ID = /^[a-z0-9]{6,24}$/;
const ENV_FILE_HINT = 'Load .env.supabase-dev.local with Node --env-file; provide QA_OWNER_DATABASE_URL via an approved secret store.';

class ProvisioningError extends Error {}

function parseArgs(args: string[]) {
  const runIndex = args.indexOf('--run-id');
  const runId = runIndex >= 0 ? args[runIndex + 1] : undefined;
  const dryRun = args.includes('--dry-run');
  const confirm = args.includes('--confirm-create');
  const valid = args.filter((arg) => arg === '--run-id').length === 1
    && args.filter((arg) => arg === '--dry-run').length <= 1
    && args.filter((arg) => arg === '--confirm-create').length <= 1
    && args.every((arg, index) => ['--dry-run', '--confirm-create'].includes(arg)
    || arg === '--run-id' || (args[index - 1] === '--run-id' && typeof arg === 'string'));
  if (!valid || !runId || !RUN_ID.test(runId) || (dryRun && confirm) || (!dryRun && !confirm)) {
    throw new ProvisioningError('Usage: node --env-file=.env.supabase-dev.local --import tsx scripts/qa/provision-employee.ts --run-id <6-24 lowercase letters/digits> --dry-run | --confirm-create');
  }
  return { runId, dryRun };
}

async function main() {
  const { runId, dryRun } = parseArgs(process.argv.slice(2));
  if (process.env.NODE_ENV === 'production') throw new ProvisioningError('Refusing to run with NODE_ENV=production.');
  const raw = process.env.QA_OWNER_DATABASE_URL || process.env.DIRECT_URL;
  if (!raw) throw new ProvisioningError(`No owner-capable database URL is configured. ${ENV_FILE_HINT}`);
  const identity = assertConnectionProject(raw, EXPECTED_PROJECT_REF);
  if (identity.kind !== 'direct' || identity.port !== '5432') throw new ProvisioningError('QA provisioning requires the expected project direct database connection on port 5432.');

  const markerReader = createEnvironmentMarkerReader(raw);
  let prisma: PrismaClient | undefined;
  try {
    await assertProject(raw, markerReader.read);
    prisma = new PrismaClient({ datasourceUrl: raw, log: [] });
    const privileges = await prisma.$queryRawUnsafe<{ ownsEmployee: boolean }[]>(`
      SELECT current_user = pg_get_userbyid(e.relowner) AS "ownsEmployee"
      FROM pg_class e WHERE e.oid = 'public."Employee"'::regclass
    `);
    if (privileges.length !== 1 || !privileges[0].ownsEmployee) {
      throw new ProvisioningError('The configured database role does not own the Employee table; no fixture was written.');
    }

    const employeeCode = `DEMO-QA-${runId.toUpperCase()}-EMP01`;
    const email = `qa+${runId}@awfishub.test`;
    const existing = await prisma.employee.findUnique({ where: { employeeId: employeeCode }, select: { id: true, employeeId: true, email: true, name: true, designation: true, status: true, isDemo: true, identityVerifiedAt: true, authUserId: true } });
    if (existing && (existing.email !== email || existing.name !== `QA Employee ${runId.toUpperCase()}` || existing.designation !== 'QA Test Employee'
      || existing.status !== 'ACTIVE' || existing.isDemo || existing.identityVerifiedAt !== null || existing.authUserId !== null)) {
      throw new ProvisioningError('The run identifier already belongs to a record that does not match the expected unverified QA fixture; no changes were made.');
    }
    if (await prisma.employee.findUnique({ where: { email }, select: { id: true } }) && !existing) {
      throw new ProvisioningError('The synthetic QA email is already used by another record; choose a new run identifier.');
    }

    const outcome = existing ? 'already-present' : dryRun ? 'would-create' : 'created';
    if (dryRun) {
      process.stdout.write(JSON.stringify({ outcome, projectRef: EXPECTED_PROJECT_REF, employeeId: employeeCode, status: 'ACTIVE', identityVerified: false, authLinked: false }) + '\n');
      return;
    }

    const employee = existing ?? await prisma.employee.create({ data: {
      id: randomUUID(), employeeId: employeeCode, email, name: `QA Employee ${runId.toUpperCase()}`,
      designation: 'QA Test Employee', role: 'EMPLOYEE', status: 'ACTIVE', isDemo: false,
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
    process.stdout.write(JSON.stringify({ outcome, projectRef: EXPECTED_PROJECT_REF, employeeId: employee.employeeId, status: employee.status, identityVerified: employee.identityVerifiedAt !== null, authLinked: employee.authUserId !== null }) + '\n');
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
