import { createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import {
  assertFixturesClean,
  checkPgTestUrl,
  connectPgTest,
  PgFixtureLedger,
  PG_TEST_ENV,
} from '../../src/lib/pg-test-harness';
import { classifyDuplicateEmployeeGroup, needsFixtureLifecycleCleanup, type ReconciliationEmployee } from '../../src/lib/qa-fixture-reconciliation';
import { stringifyReconciliationJson } from '../../src/lib/reconciliation-json';

type Row = ReconciliationEmployee & {
  normalizedEmail: string;
  status: string;
  authUserId: string | null;
  identityVerifiedAt: Date | null;
  identityVerifiedById: string | null;
  createdAt: Date;
  activeRoles: number;
  activePermissionGrants: number;
  activeBundleGrants: number;
  activeDepartmentGrants: number;
  liveInvitations: number;
  encryptedPayloads: number;
  auditRows: number;
  existingAuthIdentity: boolean;
};
type RawRow = Omit<Row, 'existingAuthIdentity'>;

type GroupReport = {
  normalizedEmail: string;
  rows: Row[];
  confirmedFixture: boolean;
  classificationReasons: string[];
};

type Plan = {
  target: 'localhost:5432/awfishub_migration_check';
  migrationBaseline: number;
  unresolvedMigrations: number;
  migration33Applied: boolean;
  duplicateGroupCount: number;
  recordCount: number;
  totals: Record<string, number>;
  groups: GroupReport[];
  blockers: string[];
  planHash: string;
};

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
}

function count(value: number | bigint | null | undefined): number {
  return Number(value ?? 0);
}

function jsonPlan(plan: Omit<Plan, 'planHash'>, hashValue: unknown): Plan {
  const planHash = createHash('sha256').update(JSON.stringify(hashValue)).digest('hex');
  return { ...plan, planHash };
}

async function buildPlan(db: PrismaClient): Promise<Plan> {
  const [migration] = await db.$queryRawUnsafe<{ successful: bigint; unresolved: bigint; migration33: boolean }[]>(`
    SELECT
      (SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS successful,
      (SELECT count(*) FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS unresolved,
      EXISTS (SELECT 1 FROM public."_prisma_migrations"
              WHERE migration_name = '20261217100000_founder_employee_email_correction'
                AND finished_at IS NOT NULL AND rolled_back_at IS NULL) AS "migration33"
  `);
  const successful = count(migration?.successful);
  const unresolved = count(migration?.unresolved);
  const migration33Applied = migration?.migration33 ?? false;
  const [identity] = await db.$queryRawUnsafe<{ db: string; login: string; port: number | null }[]>(
    `SELECT current_database() AS db, session_user::text AS login, inet_server_port() AS port`,
  );
  if (identity?.db !== 'awfishub_migration_check' || identity.login !== 'awfishub_dev' || String(identity.port) !== '5432') {
    throw new Error('Refusing: connected session is not awfishub_dev on localhost:5432/awfishub_migration_check.');
  }

  const authTable = await db.$queryRawUnsafe<{ present: boolean }[]>(`SELECT to_regclass('auth.users') IS NOT NULL AS present`);
  const dupeRows = await db.$queryRawUnsafe<RawRow[]>(`
    WITH duplicates AS (
      SELECT lower(btrim("email")) AS normalized_email
      FROM public."Employee"
      GROUP BY lower(btrim("email"))
      HAVING count(*) > 1
    )
    SELECT
      e."id", e."employeeId", e."name", e."email", e."designation", e."isDemo", e."status",
      e."authUserId", e."identityVerifiedAt", e."identityVerifiedById", e."createdAt",
      d.normalized_email AS "normalizedEmail",
      (SELECT count(*) FROM public."EmployeeRole" x WHERE x."employeeId"=e."id" AND x."revokedAt" IS NULL)::int AS "activeRoles",
      (SELECT count(*) FROM public."EmployeePermissionGrant" x WHERE x."employeeId"=e."id" AND x."revokedAt" IS NULL)::int AS "activePermissionGrants",
      (SELECT count(*) FROM public."EmployeeBundleGrant" x WHERE x."employeeId"=e."id" AND x."revokedAt" IS NULL)::int AS "activeBundleGrants",
      (SELECT count(*) FROM public."DepartmentAccessGrant" x WHERE x."employeeId"=e."id" AND x."revokedAt" IS NULL)::int AS "activeDepartmentGrants",
      (SELECT count(*) FROM public."AccountLinkToken" t WHERE t."employeeId"=e."id" AND t."usedAt" IS NULL AND t."revokedAt" IS NULL AND t."expiresAt">now())::int AS "liveInvitations",
      (SELECT count(*) FROM public."EmployeeInvitationDelivery" outbox JOIN public."AccountLinkToken" t ON t."id"=outbox."tokenId"
       WHERE t."employeeId"=e."id" AND outbox."encryptedToken" IS NOT NULL)::int AS "encryptedPayloads",
      (SELECT count(*) FROM public."AuditLog" a WHERE a."entity"='Employee' AND a."entityId"=e."id"::text)::int AS "auditRows",
      (SELECT count(*) FROM public."AuditLog" a WHERE a."entity"='Employee' AND a."entityId"=e."id"::text AND a."action"='LINK_TOKEN_ISSUE')::int AS "linkTokenIssueAuditCount"
    FROM duplicates d
    JOIN public."Employee" e ON lower(btrim(e."email"))=d.normalized_email
    ORDER BY d.normalized_email, e."employeeId"
  `);
  const authIds = authTable[0]?.present && dupeRows.some((row) => row.authUserId !== null)
    ? await db.$queryRawUnsafe<{ id: string }[]>(
      `SELECT id::text AS id FROM auth.users WHERE id = ANY($1::uuid[])`,
      dupeRows.map((row) => row.authUserId).filter((id): id is string => id !== null),
    )
    : [];
  const existingAuthIds = new Set(authIds.map((row) => row.id));
  const rowsWithAuth: Row[] = dupeRows.map((row) => ({ ...row, existingAuthIdentity: row.authUserId !== null && existingAuthIds.has(row.authUserId) }));

  const grouped = new Map<string, Row[]>();
  for (const row of rowsWithAuth) {
    const list = grouped.get(row.normalizedEmail) ?? [];
    list.push(row);
    grouped.set(row.normalizedEmail, list);
  }
  const groups: GroupReport[] = Array.from(grouped.entries()).map(([normalizedEmail, rows]) => {
    const classification = classifyDuplicateEmployeeGroup(rows);
    return {
      normalizedEmail,
      rows,
      confirmedFixture: classification.confirmed,
      classificationReasons: classification.reasons,
    };
  });

  const blockers: string[] = [];
  if (successful !== 32) blockers.push(`expected exactly 32 successful migrations before migration 33; found ${successful}`);
  if (unresolved !== 0) blockers.push(`found ${unresolved} unresolved migration record(s)`);
  if (migration33Applied) blockers.push('migration 33 is already applied; this reconciliation is for its preflight only');
  for (const group of groups) {
    if (!group.confirmedFixture) blockers.push(`unresolved duplicate group ${group.normalizedEmail}: ${group.classificationReasons.join('; ')}`);
    for (const row of group.rows) {
      if (row.isDemo) blockers.push(`${row.employeeId} is marked isDemo`);
      if (row.existingAuthIdentity) blockers.push(`${row.employeeId} links to an existing auth.users identity; refusing to unlink it automatically`);
    }
  }

  const totals = {
    inactive: rowsWithAuth.filter((row) => row.status === 'INACTIVE').length,
    active: rowsWithAuth.filter((row) => row.status === 'ACTIVE').length,
    linked: rowsWithAuth.filter((row) => row.authUserId !== null).length,
    identityVerified: rowsWithAuth.filter((row) => row.identityVerifiedAt !== null).length,
    activeRoles: rowsWithAuth.reduce((n, row) => n + count(row.activeRoles), 0),
    activePermissionGrants: rowsWithAuth.reduce((n, row) => n + count(row.activePermissionGrants), 0),
    activeBundleGrants: rowsWithAuth.reduce((n, row) => n + count(row.activeBundleGrants), 0),
    activeDepartmentGrants: rowsWithAuth.reduce((n, row) => n + count(row.activeDepartmentGrants), 0),
    liveInvitations: rowsWithAuth.reduce((n, row) => n + count(row.liveInvitations), 0),
    encryptedPayloads: rowsWithAuth.reduce((n, row) => n + count(row.encryptedPayloads), 0),
    auditRows: rowsWithAuth.reduce((n, row) => n + count(row.auditRows), 0),
  };
  const core = {
    target: 'localhost:5432/awfishub_migration_check' as const,
    migrationBaseline: successful,
    unresolvedMigrations: unresolved,
    migration33Applied,
    duplicateGroupCount: groups.length,
    recordCount: rowsWithAuth.length,
    totals,
    groups,
    blockers,
  };
  const hashValue = rowsWithAuth.map((row) => ({
    id: row.id, employeeId: row.employeeId, name: row.name, email: row.email,
    designation: row.designation, isDemo: row.isDemo, status: row.status, authUserId: row.authUserId,
    linkTokenIssueAuditCount: count(row.linkTokenIssueAuditCount),
    identityVerifiedAt: row.identityVerifiedAt?.toISOString() ?? null,
    identityVerifiedById: row.identityVerifiedById,
    activeRoles: count(row.activeRoles), activePermissionGrants: count(row.activePermissionGrants),
    activeBundleGrants: count(row.activeBundleGrants), activeDepartmentGrants: count(row.activeDepartmentGrants),
    liveInvitations: count(row.liveInvitations), encryptedPayloads: count(row.encryptedPayloads),
    existingAuthIdentity: row.existingAuthIdentity,
  }));
  return jsonPlan(core, { ...hashValue, successful, unresolved, migration33Applied });
}

async function executeCleanup(db: PrismaClient, plan: Plan): Promise<void> {
  if (plan.blockers.length) throw new Error(`Refusing execution: ${plan.blockers.join(' | ')}`);
  if (!plan.recordCount) {
    process.stdout.write(`${stringifyReconciliationJson({ result: 'no duplicates; no changes needed', planHash: plan.planHash })}\n`);
    return;
  }
  const ids = plan.groups.flatMap((group) => group.rows.map((row) => row.id));
  const rows = plan.groups.flatMap((group) => group.rows);
  if (needsFixtureLifecycleCleanup(rows)) {
    const ledger = new PgFixtureLedger('migration33-reconcile', `reconcile-${randomUUID().slice(0, 8)}`);
    ids.forEach((id) => ledger.trackEmployee(id));
    const cleanup = await ledger.cleanup(db);
    assertFixturesClean(cleanup);
  }

  await db.$transaction(async (tx) => {
    // One guarded transaction makes all address changes and their audit rows atomic.
    // The table lock blocks concurrent local Employee inserts/updates while the
    // normalized collision checks run (migration 33 is not installed yet).
    await tx.$executeRawUnsafe(`LOCK TABLE public."Employee" IN SHARE ROW EXCLUSIVE MODE`);
    let employeesUpdated = 0;
    let auditRowsAppended = 0;
    for (const group of plan.groups) {
      for (const row of group.rows) {
      const replacement = `qa-reconciled-${row.id.replaceAll('-', '').toLowerCase()}@example.test`;
        const locked = await tx.$queryRawUnsafe<{ id: string; email: string; status: string; authUserId: string | null }[]>(
          `SELECT "id", "email", "status", "authUserId" FROM public."Employee" WHERE "id"=$1::uuid FOR UPDATE`, row.id,
        );
        if (!locked[0] || locked[0].email !== row.email || locked[0].status !== 'INACTIVE' || locked[0].authUserId !== null) {
          throw new Error(`Refusing: fixture ${row.employeeId} changed after the dry-run plan.`);
        }
        const duplicate = await tx.$queryRawUnsafe<{ exists: boolean }[]>(
          `SELECT EXISTS(SELECT 1 FROM public."Employee" WHERE lower(btrim("email"))=$1 AND "id"<>$2::uuid) AS exists`,
          replacement, row.id,
        );
        if (duplicate[0]?.exists) throw new Error(`Refusing: synthetic address collision for ${row.employeeId}.`);
        const live = await tx.$queryRawUnsafe<{ n: number; payloads: number }[]>(
          `SELECT (
            (SELECT count(*) FROM public."EmployeeRole" WHERE "employeeId"=$1::uuid AND "revokedAt" IS NULL)+
            (SELECT count(*) FROM public."EmployeePermissionGrant" WHERE "employeeId"=$1::uuid AND "revokedAt" IS NULL)+
            (SELECT count(*) FROM public."EmployeeBundleGrant" WHERE "employeeId"=$1::uuid AND "revokedAt" IS NULL)+
            (SELECT count(*) FROM public."DepartmentAccessGrant" WHERE "employeeId"=$1::uuid AND "revokedAt" IS NULL)+
            (SELECT count(*) FROM public."AccountLinkToken" WHERE "employeeId"=$1::uuid AND "usedAt" IS NULL AND "revokedAt" IS NULL)
          )::int AS n,
          (SELECT count(*) FROM public."EmployeeInvitationDelivery" outbox JOIN public."AccountLinkToken" t ON t."id"=outbox."tokenId"
           WHERE t."employeeId"=$1::uuid AND outbox."encryptedToken" IS NOT NULL)::int AS payloads`, row.id,
        );
        if (count(live[0]?.n) !== 0) throw new Error(`Refusing: cleanup left live grants or invitations for ${row.employeeId}.`);
        if (count(live[0]?.payloads) !== 0) throw new Error(`Refusing: encrypted invitation payloads remain for ${row.employeeId}.`);
        const updated = await tx.$executeRawUnsafe(
          `UPDATE public."Employee" SET "email"=$2, "identityVerifiedAt"=NULL, "identityVerifiedById"=NULL, "updatedAt"=now()
           WHERE "id"=$1::uuid AND "email"=$3`, row.id, replacement, row.email,
        );
        if (updated !== 1) throw new Error(`Expected one updated employee row for ${row.employeeId}; got ${updated}.`);
        employeesUpdated += updated;
        const audited = await tx.$executeRawUnsafe(
          `INSERT INTO public."AuditLog" ("id", "userId", "action", "entity", "entityId", "details", "ipAddress", "createdAt")
           VALUES ($1::uuid, NULL, 'QA_FIXTURE_EMAIL_RECONCILE', 'Employee', $2, $3, NULL, now())`,
          randomUUID(), row.id,
          JSON.stringify({ reason: 'Local migration 33 QA fixture reconciliation', previousEmail: row.email, replacementEmail: replacement }),
        );
        if (audited !== 1) throw new Error(`Expected one audit row for ${row.employeeId}; got ${audited}.`);
        auditRowsAppended += audited;
      }
    }
    if (employeesUpdated !== ids.length || auditRowsAppended !== ids.length) {
      throw new Error(`Reconciliation row-count mismatch: employees=${employeesUpdated}/${ids.length}, audit=${auditRowsAppended}/${ids.length}.`);
    }
    const [duplicates] = await tx.$queryRawUnsafe<{ n: bigint }[]>(`
    SELECT count(*) AS n FROM (
      SELECT lower(btrim("email")) FROM public."Employee"
      GROUP BY lower(btrim("email")) HAVING count(*) > 1
    ) d
    `);
    if (count(duplicates?.n) !== 0) throw new Error('Reconciliation finished but normalized duplicate email groups remain.');
  }, { timeout: 120_000, maxWait: 10_000 });
  process.stdout.write(`${stringifyReconciliationJson({ result: 'reconciled', lifecycleCleanup: needsFixtureLifecycleCleanup(rows) ? 'performed' : 'already clean; skipped', employeeRowsUpdated: ids.length, auditRowsAppended: ids.length, duplicateGroupsRemaining: 0 })}\n`);
}

async function main() {
  const mode = arg('--mode') ?? 'dry-run';
  if (mode !== 'dry-run' && mode !== 'execute') throw new Error('mode must be dry-run or execute');
  const rawUrl = process.env[PG_TEST_ENV.owner];
  if (!rawUrl) throw new Error(`${PG_TEST_ENV.owner} must be set to the local owner URL.`);
  const url = checkPgTestUrl('owner', rawUrl, { connectionLimit: 4 });
  const db = await connectPgTest('owner', url);
  try {
    const plan = await buildPlan(db);
    if (mode === 'dry-run') {
      const report = {
        ...plan,
        groups: plan.groups.map((group) => ({
          ...group,
          rows: group.rows.map((row) => ({
            id: row.id,
            employeeId: row.employeeId,
            name: row.name,
            email: row.email,
            designation: row.designation,
            status: row.status,
            isDemo: row.isDemo,
            linked: row.authUserId !== null,
            identityVerified: row.identityVerifiedAt !== null,
            existingAuthIdentity: row.existingAuthIdentity,
            activeRoles: count(row.activeRoles),
            activePermissionGrants: count(row.activePermissionGrants),
            activeBundleGrants: count(row.activeBundleGrants),
            activeDepartmentGrants: count(row.activeDepartmentGrants),
            liveInvitations: count(row.liveInvitations),
            encryptedPayloads: count(row.encryptedPayloads),
            auditRows: count(row.auditRows),
            linkTokenIssueAuditCount: count(row.linkTokenIssueAuditCount),
          })),
        })),
      };
      process.stdout.write(`${stringifyReconciliationJson(report)}\n`);
      return;
    }
    const expected = arg('--expected-plan-hash');
    if (!expected || expected !== plan.planHash) throw new Error('Refusing: current database state does not match the reviewed dry-run plan hash.');
    await executeCleanup(db, plan);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  const raw = error instanceof Error ? error.message : 'unknown reconciliation error';
  const message = raw
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, '[redacted database URL]')
    .replace(/awl_[A-Za-z0-9_-]+/g, '[redacted token]')
    .replace(/(password|secret|token)=([^\s&]+)/gi, '$1=[redacted]');
  process.stderr.write(`Local fixture reconciliation stopped: ${message}\n`);
  process.exitCode = 1;
});
