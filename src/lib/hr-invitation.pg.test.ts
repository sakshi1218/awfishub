// HR-003B PostgreSQL verification. Opt-in only; pg-test-harness accepts only localhost:5432/awfishub_migration_check.
// Run after applying the new migration locally with both owner and awfishub_t_app credentials.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { assertFixturesClean, connectPgTest, PgFixtureLedger, pgTestSkip, pgTestTargets } from './pg-test-harness';
import { issueLinkToken, redeemLinkToken, revokeLinkTokens, unlinkEmployee, hashLinkToken, type LinkingDb } from './account-linking';
import { encryptInvitationToken } from './hr-invitation-email';

const skip = pgTestSkip(process.env, ['owner', 'app']);
const targets = skip ? {} : pgTestTargets();
const ledger = new PgFixtureLedger('hr-invitation');
const TEST_ENCRYPTION_KEY = Buffer.alloc(32, 11);
let owner: PrismaClient | undefined;
let app: PrismaClient | undefined;
let founderId = '';
let hrId = '';

before(async () => {
  if (skip) return;
  owner = await connectPgTest('owner', targets.owner!);
  app = await connectPgTest('app', targets.app!);
  const migrations = await owner.$queryRawUnsafe<{ applied: bigint; unresolved: bigint; currentApplied: boolean }[]>(
    `SELECT
       (SELECT COUNT(*)::bigint FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS applied,
       (SELECT COUNT(*)::bigint FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS unresolved,
       EXISTS (SELECT 1 FROM public."_prisma_migrations" WHERE migration_name='20261216100000_hr_invitation_email_delivery' AND finished_at IS NOT NULL AND rolled_back_at IS NULL) AS "currentApplied"`);
  assert.equal(migrations[0]?.applied, BigInt(32), 'count only successfully applied migration rows; historical rollbacks do not count');
  assert.equal(migrations[0]?.unresolved, BigInt(0), 'there must be no unresolved migration failures');
  assert.equal(migrations[0]?.currentApplied, true, 'HR invitation migration must be applied locally');

  // Match the owner-authorized local Founder fixture pattern used by the PostgreSQL security suites.
  // The fixture is tracked before insert and the protected role is assigned only on the owner connection.
  const founder = await makeEmployee('founder', true);
  founderId = founder.id;
  const founderAssignment = await owner.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id","employeeId","roleId","assignedById","reason","validFrom")
     SELECT $1::uuid,$2::uuid,r."id",NULL,'HR-003B local Founder fixture (owner-authorized system assignment)',now()-interval '1 second'
       FROM public."Role" r WHERE r."code"='FOUNDER'`, randomUUID(), founderId);
  assert.equal(founderAssignment, 1, 'owner-authorized local test mechanism assigns the protected Founder role');
  const founders = await app.$queryRawUnsafe<{ id: string }[]>(
    `SELECT e."id"::text AS id FROM public."Employee" e
       WHERE e."id"=$1::uuid AND e."status"='ACTIVE' AND e."identityVerifiedAt" IS NOT NULL
         AND e."authUserId" IS NOT NULL AND NOT e."isDemo" AND public.rbac_is_founder(e."id")`, founderId);
  assert.ok(founders[0]?.id, 'an active verified linked Founder is required as the local fixture assigner');
  const hr = await makeEmployee('hr', true);
  hrId = hr.id;
  const assigned = await owner.$executeRawUnsafe(
    `INSERT INTO public."EmployeeRole" ("id","employeeId","roleId","assignedById","reason","validFrom")
     SELECT $1::uuid,$2::uuid,r."id",$3::uuid,'HR-003B isolated PostgreSQL test',now()-interval '1 second'
       FROM public."Role" r WHERE r."code"='HR'`, randomUUID(), hrId, founderId);
  assert.equal(assigned, 1, 'Founder assigns the HR fixture through the existing RBAC guard');
});

async function makeEmployee(label: string, linked = false) {
  const id = ledger.trackEmployee(randomUUID());
  const suffix = `${ledger.runId}-${randomUUID().slice(0, 8)}`;
  return owner!.employee.create({
    data: {
      id,
      employeeId: `RBT-HRINV-${suffix}`,
      name: `HR-003B ${label} ${suffix}`,
      email: `hr003b-${label}-${suffix}@example.test`,
      designation: 'HR invitation integration test',
      role: 'EMPLOYEE',
      status: 'ACTIVE',
      isDemo: false,
      identityVerifiedAt: new Date(),
      identityVerifiedById: founderId || undefined,
      authUserId: linked ? randomUUID() : null,
    },
    select: { id: true, email: true, employeeId: true, authUserId: true },
  });
}

after(async () => {
  try {
    if (owner) assertFixturesClean(await ledger.cleanup(owner));
  } finally {
    await app?.$disconnect();
    await owner?.$disconnect();
  }
});

const db = () => app as unknown as LinkingDb;
const issue = (employeeId: string, actorId = hrId) => issueLinkToken(db(), {
  purpose: 'INVITE', employeeId, issuedById: actorId, ipAddress: '127.0.0.1',
  ...(actorId === hrId ? { onIssued: async (tx, invitation) => {
    await tx.employeeInvitationDelivery.create({ data: { tokenId: invitation.tokenId, recipientEmail: invitation.employee.email, encryptedToken: encryptInvitationToken(invitation.token, TEST_ENCRYPTION_KEY) } });
  } } : {}),
});

test('sensitive invite permission assignment preserves Founder coverage and the approved six-permission Administrator policy', { skip }, async () => {
  const policy = await owner!.$queryRawUnsafe<{ admin: string[]; hrInviteScope: string | null; hrBroadLink: boolean; founderInviteScope: string | null; adminDelegation: number; adminDeptPolicies: number }[]>(
    `SELECT
       (SELECT array_agg(p."code"||':'||rp."scope" ORDER BY p."code" COLLATE "C") FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId" JOIN public."Role" r ON r."id"=rp."roleId" WHERE r."code"='ADMIN') AS admin,
       (SELECT rp."scope" FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId" JOIN public."Role" r ON r."id"=rp."roleId" WHERE r."code"='HR' AND p."code"='employees.invite') AS "hrInviteScope",
       EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId" JOIN public."Role" r ON r."id"=rp."roleId" WHERE r."code"='HR' AND p."code"='accounts.link.manage') AS "hrBroadLink",
       (SELECT rp."scope" FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId" JOIN public."Role" r ON r."id"=rp."roleId" WHERE r."code"='FOUNDER' AND p."code"='employees.invite') AS "founderInviteScope",
       (SELECT count(*)::int FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"='EMPLOYEE') AS "adminDelegation",
       (SELECT count(*)::int FROM public."AdminDepartmentPermissionPolicy") AS "adminDeptPolicies"`);
  assert.deepEqual(policy[0]?.admin, ['departments.catalogue.view:ORG','departments.manage:ORG','employees.view:ORG','rbac.department_grants.manage:ORG','rbac.roles.assign:ORG','rbac.view:ORG']);
  assert.equal(policy[0]?.hrInviteScope, 'ORG');
  assert.equal(policy[0]?.hrBroadLink, false);
  assert.equal(policy[0]?.founderInviteScope, 'ORG');
  assert.equal(policy[0]?.adminDelegation, 1);
  assert.equal(policy[0]?.adminDeptPolicies, 0);
});

test('restricted runtime HR invitation succeeds, stores only a hash, snapshots email, and audits transactionally', { skip }, async () => {
  const target = await makeEmployee('eligible');
  const result = await issue(target.id);
  assert.ok(result.ok, JSON.stringify(result));
  if (!result.ok) return;
  const stored = await app!.$queryRawUnsafe<{ tokenHash: string; boundEmail: string; issuedById: string }[]>(
    `SELECT "tokenHash","boundEmail","issuedById"::text AS "issuedById" FROM public."AccountLinkToken" WHERE "id"=$1::uuid`, result.tokenId);
  assert.deepEqual(stored[0], { tokenHash: hashLinkToken(result.token), boundEmail: target.email.toLowerCase(), issuedById: hrId });
  const outbox = await app!.employeeInvitationDelivery.findUniqueOrThrow({ where: { tokenId: result.tokenId }, select: { recipientEmail: true, encryptedToken: true, status: true } });
  assert.equal(outbox.recipientEmail, target.email.toLowerCase());
  assert.equal(outbox.status, 'PENDING');
  assert.ok(outbox.encryptedToken);
  assert.notEqual(outbox.encryptedToken, result.token);
  assert.ok(!outbox.encryptedToken.includes(result.token));
  const outboxColumns = await owner!.$queryRawUnsafe<{ encryptedToken: boolean; encryptionKey: boolean }[]>(
    `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='EmployeeInvitationDelivery' AND column_name='encryptedToken') AS "encryptedToken",
            EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='EmployeeInvitationDelivery' AND column_name ILIKE '%encryption%key%') AS "encryptionKey"`);
  assert.deepEqual(outboxColumns[0], { encryptedToken: true, encryptionKey: false }, 'the encryption key remains outside the database');
  const createdEmployee = await app!.employee.findUniqueOrThrow({ where: { id: target.id }, select: { authUserId: true, roleAssignments: { select: { id: true } } } });
  assert.equal(createdEmployee.authUserId, null, 'issuance does not create or link a Supabase Auth identity');
  assert.equal(createdEmployee.roleAssignments.length, 0, 'issuance does not assign a role');
  const audit = await owner!.auditLog.findFirst({ where: { entityId: target.id, action: 'LINK_TOKEN_ISSUE', userId: hrId }, select: { details: true } });
  assert.ok(audit);
  assert.ok(!audit.details?.includes(result.token));
  assert.ok(!audit.details?.includes(hashLinkToken(result.token)));
  assert.ok(!audit.details?.includes(target.email));
  await assert.rejects(app!.$executeRawUnsafe(
    `UPDATE public."AccountLinkToken" SET "boundEmail"='retarget@example.test' WHERE "id"=$1::uuid`, result.tokenId),
  /binding fields are immutable/i);

  // Recipient binding survives an Employee email change; the old recipient stays valid, the new one does not.
  await owner!.employee.update({ where: { id: target.id }, data: { email: `changed-${target.email}` } });
  const changedEmail = await redeemLinkToken(db(), { token: result.token, authUser: { id: randomUUID(), email: `changed-${target.email}`, emailConfirmedAt: new Date().toISOString() }, ipAddress: null });
  assert.deepEqual(changedEmail, { ok: false, code: 'INVALID_OR_EXPIRED', reason: 'EMAIL_MISMATCH' });

  const redeemTarget = await makeEmployee('redeem-cleanup');
  const redeemInvite = await issue(redeemTarget.id);
  assert.ok(redeemInvite.ok);
  if (!redeemInvite.ok) return;
  assert.deepEqual(await redeemLinkToken(db(), { token: redeemInvite.token, authUser: { id: randomUUID(), email: redeemTarget.email, emailConfirmedAt: new Date().toISOString() }, ipAddress: null }), { ok: true, employeeId: redeemTarget.id });
  const cleaned = await app!.employeeInvitationDelivery.findUniqueOrThrow({ where: { tokenId: redeemInvite.tokenId }, select: { encryptedToken: true } });
  assert.equal(cleaned.encryptedToken, null, 'redeeming a token clears its encrypted recovery payload transactionally');
});

test('HR target guards reject self, unauthorized actors, inactive, unverified, linked and protected targets', { skip }, async () => {
  const target = await makeEmployee('eligibility');
  assert.deepEqual(await issue(hrId), { ok: false, code: 'FORBIDDEN' }, 'self-invitation is denied');
  const founderInvite = await issue(target.id, founderId);
  assert.ok(founderInvite.ok, 'existing Founder invitation authority remains functional');

  const unauthorized = await makeEmployee('unauthorized', true);
  assert.deepEqual(await issue(target.id, unauthorized.id), { ok: false, code: 'FORBIDDEN' });
  const inactive = await makeEmployee('inactive');
  await owner!.employee.update({ where: { id: inactive.id }, data: { status: 'INACTIVE' } });
  assert.deepEqual(await issue(inactive.id), { ok: false, code: 'EMPLOYEE_INACTIVE' });
  const unverified = await makeEmployee('unverified');
  await owner!.employee.update({ where: { id: unverified.id }, data: { identityVerifiedAt: null, identityVerifiedById: null } });
  assert.deepEqual(await issue(unverified.id), { ok: false, code: 'FORBIDDEN' });
  const linked = await makeEmployee('linked', true);
  assert.deepEqual(await issue(linked.id), { ok: false, code: 'ALREADY_LINKED' });
  assert.deepEqual(await issue(founderId), { ok: false, code: 'FORBIDDEN' }, 'HR cannot target a protected Founder identity');
});

test('delivery outbox failure rolls back invitation token and mandatory issue audit together', { skip }, async () => {
  const target = await makeEmployee('outbox-rollback');
  await assert.rejects(issueLinkToken(db(), {
    purpose: 'INVITE', employeeId: target.id, issuedById: hrId, ipAddress: null,
    onIssued: async () => { throw new Error('simulated outbox insert failure'); },
  }), /simulated outbox insert failure/);
  assert.equal(await app!.accountLinkToken.count({ where: { employeeId: target.id, purpose: 'INVITE' } }), 0);
  assert.equal(await owner!.auditLog.count({ where: { entityId: target.id, action: 'LINK_TOKEN_ISSUE', userId: hrId } }), 0);
  assert.equal(await app!.employeeInvitationDelivery.count({ where: { token: { employeeId: target.id } } }), 0);
});

test('concurrent duplicate HR issuance commits one invitation; HR cannot revoke or unlink it', { skip }, async () => {
  const target = await makeEmployee('concurrent');
  const [first, second] = await Promise.all([issue(target.id), issue(target.id)]);
  assert.equal([first, second].filter((result) => result.ok).length, 1);
  assert.equal([first, second].filter((result) => !result.ok && result.code === 'CONFLICT').length, 1);
  assert.deepEqual(await revokeLinkTokens(db(), { employeeId: target.id, actorId: hrId, ipAddress: null }), { ok: false, code: 'FORBIDDEN' });
  assert.deepEqual(await unlinkEmployee(db(), { employeeId: target.id, actorId: hrId, reason: 'HR cannot unlink accounts', ipAddress: null }), { ok: false, code: 'FORBIDDEN' });
});

test('delivery claim is concurrency-safe and retry retains one invitation record', { skip }, async () => {
  const target = await makeEmployee('delivery-race');
  const invitation = await issue(target.id);
  assert.ok(invitation.ok);
  if (!invitation.ok) return;
  const claim = () => app!.employeeInvitationDelivery.updateMany({
    where: { tokenId: invitation.tokenId, status: 'PENDING' },
    data: { status: 'SENDING', attemptCount: { increment: 1 }, lastAttemptAt: new Date() },
  });
  const claims = await Promise.all([claim(), claim()]);
  assert.equal(claims.reduce((sum, item) => sum + item.count, 0), 1, 'only one concurrent request claims the delivery');
  await app!.employeeInvitationDelivery.update({ where: { tokenId: invitation.tokenId }, data: { status: 'UNKNOWN', lastFailureCode: 'PROVIDER_UNKNOWN' } });
  const retry = await app!.employeeInvitationDelivery.updateMany({
    where: { tokenId: invitation.tokenId, status: 'UNKNOWN' },
    data: { status: 'SENDING', attemptCount: { increment: 1 }, lastAttemptAt: new Date(), updatedAt: new Date(Date.now() - 180_000) },
  });
  assert.equal(retry.count, 1, 'ambiguous provider outcome can retry the same outbox row');
  const staleCutoff = new Date(Date.now() - 120_000);
  const [staleA, staleB] = await Promise.all([0, 1].map(() => app!.employeeInvitationDelivery.updateMany({
    where: { tokenId: invitation.tokenId, status: 'SENDING', updatedAt: { lt: staleCutoff } },
    data: { status: 'SENDING', attemptCount: { increment: 1 }, lastAttemptAt: new Date() },
  })));
  assert.equal(staleA.count + staleB.count, 1, 'one stale in-flight claim can be recovered exactly once');
  assert.equal(await app!.accountLinkToken.count({ where: { employeeId: target.id, purpose: 'INVITE' } }), 1, 'retry does not issue a second token');
  const state = await app!.employeeInvitationDelivery.findUniqueOrThrow({ where: { tokenId: invitation.tokenId }, select: { attemptCount: true, status: true } });
  assert.deepEqual(state, { attemptCount: 3, status: 'SENDING' });
});

test('delivery outbox has only the restricted runtime privileges', { skip }, async () => {
  const privileges = await owner!.$queryRawUnsafe<{ appSelect: boolean; appInsert: boolean; appUpdate: boolean; appDelete: boolean; anonHas: boolean; authenticatedHas: boolean; serviceRoleHas: boolean }[]>(
    `SELECT has_table_privilege('awfishub_app','public."EmployeeInvitationDelivery"','SELECT') AS "appSelect",
            has_table_privilege('awfishub_app','public."EmployeeInvitationDelivery"','INSERT') AS "appInsert",
            has_table_privilege('awfishub_app','public."EmployeeInvitationDelivery"','UPDATE') AS "appUpdate",
            has_table_privilege('awfishub_app','public."EmployeeInvitationDelivery"','DELETE') AS "appDelete",
            CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN has_table_privilege('anon','public."EmployeeInvitationDelivery"','SELECT,INSERT,UPDATE,DELETE') ELSE false END AS "anonHas",
            CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN has_table_privilege('authenticated','public."EmployeeInvitationDelivery"','SELECT,INSERT,UPDATE,DELETE') ELSE false END AS "authenticatedHas",
            CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN has_table_privilege('service_role','public."EmployeeInvitationDelivery"','SELECT,INSERT,UPDATE,DELETE') ELSE false END AS "serviceRoleHas"`);
  assert.deepEqual(privileges[0], { appSelect: true, appInsert: true, appUpdate: true, appDelete: false, anonHas: false, authenticatedHas: false, serviceRoleHas: false });
});

test('expired HR invitation is rejected by redemption and deferred database audit is mandatory', { skip }, async () => {
  const expiredTarget = await makeEmployee('expired');
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
  const expired = await issueLinkToken(db(), { purpose: 'INVITE', employeeId: expiredTarget.id, issuedById: founderId, ipAddress: null, now: old });
  assert.ok(expired.ok);
  if (expired.ok) {
    const redemption = await redeemLinkToken(db(), { token: expired.token, authUser: { id: randomUUID(), email: expiredTarget.email, emailConfirmedAt: new Date().toISOString() }, ipAddress: null });
    assert.deepEqual(redemption, { ok: false, code: 'INVALID_OR_EXPIRED', reason: 'EXPIRED' });
  }

  const noAuditTarget = await makeEmployee('audit-required');
  const tokenId = randomUUID();
  const rawToken = `awl_${randomBytes(32).toString('base64url')}`;
  await assert.rejects(app!.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      `INSERT INTO public."AccountLinkToken" ("id","employeeId","tokenHash","purpose","issuedById","boundEmail","expiresAt")
       VALUES ($1::uuid,$2::uuid,$3,'INVITE',$4::uuid,$5,now()+interval '30 minutes')`,
      tokenId, noAuditTarget.id, hashLinkToken(rawToken), hrId, noAuditTarget.email.toLowerCase());
    await tx.employeeInvitationDelivery.create({ data: { tokenId, recipientEmail: noAuditTarget.email.toLowerCase(), encryptedToken: encryptInvitationToken(rawToken, TEST_ENCRYPTION_KEY) } });
  }), /transactional audit row is required/i);
  assert.equal(await owner!.accountLinkToken.count({ where: { id: tokenId } }), 0, 'missing audit rolls back token insertion');
});

test('database policy blocks HR role assignment and confirms the invitation email binding', { skip }, async () => {
  const target = await makeEmployee('assignment');
  const employeeRole = await owner!.role.findUniqueOrThrow({ where: { code: 'EMPLOYEE' }, select: { id: true } });
  await assert.rejects(app!.employeeRole.create({ data: { employeeId: target.id, roleId: employeeRole.id, assignedById: hrId, reason: 'HR is not a role assigner' } }), /lacks rbac.roles.assign/i);
  assert.equal(await app!.$queryRawUnsafe<{ hasBoundEmail: boolean }[]>(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='AccountLinkToken' AND column_name='boundEmail') AS "hasBoundEmail"`).then((rows) => rows[0]?.hasBoundEmail), true);
});
