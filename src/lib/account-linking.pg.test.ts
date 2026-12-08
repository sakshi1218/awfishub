// Real-PostgreSQL integration and concurrency tests for src/lib/account-linking.ts.
// Opt-in only: skipped unless AWFISHUB_PG_TEST_URL is set, and refuses any target other than the
// disposable local database awfishub_migration_check. It writes test rows into that database.
//
// Milestone 8.0: account-link administration is authorized by RBAC (accounts.link.manage, rbac_is_founder), not by
// the legacy Employee.role text. Every employee this suite creates has an RBT-AL-* employeeId (the H0 invariant
// excludes RBT-* rows). Founders receive the protected FOUNDER role through the documented system procedure
// (assignedById NULL) and lose it the same way (revokedById NULL) in cleanup, which also runs in after() so it happens
// even when an assertion fails. Assignment history is never deleted (it cannot be). Only RBT-AL-* rows are changed.
// Milestone 8.1l: employeeIds are RBT-AL-<run>-*; every employee is recorded in a run-scoped PgFixtureLedger and the reset
// and cleanup touch exactly the recorded ids (never earlier runs' RBT-AL-* rows). after() also revokes every live link
// token, role and grant of those employees, deactivates and unlinks them. AuditLog rows stay (append-only).
// Run this file on its own (not in parallel with rbac-privileges.pg.test.ts).
//   AWFISHUB_PG_TEST_URL=<postgresql://...localhost:5432/awfishub_migration_check> \
//     node --import tsx --test src/lib/account-linking.pg.test.ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { assertFixturesClean, checkPgTestUrl, connectPgTest, PgFixtureLedger, pgTestSkip, PG_TEST_ENV } from './pg-test-harness';
import {
  issueLinkToken,
  redeemLinkToken,
  revokeLinkTokens,
  unlinkEmployee,
  generateLinkToken,
  type LinkingDb,
  type LinkingTx,
  type RedeemResult,
  type UnlinkResult,
} from './account-linking';

// Protected harness (H0-R1): the URL is validated before connecting (exact database, localhost,
// plain non-reserved owner login, no extra parameters) and the live session is verified
// (database, login, port, not superuser) before any statement runs.
const rawUrl = process.env[PG_TEST_ENV.owner];
const targetUrl = rawUrl ? checkPgTestUrl('owner', rawUrl, { connectionLimit: 20 }) : undefined;

const skip = pgTestSkip(process.env, ['owner']);
let prisma: PrismaClient;
const ledger = new PgFixtureLedger('account-linking');

before(async () => {
  if (!targetUrl) return;
  prisma = await connectPgTest('owner', targetUrl);
});
after(async () => {
  if (!prisma) return;
  try {
    await retireTestFounders();
    const report = await ledger.cleanup(prisma);
    console.log(`# cleanup ${JSON.stringify(report)}`);
    assertFixturesClean(report);
  } finally {
    await prisma.$disconnect();
  }
});

// ---------- helpers ----------

const tag = () => randomUUID().slice(0, 8);

const PREFIX = 'RBT-AL-';

async function makeEmployee(opts: { role?: string; email?: string; authUserId?: string | null; status?: string } = {}) {
  const code = ledger.code(PREFIX);
  const t = code.slice(PREFIX.length);
  const id = ledger.trackEmployee(randomUUID()); // registered before the INSERT
  const created = await prisma.employee.create({
    data: {
      id,
      employeeId: code,
      identityVerifiedAt: new Date(), // verified, so it can hold RBAC roles (database eligibility rule)
      name: `PG Test ${t}`,
      email: opts.email ?? `pgt-${t}@example.test`,
      designation: 'Test',
      role: opts.role ?? 'EMPLOYEE',
      status: opts.status ?? 'ACTIVE',
      authUserId: opts.authUserId ?? null,
    },
    select: { id: true, email: true },
  });
  return created;
}

/** Protected FOUNDER role through the documented system procedure (assignedById NULL). */
async function assignFounderRole(employeeId: string) {
  await prisma.$executeRaw`
    INSERT INTO public."EmployeeRole" ("id", "employeeId", "roleId", "assignedById", "reason", "validFrom")
    SELECT ${randomUUID()}::uuid, ${employeeId}::uuid, r."id", NULL, 'account-linking pg test Founder (system procedure)', now() - interval '1 second'
    FROM public."Role" r WHERE r."code" = 'FOUNDER'`;
}

/** An ACTIVE, verified RBAC Founder; linked unless stated otherwise. */
async function makeRbacFounder(opts: { linked?: boolean } = {}) {
  const founder = await makeEmployee({ authUserId: opts.linked === false ? null : randomUUID() });
  await assignFounderRole(founder.id);
  return founder;
}

/**
 * Cleanup and per-scenario reset, limited to this suite's RBT-AL-* employees: revokes their active FOUNDER roles through
 * the system procedure (revokedById NULL), then deactivates and unlinks every RBT-AL-* Founder (RBAC history or legacy
 * text). Nothing is deleted; no other employee is touched.
 */
async function retireTestFounders() {
  await prisma.$executeRaw`
    UPDATE public."EmployeeRole" er SET "revokedAt" = now(), "revokedById" = NULL, "revokeReason" = 'account-linking pg test cleanup (system procedure)'
    FROM public."Employee" e, public."Role" r
    WHERE er."employeeId" = e."id" AND r."id" = er."roleId" AND r."code" = 'FOUNDER' AND er."revokedAt" IS NULL
      AND e."id" = ANY(${ledger.employees as string[]}::uuid[])`;
  await prisma.$executeRaw`
    UPDATE public."Employee" e SET "status" = 'INACTIVE', "authUserId" = NULL
    WHERE e."id" = ANY(${ledger.employees as string[]}::uuid[])
      AND (e."role" = 'FOUNDER' OR EXISTS (SELECT 1 FROM public."EmployeeRole" er JOIN public."Role" r ON r."id" = er."roleId"
                                          WHERE er."employeeId" = e."id" AND r."code" = 'FOUNDER')) `;
}

const confirmedUser = (email: string, id: string = randomUUID()) => ({ id, email, emailConfirmedAt: '2026-12-04T00:00:00Z' });

/** Releases all waiters once `parties` have arrived; fails instead of hanging. */
function barrier(parties: number, timeoutMs = 4000) {
  let arrived = 0;
  let release!: () => void;
  const open = new Promise<void>((resolve) => (release = resolve));
  return async () => {
    arrived++;
    if (arrived >= parties) release();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('barrier timeout')), timeoutMs);
    });
    try {
      await Promise.race([open, timeout]);
    } finally {
      clearTimeout(timer);
    }
  };
}

type HookPoint =
  | { model: 'employee' | 'accountLinkToken'; method: string; wait: () => Promise<void> }
  | { model: '$queryRaw'; wait: () => Promise<void> };

/**
 * Real Prisma client as LinkingDb, but the first call of the hooked point inside each transaction
 * (a model method, or the raw row-lock statement) waits at `wait` first, so concurrent
 * transactions are forced to reach that point together. `isolationLevel` overrides the module's.
 */
function interleaved(hook: HookPoint, isolationLevel?: Prisma.TransactionIsolationLevel): LinkingDb {
  return {
    $transaction: (fn, options) =>
      prisma.$transaction(
        (tx) => {
          let fired = false;
          const gate = async () => {
            if (!fired) {
              fired = true;
              await hook.wait();
            }
          };
          const rawQuery = tx.$queryRaw.bind(tx) as unknown as (...a: unknown[]) => Promise<unknown>;
          const view: Record<string, unknown> = {
            employee: tx.employee,
            accountLinkToken: tx.accountLinkToken,
            auditLog: tx.auditLog,
            $queryRaw: rawQuery,
          };
          if (hook.model === '$queryRaw') {
            view.$queryRaw = async (...args: unknown[]) => {
              await gate();
              return rawQuery(...args);
            };
          } else {
            const method = hook.method;
            view[hook.model] = new Proxy(tx[hook.model] as unknown as Record<string, unknown>, {
              get(obj, prop) {
                const value = obj[prop as string];
                if (typeof value !== 'function') return value;
                const call = (value as (...a: unknown[]) => unknown).bind(obj);
                return prop === method ? async (...args: unknown[]) => { await gate(); return call(...args); } : call;
              },
            });
          }
          return fn(view as unknown as LinkingTx);
        },
        { ...options, ...(isolationLevel ? { isolationLevel } : {}) },
      ),
  };
}

const db = (): LinkingDb => prisma;

async function issueInvite(employeeId: string, founderId: string) {
  const issued = await issueLinkToken(db(), { purpose: 'INVITE', employeeId, issuedById: founderId, ipAddress: null });
  assert.ok(issued.ok, `issue failed: ${JSON.stringify(issued)}`);
  return issued;
}

const linkedFounder = () => makeRbacFounder();

// ---------- end-to-end on real PostgreSQL ----------

test('pg: full flow — bootstrap, invite, redeem, revoke, unlink (sequential)', { skip }, async () => {
  await retireTestFounders();
  // 8.3: the CLI bootstrap decides from RBAC only. A legacy role text FOUNDER without the RBAC role is refused.
  const legacyOnly = await makeEmployee({ role: 'FOUNDER' });
  assert.deepEqual(
    await issueLinkToken(db(), { purpose: 'BOOTSTRAP', employeeId: legacyOnly.id, expectedAuthUserId: randomUUID(), ipAddress: null }),
    { ok: false, code: 'NOT_FOUNDER' });
  // The Founder first receives the protected FOUNDER role through the system procedure, then the bootstrap link.
  const founder = await makeEmployee({ role: 'EMPLOYEE' }); // legacy text is irrelevant
  await assignFounderRole(founder.id);
  const founderAuth = confirmedUser(founder.email.toUpperCase());

  const boot = await issueLinkToken(db(), { purpose: 'BOOTSTRAP', employeeId: founder.id, expectedAuthUserId: founderAuth.id, ipAddress: null });
  assert.ok(boot.ok, `bootstrap failed: ${JSON.stringify(boot)}`);
  assert.deepEqual(await redeemLinkToken(db(), { token: boot.token, authUser: founderAuth, ipAddress: '10.0.0.1' }), { ok: true, employeeId: founder.id });

  // A second, still-unlinked RBAC Founder cannot be bootstrapped once any RBAC Founder is linked.
  const secondFounder = await makeEmployee();
  await assignFounderRole(secondFounder.id);
  const again = await issueLinkToken(db(), { purpose: 'BOOTSTRAP', employeeId: secondFounder.id, expectedAuthUserId: randomUUID(), ipAddress: null });
  assert.deepEqual(again, { ok: false, code: 'BOOTSTRAP_COMPLETED' });

  const staff = await makeEmployee();
  const first = await issueInvite(staff.id, founder.id);
  const revoked = await revokeLinkTokens(db(), { employeeId: staff.id, actorId: founder.id, ipAddress: null });
  assert.deepEqual(revoked, { ok: true, revoked: 1 });
  const staffAuth = confirmedUser(staff.email);
  const afterRevoke = await redeemLinkToken(db(), { token: first.token, authUser: staffAuth, ipAddress: null });
  assert.deepEqual(afterRevoke, { ok: false, code: 'INVALID_OR_EXPIRED', reason: 'REVOKED' });

  const second = await issueInvite(staff.id, founder.id);
  assert.deepEqual(await redeemLinkToken(db(), { token: second.token, authUser: staffAuth, ipAddress: null }), { ok: true, employeeId: staff.id });
  const reuse = await redeemLinkToken(db(), { token: second.token, authUser: confirmedUser(staff.email), ipAddress: null });
  assert.equal(reuse.ok, false);

  assert.deepEqual(
    await unlinkEmployee(db(), { employeeId: staff.id, actorId: founder.id, reason: 'Integration test unlink', ipAddress: null }),
    { ok: true },
  );
  const row = await prisma.employee.findUnique({ where: { id: staff.id }, select: { authUserId: true } });
  assert.equal(row?.authUserId, null);

  const audits = await prisma.auditLog.findMany({ where: { entityId: { in: [founder.id, staff.id] } }, select: { action: true, details: true, ipAddress: true } });
  const actions = audits.map((a) => a.action).sort();
  assert.deepEqual(actions, ['ACCOUNT_LINK', 'ACCOUNT_LINK', 'ACCOUNT_UNLINK', 'LINK_TOKEN_ISSUE', 'LINK_TOKEN_ISSUE', 'LINK_TOKEN_ISSUE', 'LINK_TOKEN_REVOKE']);
  for (const audit of audits) {
    for (const secret of [boot.token, first.token, second.token]) {
      assert.ok(!(audit.details ?? '').includes(secret), 'plaintext token must not be audited');
      assert.ok(!(audit.details ?? '').includes(secret.slice(4, 20)), 'token fragment must not be audited');
    }
    assert.notEqual(audit.ipAddress, '127.0.0.1', 'column default must never be used');
  }
  const stored = await prisma.accountLinkToken.findMany({ where: { employeeId: { in: [founder.id, staff.id] } }, select: { tokenHash: true } });
  for (const { tokenHash } of stored) assert.match(tokenHash, /^[0-9a-f]{64}$/);
});

// ---------- CHECK constraints ----------

test('pg: CHECK constraints reject invalid token rows written directly', { skip }, async () => {
  const employee = await makeEmployee();
  const base = { employeeId: employee.id, expiresAt: new Date(Date.now() + 60_000) };
  const attempts: Array<[string, Prisma.AccountLinkTokenUncheckedCreateInput]> = [
    ['AccountLinkToken_purpose_check', { ...base, tokenHash: generateLinkToken().tokenHash, purpose: 'OTHER' }],
    ['AccountLinkToken_bootstrap_check', { ...base, tokenHash: generateLinkToken().tokenHash, purpose: 'BOOTSTRAP' }],
    ['AccountLinkToken_bootstrap_check', { ...base, tokenHash: generateLinkToken().tokenHash, purpose: 'BOOTSTRAP', expectedAuthUserId: randomUUID(), issuedById: employee.id }],
    ['AccountLinkToken_used_pair_check', { ...base, tokenHash: generateLinkToken().tokenHash, purpose: 'INVITE', usedAt: new Date() }],
    ['AccountLinkToken_used_pair_check', { ...base, tokenHash: generateLinkToken().tokenHash, purpose: 'INVITE', usedByAuthUserId: randomUUID() }],
  ];
  for (const [constraint, data] of attempts) {
    await assert.rejects(prisma.accountLinkToken.create({ data }), (error: Error) => {
      assert.match(error.message, new RegExp(constraint));
      return true;
    }, constraint);
  }
  const valid = await prisma.accountLinkToken.create({
    data: { ...base, tokenHash: generateLinkToken().tokenHash, purpose: 'BOOTSTRAP', expectedAuthUserId: randomUUID() },
    select: { id: true },
  });
  assert.ok(valid.id);
});

// ---------- concurrency ----------

test('pg: two transactions redeeming one token, both past the read — exactly one links', { skip }, async () => {
  const founder = await linkedFounder();
  const staff = await makeEmployee();
  const { token } = await issueInvite(staff.id, founder.id);
  const wait = barrier(2);
  // Both transactions have read the token as unused before either tries to consume it.
  const raced = interleaved({ model: 'accountLinkToken', method: 'updateMany', wait });
  const users = [confirmedUser(staff.email), confirmedUser(staff.email)];
  const results = await Promise.all(users.map((authUser) => redeemLinkToken(raced, { token, authUser, ipAddress: null })));

  const winners = results.filter((r): r is Extract<RedeemResult, { ok: true }> => r.ok);
  assert.equal(winners.length, 1, JSON.stringify(results));
  assert.deepEqual(results.find((r) => !r.ok), { ok: false, code: 'INVALID_OR_EXPIRED', reason: 'CONSUMED_CONCURRENTLY' });
  const winnerIndex = results.findIndex((r) => r.ok);
  const row = await prisma.employee.findUnique({ where: { id: staff.id }, select: { authUserId: true } });
  assert.equal(row?.authUserId, users[winnerIndex].id);
  assert.equal(await prisma.auditLog.count({ where: { action: 'ACCOUNT_LINK', entityId: staff.id } }), 1);
});

test('pg: eight unsynchronised redemptions of one token — exactly one links', { skip }, async () => {
  const founder = await linkedFounder();
  const staff = await makeEmployee();
  const { token } = await issueInvite(staff.id, founder.id);
  const users = Array.from({ length: 8 }, () => confirmedUser(staff.email));
  const results = await Promise.all(users.map((authUser) => redeemLinkToken(db(), { token, authUser, ipAddress: null })));
  assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
  for (const r of results) {
    if (!r.ok) {
      assert.equal(r.code, 'INVALID_OR_EXPIRED');
      assert.ok(r.code === 'INVALID_OR_EXPIRED' && ['USED', 'CONSUMED_CONCURRENTLY'].includes(r.reason), JSON.stringify(r));
    }
  }
  const tokenRow = await prisma.accountLinkToken.findFirst({ where: { employeeId: staff.id }, select: { usedAt: true, usedByAuthUserId: true } });
  const row = await prisma.employee.findUnique({ where: { id: staff.id }, select: { authUserId: true } });
  assert.ok(tokenRow?.usedAt);
  assert.equal(tokenRow?.usedByAuthUserId, row?.authUserId);
  assert.equal(await prisma.auditLog.count({ where: { action: 'ACCOUNT_LINK', entityId: staff.id } }), 1);
});

test('pg: one Auth user racing two tokens for two employees — unique index lets only one link', { skip }, async () => {
  const founder = await linkedFounder();
  // The employee email column is case-sensitive unique; redemption compares case-insensitively,
  // so one Auth user can legitimately match both rows. This is the race the unique index must stop.
  const lower = `race-${tag()}@example.test`;
  const a = await makeEmployee({ email: lower });
  const b = await makeEmployee({ email: lower.toUpperCase() });
  const ta = await issueInvite(a.id, founder.id);
  const tb = await issueInvite(b.id, founder.id);
  const authUser = confirmedUser(lower);
  const wait = barrier(2);
  // Both have consumed their own token and are about to set authUserId.
  const raced = interleaved({ model: 'employee', method: 'updateMany', wait });
  const results = await Promise.all([
    redeemLinkToken(raced, { token: ta.token, authUser, ipAddress: null }),
    redeemLinkToken(raced, { token: tb.token, authUser, ipAddress: null }),
  ]);

  assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
  assert.deepEqual(results.find((r) => !r.ok), { ok: false, code: 'CALLER_ALREADY_LINKED' });
  assert.equal(await prisma.employee.count({ where: { authUserId: authUser.id } }), 1);
  const loserId = results[0].ok ? b.id : a.id;
  const loserToken = await prisma.accountLinkToken.findFirst({ where: { employeeId: loserId }, select: { usedAt: true, usedByAuthUserId: true } });
  assert.equal(loserToken?.usedAt, null, 'loser token consumption must be rolled back');
  assert.equal(loserToken?.usedByAuthUserId, null);
  assert.equal(await prisma.auditLog.count({ where: { action: 'ACCOUNT_LINK', entityId: loserId } }), 0);
});

async function founderPair() {
  await retireTestFounders();
  return [await linkedFounder(), await linkedFounder()] as const;
}

/** Founder 1 unlinks Founder 2 while Founder 2 unlinks Founder 1. */
function crossUnlink(dbFor: LinkingDb, f1: { id: string }, f2: { id: string }) {
  return Promise.allSettled([
    unlinkEmployee(dbFor, { employeeId: f2.id, actorId: f1.id, reason: 'Concurrent unlink test A', ipAddress: null }),
    unlinkEmployee(dbFor, { employeeId: f1.id, actorId: f2.id, reason: 'Concurrent unlink test B', ipAddress: null }),
  ]);
}

/** ACTIVE, linked RBAC Founders among this suite's employees (the others were retired by founderPair). */
const linkedFounderCount = async () =>
  Number((await prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM public."Employee" e
    WHERE e."id" = ANY(${ledger.employees as string[]}::uuid[]) AND e."status" = 'ACTIVE' AND e."authUserId" IS NOT NULL AND public.rbac_is_founder(e."id")`)[0].n);

const describeSettled = (s: PromiseSettledResult<UnlinkResult>) =>
  s.status === 'fulfilled' ? JSON.stringify(s.value) : `rejected: ${(s.reason as Error).message.match(/code: "(\w+)"/)?.[1] ?? (s.reason as Error).message.slice(0, 80)}`;

/** Exactly one unlink succeeds, the other is a reported (never thrown) refusal, one Founder stays linked. */
async function assertSingleWinner(settled: PromiseSettledResult<UnlinkResult>[], f1: { id: string }, f2: { id: string }, allowedLoserCodes: string[]) {
  const outcomes = settled.map(describeSettled);
  assert.ok(settled.every((s) => s.status === 'fulfilled'), `no call may throw: ${outcomes.join(' | ')}`);
  const values = settled.map((s) => (s as PromiseFulfilledResult<UnlinkResult>).value);
  assert.equal(values.filter((v) => v.ok).length, 1, outcomes.join(' | '));
  const loser = values.find((v) => !v.ok) as Exclude<UnlinkResult, { ok: true }>;
  assert.ok(allowedLoserCodes.includes(loser.code), outcomes.join(' | '));
  assert.equal(await linkedFounderCount(), 1);
  assert.equal(await prisma.auditLog.count({ where: { action: 'ACCOUNT_UNLINK', entityId: { in: [f1.id, f2.id] } } }), 1);
  return outcomes;
}

test('pg: two Founders unlinking each other at the same instant — one succeeds, the other gets CONFLICT', { skip }, async () => {
  const [f1, f2] = await founderPair();
  // Both transactions reach the row-lock statement together; one must queue behind the other.
  const settled = await crossUnlink(interleaved({ model: '$queryRaw', wait: barrier(2) }), f1, f2);
  const outcomes = await assertSingleWinner(settled, f1, f2, ['CONFLICT']);
  console.log('synchronised cross-unlink outcomes:', outcomes);
});

test('pg: repeated unsynchronised cross-unlinks never throw and always keep one Founder linked', { skip }, async () => {
  const seen: string[] = [];
  for (let round = 0; round < 10; round++) {
    const [f1, f2] = await founderPair();
    const settled = await crossUnlink(db(), f1, f2);
    // A loser that started after the winner committed sees its own link gone: FORBIDDEN.
    const outcomes = await assertSingleWinner(settled, f1, f2, ['CONFLICT', 'FORBIDDEN']);
    seen.push(outcomes.find((o) => o !== '{"ok":true}')!);
  }
  console.log('unsynchronised loser outcomes:', seen);
});

test('pg: an inactive Founder cannot unlink the last active linked Founder', { skip }, async () => {
  const [f1, f2] = await founderPair();
  assert.deepEqual(await unlinkEmployee(db(), { employeeId: f2.id, actorId: f1.id, reason: 'Sequential unlink test', ipAddress: null }), { ok: true });
  // The database never lets an INACTIVE employee hold a role, so an 'inactive Founder' is an INACTIVE, linked employee
  // with legacy FOUNDER text: it has no RBAC authority (and would have none even if active).
  const last = await makeEmployee({ role: 'FOUNDER', authUserId: randomUUID(), status: 'INACTIVE' });
  // f1 is now the only ACTIVE linked Founder; an inactive Founder cannot act.
  assert.deepEqual(await unlinkEmployee(db(), { employeeId: f1.id, actorId: last.id, reason: 'Should be refused', ipAddress: null }), { ok: false, code: 'FORBIDDEN' });
  assert.equal(await linkedFounderCount(), 1);
});

// ---------- Milestone 8.0: in-transaction RBAC authority on real PostgreSQL ----------

test('pg 8.0: ELEVATED_DIRECTOR may administer staff but not a Founder; legacy FOUNDER text grants nothing; LAST_FOUNDER counts RBAC only', { skip }, async () => {
  await retireTestFounders();
  const founder = await makeRbacFounder();
  const elevated = await makeEmployee({ authUserId: randomUUID() });
  const legacy = await makeEmployee({ role: 'FOUNDER', authUserId: randomUUID() }); // legacy text only: no RBAC role
  const staff = await makeEmployee();
  // The protected ELEVATED_DIRECTOR bundle, granted by the Founder (the only grantor the database allows).
  await prisma.$executeRaw`
    INSERT INTO public."EmployeeBundleGrant" ("id", "employeeId", "bundleId", "grantedById", "reason", "validFrom")
    SELECT ${randomUUID()}::uuid, ${elevated.id}::uuid, b."id", ${founder.id}::uuid, 'account-linking pg test ELEVATED_DIRECTOR', now() - interval '1 second'
    FROM public."PermissionBundle" b WHERE b."code" = 'ELEVATED_DIRECTOR'`;
  try {
    const audits = () => prisma.auditLog.count({ where: { entityId: founder.id } });
    const before = await audits();
    // Allowed on a non-Founder.
    assert.equal((await issueLinkToken(db(), { purpose: 'INVITE', employeeId: staff.id, issuedById: elevated.id, ipAddress: null })).ok, true);
    // Refused on the Founder (inside the transaction): no write, no audit row.
    assert.deepEqual(await issueLinkToken(db(), { purpose: 'INVITE', employeeId: founder.id, issuedById: elevated.id, ipAddress: null }), { ok: false, code: 'FORBIDDEN' });
    assert.deepEqual(await revokeLinkTokens(db(), { employeeId: founder.id, actorId: elevated.id, ipAddress: null }), { ok: false, code: 'FORBIDDEN' });
    assert.deepEqual(await unlinkEmployee(db(), { employeeId: founder.id, actorId: elevated.id, reason: 'ELEVATED must not unlink the Founder', ipAddress: null }), { ok: false, code: 'FORBIDDEN' });
    assert.equal(await audits(), before);
    assert.notEqual((await prisma.employee.findUnique({ where: { id: founder.id }, select: { authUserId: true } }))?.authUserId, null);
    // Legacy FOUNDER text, linked and ACTIVE, has no authority.
    assert.deepEqual(await issueLinkToken(db(), { purpose: 'INVITE', employeeId: staff.id, issuedById: legacy.id, ipAddress: null }), { ok: false, code: 'FORBIDDEN' });

    // LAST_FOUNDER: once the only RBAC Founder loses the role (system procedure), the linked legacy-text employee does
    // not count, so an unlink by ELEVATED_DIRECTOR is refused and rolled back.
    const linkedStaff = await makeEmployee({ authUserId: randomUUID() });
    await prisma.$executeRaw`
      UPDATE public."EmployeeRole" er SET "revokedAt" = now(), "revokedById" = NULL, "revokeReason" = 'pg 8.0 LAST_FOUNDER scenario (system procedure)'
      FROM public."Role" r WHERE r."id" = er."roleId" AND r."code" = 'FOUNDER' AND er."employeeId" = ${founder.id}::uuid AND er."revokedAt" IS NULL`;
    assert.equal(await linkedFounderCount(), 0, 'no RBAC Founder left among this suite\'s employees');
    assert.deepEqual(await unlinkEmployee(db(), { employeeId: linkedStaff.id, actorId: elevated.id, reason: 'Would leave no linked Founder', ipAddress: null }), { ok: false, code: 'LAST_FOUNDER' });
    assert.notEqual((await prisma.employee.findUnique({ where: { id: linkedStaff.id }, select: { authUserId: true } }))?.authUserId, null, 'rolled back');
  } finally {
    // Cleanup, guaranteed: an active Founder revokes the protected bundle (only a Founder may), then the suite reset
    // revokes every RBT-AL-* FOUNDER role through the system procedure.
    const active = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM public."EmployeeRole" er JOIN public."Role" r ON r."id" = er."roleId"
      WHERE er."employeeId" = ${founder.id}::uuid AND r."code" = 'FOUNDER' AND er."revokedAt" IS NULL`;
    if (Number(active[0].n) === 0) await assignFounderRole(founder.id);
    await prisma.$executeRaw`
      UPDATE public."EmployeeBundleGrant" SET "revokedAt" = now(), "revokedById" = ${founder.id}::uuid, "revokeReason" = 'account-linking pg test cleanup'
      WHERE "employeeId" = ${elevated.id}::uuid AND "revokedAt" IS NULL`;
    await retireTestFounders();
  }
});
