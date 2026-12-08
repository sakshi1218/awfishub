// Founder bootstrap CLI (local databases only). See src/lib/bootstrap-founder.ts for the rules.
//   node --import tsx scripts/auth/bootstrap-founder.ts --employee ML-F01 --auth-user-id <uuid>
import { PrismaClient } from '@prisma/client';
import { issueLinkToken } from '../../src/lib/account-linking';
import { runBootstrap } from '../../src/lib/bootstrap-founder';

async function main(): Promise<number> {
  // Load .env without printing it (Node >= 20.12). Explicit shell variables take precedence.
  const loadEnvFile = (process as { loadEnvFile?: (path?: string) => void }).loadEnvFile;
  if (!process.env.DATABASE_URL && loadEnvFile) {
    try {
      loadEnvFile('.env');
    } catch {
      // no .env: checkLocalDatabase reports the missing URL
    }
  }

  let prisma: PrismaClient | null = null;
  const client = () => (prisma ??= new PrismaClient({ log: ['error'] }));
  try {
    return await runBootstrap(process.argv.slice(2), {
      env: { DATABASE_URL: process.env.DATABASE_URL, DIRECT_URL: process.env.DIRECT_URL, NODE_ENV: process.env.NODE_ENV },
      findEmployee: (ref) => client().employee.findUnique({ where: ref, select: { id: true, employeeId: true, name: true } }),
      issueBootstrap: (input) => issueLinkToken(client(), { purpose: 'BOOTSTRAP', ...input, ipAddress: null }),
      out: (line) => process.stdout.write(`${line}\n`),
      err: (line) => process.stderr.write(`${line}\n`),
    });
  } catch {
    process.stderr.write('Bootstrap failed: database unavailable or unexpected error.\n');
    return 1;
  } finally {
    if (prisma) await (prisma as PrismaClient).$disconnect();
  }
}

main().then((code) => {
  process.exitCode = code;
});
