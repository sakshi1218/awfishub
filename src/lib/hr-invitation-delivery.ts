import type { PrismaClient } from '@prisma/client';
import prisma from '@/lib/prisma';
import { issueLinkToken, type LinkingTx } from './account-linking';
import { decryptInvitationToken, encryptInvitationToken, getInvitationEmailConfig, createSmtpInvitationTransport, sendEmployeeInvitationEmail, InvitationDeliveryError, type InvitationMailTransport } from './hr-invitation-email';

export type HrInvitationDeliveryOutcome =
  | { ok: true; status: 'ACCEPTED' | 'SENDING'; recipientEmail: string; deliveryConfirmed: false }
  | { ok: false; code: 'NOT_FOUND' | 'NOT_ELIGIBLE' | 'ACTIVE_INVITATION' | 'NOT_CONFIGURED' | 'EXPIRED' | 'FAILED' | 'UNKNOWN'; message: string; deliveryStatus?: 'FAILED' | 'UNKNOWN' };

type DeliveryRecord = {
  tokenId: string; recipientEmail: string; encryptedToken: string | null; status: string; attemptCount: number; updatedAt: Date; acceptedAt: Date | null;
  token: { expiresAt: Date; employee: { name: string } };
};

/** Purges expired bearer-token ciphertext while retaining non-secret delivery history. */
export async function cleanupExpiredInvitationPayloads(
  client: Pick<PrismaClient, 'employeeInvitationDelivery'> = prisma,
  now = new Date(),
): Promise<number> {
  const result = await client.employeeInvitationDelivery.updateMany({
    where: { encryptedToken: { not: null }, token: { is: { purpose: 'INVITE', expiresAt: { lte: now } } } },
    data: { encryptedToken: null },
  });
  return result.count;
}

function safeIssueError(code: string): HrInvitationDeliveryOutcome {
  if (code === 'NOT_FOUND') return { ok: false, code, message: 'Employee not found.' };
  if (['EMPLOYEE_INACTIVE', 'IDENTITY_NOT_VERIFIED', 'ALREADY_LINKED', 'FORBIDDEN', 'NOT_FOUNDER'].includes(code)) return { ok: false, code: 'NOT_ELIGIBLE', message: 'This employee is not eligible for an HR invitation. Check active status, Founder identity verification, account linking, and protected access.' };
  if (code === 'CONFLICT') return { ok: false, code: 'ACTIVE_INVITATION', message: 'An active invitation already exists without HR delivery state. Ask an authorized Founder to handle it or wait for it to expire.' };
  return { ok: false, code: 'FAILED', message: 'The invitation could not be issued. Refresh onboarding status and try again.' };
}

async function findActiveDelivery(employeeId: string, now: Date): Promise<DeliveryRecord | null> {
  return prisma.employeeInvitationDelivery.findFirst({
    where: { token: { is: { employeeId, purpose: 'INVITE', usedAt: null, revokedAt: null, expiresAt: { gt: now } } } },
    orderBy: { token: { createdAt: 'desc' } },
    select: { tokenId: true, recipientEmail: true, encryptedToken: true, status: true, attemptCount: true, updatedAt: true, acceptedAt: true, token: { select: { expiresAt: true, employee: { select: { name: true } } } } },
  }) as Promise<DeliveryRecord | null>;
}

async function deliverRecord(record: DeliveryRecord, config: NonNullable<ReturnType<typeof getInvitationEmailConfig>>, transport: InvitationMailTransport, now: Date): Promise<HrInvitationDeliveryOutcome> {
  if (record.status === 'ACCEPTED') return { ok: true, status: 'ACCEPTED', recipientEmail: record.recipientEmail, deliveryConfirmed: false };
  if (record.token.expiresAt <= now) return { ok: false, code: 'EXPIRED', message: 'The invitation expired before delivery. Retry to issue a fresh invitation.' };
  if (!record.encryptedToken) return { ok: false, code: 'UNKNOWN', deliveryStatus: 'UNKNOWN', message: 'The recoverable invitation payload is unavailable. Contact the system administrator before retrying.' };
  const staleBefore = new Date(now.getTime() - 120_000);
  const claimed = await prisma.employeeInvitationDelivery.updateMany({
    where: {
      tokenId: record.tokenId,
      OR: [{ status: { in: ['PENDING', 'FAILED', 'UNKNOWN'] } }, { status: 'SENDING', updatedAt: { lt: staleBefore } }],
    },
    data: { status: 'SENDING', attemptCount: { increment: 1 }, lastAttemptAt: now, lastFailureCode: null },
  });
  if (claimed.count !== 1) {
    const current = await prisma.employeeInvitationDelivery.findUnique({ where: { tokenId: record.tokenId }, select: { status: true } });
    if (current?.status === 'ACCEPTED') return { ok: true, status: 'ACCEPTED', recipientEmail: record.recipientEmail, deliveryConfirmed: false };
    return { ok: true, status: 'SENDING', recipientEmail: record.recipientEmail, deliveryConfirmed: false };
  }

  let token: string;
  try { token = decryptInvitationToken(record.encryptedToken, config.encryptionKey); }
  catch {
    try { await prisma.employeeInvitationDelivery.update({ where: { tokenId: record.tokenId }, data: { status: 'FAILED', lastFailureCode: 'TOKEN_DECRYPTION_FAILED' } }); } catch { /* leave SENDING for safe recovery */ }
    return { ok: false, code: 'FAILED', deliveryStatus: 'FAILED', message: 'The invitation recovery key does not match the stored invitation. Restore the configured key before retrying.' };
  }

  try {
    await sendEmployeeInvitationEmail(transport, { from: config.smtp.from, ...(config.smtp.replyTo ? { replyTo: config.smtp.replyTo } : {}), recipientEmail: record.recipientEmail, name: record.token.employee.name, baseUrl: config.baseUrl, token, expiresAt: record.token.expiresAt });
  } catch (error) {
    const failureCode = error instanceof InvitationDeliveryError ? error.failureCode : 'PROVIDER_UNKNOWN';
    const ambiguous = !(error instanceof InvitationDeliveryError) || error.ambiguous;
    const status = ambiguous ? 'UNKNOWN' : 'FAILED';
    try { await prisma.employeeInvitationDelivery.update({ where: { tokenId: record.tokenId }, data: { status, lastFailureCode: failureCode } }); } catch { /* the active SENDING claim expires and is safely retried with the same token */ }
    return ambiguous
      ? { ok: false, code: 'UNKNOWN', deliveryStatus: 'UNKNOWN', message: 'The provider outcome is unknown. Retry the same invitation; a duplicate email may arrive, but the link remains single-use.' }
      : { ok: false, code: 'FAILED', deliveryStatus: 'FAILED', message: 'The email provider rejected delivery. Verify the employee email and retry, or contact the email administrator.' };
  }

  try {
    await prisma.employeeInvitationDelivery.update({ where: { tokenId: record.tokenId }, data: { status: 'ACCEPTED', acceptedAt: new Date(), lastFailureCode: null } });
    return { ok: true, status: 'ACCEPTED', recipientEmail: record.recipientEmail, deliveryConfirmed: false };
  } catch {
    // SMTP accepted the message; if this state write failed, keep the claim recoverable. A retry
    // after the stale-claim window sends the same single-use link, not a new invitation.
    return { ok: true, status: 'SENDING', recipientEmail: record.recipientEmail, deliveryConfirmed: false };
  }
}

/**
 * Issues and delivers an HR invitation. The account-link token, audit row and encrypted outbox
 * envelope are committed atomically by issueLinkToken. SMTP is called only after that transaction
 * resolves successfully. A retry reuses the same token and atomically claims one delivery attempt.
 */
export async function deliverHrInvitation(input: { employeeId: string; actorId: string; ipAddress: string | null; transport?: InvitationMailTransport; now?: Date }): Promise<HrInvitationDeliveryOutcome> {
  const config = getInvitationEmailConfig();
  if (!config) return { ok: false, code: 'NOT_CONFIGURED', message: 'Invitation email is not configured. Contact the system administrator.' };
  const now = input.now ?? new Date();
  await cleanupExpiredInvitationPayloads(prisma, now).catch(() => 0);
  let issued: Awaited<ReturnType<typeof issueLinkToken>>;
  try {
    issued = await issueLinkToken(prisma, {
      purpose: 'INVITE', employeeId: input.employeeId, issuedById: input.actorId, ipAddress: input.ipAddress, now,
      onIssued: async (tx: LinkingTx, invitation) => {
        await tx.employeeInvitationDelivery.create({ data: { tokenId: invitation.tokenId, recipientEmail: invitation.employee.email, encryptedToken: encryptInvitationToken(invitation.token, config.encryptionKey), status: 'PENDING' } });
      },
    });
  } catch {
    return { ok: false, code: 'FAILED', message: 'Invitation storage is unavailable. No email was sent; check that the HR invitation delivery migration is applied.' };
  }

  let record: DeliveryRecord | null = null;
  if (issued.ok) {
    try {
      record = await prisma.employeeInvitationDelivery.findUnique({
        where: { tokenId: issued.tokenId },
        select: { tokenId: true, recipientEmail: true, encryptedToken: true, status: true, attemptCount: true, updatedAt: true, acceptedAt: true, token: { select: { expiresAt: true, employee: { select: { name: true } } } } },
      }) as DeliveryRecord | null;
    } catch {
      // The transaction committed, but without the row there is no safe way to recover its token.
      return { ok: false, code: 'UNKNOWN', deliveryStatus: 'UNKNOWN', message: 'Invitation was recorded, but delivery state could not be read. Contact the system administrator before retrying.' };
    }
  } else if (issued.code === 'CONFLICT') {
    try { record = await findActiveDelivery(input.employeeId, now); } catch { return { ok: false, code: 'FAILED', message: 'Invitation delivery status is unavailable. Check that the HR invitation delivery migration is applied.' }; }
    if (!record) return safeIssueError(issued.code);
  } else {
    return safeIssueError(issued.code);
  }
  if (!record) return { ok: false, code: 'FAILED', message: 'Invitation delivery state is unavailable. No email was sent.' };

  const mailTransport = input.transport ?? createSmtpInvitationTransport(config);
  try { return await deliverRecord(record, config, mailTransport, now); }
  catch {
    return { ok: false, code: 'FAILED', message: 'Invitation delivery state could not be updated. Contact the system administrator before retrying.' };
  }
}

/** UI readiness check; requires both complete server configuration and the unapplied outbox table. */
export async function isHrInvitationDeliveryReady(): Promise<boolean> {
  if (!getInvitationEmailConfig()) return false;
  try {
    await prisma.$queryRaw`SELECT 1 FROM public."EmployeeInvitationDelivery" LIMIT 0`;
    return true;
  } catch { return false; }
}
