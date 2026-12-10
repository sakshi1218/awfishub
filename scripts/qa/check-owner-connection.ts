// Read-only probe using the same Prisma connector and marker transaction as provisioning.
import { PrismaClient } from '@prisma/client';
import {
  assertConnectionProject,
  assertDatabaseEnvironment,
  ProjectAssertionError,
  readEnvironmentMarker,
  redactDatabaseError,
} from '../db/assert-project';

async function main() {
  const url = process.env.QA_OWNER_DATABASE_URL;
  if (!url) throw new ProjectAssertionError('QA_OWNER_DATABASE_URL is missing.');
  const target = assertConnectionProject(url);
  if (target.kind !== 'direct' || target.port !== '5432' || target.login !== 'awfishub_owner') {
    throw new ProjectAssertionError('the probe requires the approved direct owner login on port 5432.');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new ProjectAssertionError('refusing to run with NODE_ENV=production.');
  }
  const sslaccept = new URL(url).searchParams.getAll('sslaccept');
  if (sslaccept.length !== 1 || sslaccept[0] !== 'strict') {
    throw new ProjectAssertionError('set sslaccept=strict to verify the server certificate.');
  }

  const prisma = new PrismaClient({ datasourceUrl: url, log: [] });
  try {
    await prisma.$connect();
    console.log('Prisma connection established.');
    await assertDatabaseEnvironment(() => readEnvironmentMarker(prisma));
    console.log('Development marker verified in a rolled-back read-only transaction.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const safe = error instanceof ProjectAssertionError ? error : redactDatabaseError(error);
  console.error(safe.message);
  process.exitCode = 1;
});
