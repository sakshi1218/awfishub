import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import nodemailer from 'nodemailer';

export type InvitationEmailConfig = {
  baseUrl: string;
  smtp: { host: string; port: number; secure: boolean; user: string; password: string; from: string; replyTo?: string };
  encryptionKey: Buffer;
};

export function getInvitationEmailConfig(env: Record<string, string | undefined> = process.env): InvitationEmailConfig | null {
  const base = env.HR_INVITATION_BASE_URL?.trim();
  const host = env.HR_INVITATION_SMTP_HOST?.trim();
  const port = Number(env.HR_INVITATION_SMTP_PORT);
  const secureValue = env.HR_INVITATION_SMTP_SECURE;
  const user = env.HR_INVITATION_SMTP_USER;
  const password = env.HR_INVITATION_SMTP_PASSWORD;
  const from = env.HR_INVITATION_SMTP_FROM?.trim();
  const keyText = env.HR_INVITATION_TOKEN_ENCRYPTION_KEY;
  if (!base || !host || !Number.isInteger(port) || port < 1 || port > 65535
      || (secureValue !== 'true' && secureValue !== 'false') || !user || !password || !from || !keyText) return null;
  let baseUrl: URL;
  try { baseUrl = new URL(base); } catch { return null; }
  const localHttp = baseUrl.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(baseUrl.hostname);
  if ((!localHttp && baseUrl.protocol !== 'https:') || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash || baseUrl.pathname !== '/') return null;
  if ([host, user, password, from].some((value) => /[\r\n]/.test(value))) return null;
  let encryptionKey: Buffer;
  try { encryptionKey = Buffer.from(keyText, 'base64'); } catch { return null; }
  if (encryptionKey.length !== 32 || encryptionKey.toString('base64') !== keyText) return null;
  const replyTo = env.HR_INVITATION_SMTP_REPLY_TO?.trim();
  if (replyTo && /[\r\n]/.test(replyTo)) return null;
  return { baseUrl: baseUrl.origin, smtp: { host, port, secure: secureValue === 'true', user, password, from, ...(replyTo ? { replyTo } : {}) }, encryptionKey };
}

/** AES-256-GCM at-rest protection for the one-time token needed to retry the same invitation. */
export function encryptInvitationToken(token: string, key: Buffer): string {
  if (key.length !== 32) throw new Error('Invitation encryption key is invalid.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${ciphertext.toString('base64url')}`;
}

export function decryptInvitationToken(envelope: string, key: Buffer): string {
  const [version, ivText, tagText, cipherText, extra] = envelope.split('.');
  if (version !== 'v1' || !ivText || !tagText || !cipherText || extra !== undefined || key.length !== 32) throw new Error('Invitation ciphertext is invalid.');
  const iv = Buffer.from(ivText, 'base64url');
  const tag = Buffer.from(tagText, 'base64url');
  const ciphertext = Buffer.from(cipherText, 'base64url');
  if (iv.length !== 12 || tag.length !== 16 || ciphertext.length < 16) throw new Error('Invitation ciphertext is invalid.');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
export function renderEmployeeInvitationEmail(input: { baseUrl: string; name: string; token: string; expiresAt: Date }) {
  const url = `${input.baseUrl}/link#token=${encodeURIComponent(input.token)}`;
  const name = escapeHtml(input.name);
  const expiry = input.expiresAt.toUTCString();
  const safeUrl = escapeHtml(url);
  return {
    subject: 'Your AWfisHub employee account invitation',
    text: `Hello ${input.name},\n\nYour AWfisHub employee profile is ready to link to your account. Sign in with your verified work email, then open this single-use link:\n\n${url}\n\nThis link expires ${expiry}. If you did not expect this invitation, contact your HR team.\n\nAWfisHub`,
    html: `<!doctype html><html><body style="margin:0;background:#f4f5f2;font-family:Arial,sans-serif;color:#20221f"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px"><tr><td align="center"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden"><tr><td style="background:#272923;padding:24px 32px;color:#fff;font-size:20px;font-weight:700">AWfisHub</td></tr><tr><td style="padding:32px"><p style="margin:0 0 16px">Hello ${name},</p><h1 style="font-size:24px;margin:0 0 16px">Your employee account invitation</h1><p style="line-height:1.6">Your AWfisHub employee profile is ready to link to your account. Sign in with your verified work email, then use the button below.</p><p style="margin:28px 0"><a href="${safeUrl}" style="display:inline-block;background:#496b47;color:#fff;text-decoration:none;padding:13px 20px;border-radius:8px;font-weight:700">Link employee profile</a></p><p style="font-size:13px;line-height:1.6;color:#5f655c">This single-use link expires ${escapeHtml(expiry)}. If you did not expect this invitation, contact your HR team.</p><p style="font-size:13px;color:#5f655c">If you need to set up your sign-in first, use the separate account setup email sent by your administrator.</p></td></tr></table></td></tr></table></body></html>`,
  };
}

export interface InvitationMailTransport {
  sendMail(message: { from: string; to: string; replyTo?: string; subject: string; text: string; html: string }): Promise<{ accepted?: (string | { address?: string })[]; rejected?: unknown[] }>;
}

export class InvitationDeliveryError extends Error {
  constructor(readonly failureCode: 'RECIPIENT_REJECTED' | 'PROVIDER_UNKNOWN', readonly ambiguous: boolean) {
    super(failureCode === 'RECIPIENT_REJECTED' ? 'The email provider rejected the recipient.' : 'The email provider outcome is unknown. Retry the same invitation.');
  }
}

export async function sendEmployeeInvitationEmail(
  transport: InvitationMailTransport,
  input: { from: string; replyTo?: string; recipientEmail: string; name: string; baseUrl: string; token: string; expiresAt: Date },
): Promise<'ACCEPTED'> {
  const message = renderEmployeeInvitationEmail(input);
  try {
    const result = await transport.sendMail({ from: input.from, to: input.recipientEmail, ...(input.replyTo ? { replyTo: input.replyTo } : {}), ...message });
    const accepted = (result.accepted ?? []).some((recipient) => (typeof recipient === 'string' ? recipient : recipient.address ?? '').toLowerCase() === input.recipientEmail.toLowerCase());
    if (!accepted) throw new InvitationDeliveryError('RECIPIENT_REJECTED', false);
    return 'ACCEPTED';
  } catch (error) {
    if (error instanceof InvitationDeliveryError) throw error;
    // SMTP can lose the final response after the server accepted the message. Preserve the same token
    // and report an ambiguous outcome; the next attempt may deliver a duplicate copy, never a new link.
    throw new InvitationDeliveryError('PROVIDER_UNKNOWN', true);
  }
}

export function createSmtpInvitationTransport(config: InvitationEmailConfig): InvitationMailTransport {
  const transport = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    requireTLS: !config.smtp.secure,
    auth: { user: config.smtp.user, pass: config.smtp.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    logger: false,
    debug: false,
  });
  return { sendMail: (message) => transport.sendMail(message) };
}
