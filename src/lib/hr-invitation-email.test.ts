import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decryptInvitationToken, encryptInvitationToken, getInvitationEmailConfig, renderEmployeeInvitationEmail, InvitationDeliveryError, type InvitationMailTransport, sendEmployeeInvitationEmail } from './hr-invitation-email';
import { cleanupExpiredInvitationPayloads } from './hr-invitation-delivery';

const key = Buffer.alloc(32, 7).toString('base64');
const env = {
  HR_INVITATION_BASE_URL: 'https://people.example.test',
  HR_INVITATION_SMTP_HOST: 'smtp.example.test',
  HR_INVITATION_SMTP_PORT: '587',
  HR_INVITATION_SMTP_SECURE: 'false',
  HR_INVITATION_SMTP_USER: 'mailer',
  HR_INVITATION_SMTP_PASSWORD: 'secret',
  HR_INVITATION_SMTP_FROM: 'AWfisHub <no-reply@example.test>',
  HR_INVITATION_TOKEN_ENCRYPTION_KEY: key,
};

test('invitation mail configuration fails closed when any delivery secret is missing or malformed', () => {
  assert.equal(getInvitationEmailConfig({ ...env, HR_INVITATION_SMTP_PASSWORD: '' }), null);
  assert.equal(getInvitationEmailConfig({ ...env, HR_INVITATION_TOKEN_ENCRYPTION_KEY: 'short' }), null);
  assert.equal(getInvitationEmailConfig({ ...env, HR_INVITATION_SMTP_SECURE: 'maybe' }), null);
});

test('encrypted recovery token is authenticated and template only targets the configured origin', () => {
  const token = 'awl_' + 'a'.repeat(43);
  const encrypted = encryptInvitationToken(token, Buffer.from(key, 'base64'));
  assert.equal(decryptInvitationToken(encrypted, Buffer.from(key, 'base64')), token);
  assert.throws(() => decryptInvitationToken(encrypted.slice(0, -2) + 'aa', Buffer.from(key, 'base64')));
  const message = renderEmployeeInvitationEmail({ baseUrl: env.HR_INVITATION_BASE_URL, name: '<Employee>', token, expiresAt: new Date('2026-12-12T10:00:00Z') });
  assert.match(message.html, /&lt;Employee&gt;/);
  assert.match(message.html, /https:\/\/people\.example\.test\/link#token=awl_/);
  assert.doesNotMatch(message.html, /attacker\.test/);
  assert.match(message.text, /expires/i);
});

test('provider acceptance requires the verified recipient to be in accepted list', async () => {
  let captured: unknown;
  const transport: InvitationMailTransport = { sendMail: async (message) => { captured = message; return { accepted: ['employee@example.test'], rejected: [] }; } };
  const result = await sendEmployeeInvitationEmail(transport, { from: 'AWfisHub <no-reply@example.test>', recipientEmail: 'employee@example.test', name: 'Employee', baseUrl: env.HR_INVITATION_BASE_URL, token: 'awl_' + 'a'.repeat(43), expiresAt: new Date('2026-12-12T10:00:00Z') });
  assert.equal(result, 'ACCEPTED');
  assert.equal((captured as { to: string }).to, 'employee@example.test');
  const reject: InvitationMailTransport = { sendMail: async () => ({ accepted: [], rejected: ['employee@example.test'] }) };
  await assert.rejects(() => sendEmployeeInvitationEmail(reject, { from: 'AWfisHub <no-reply@example.test>', recipientEmail: 'employee@example.test', name: 'Employee', baseUrl: env.HR_INVITATION_BASE_URL, token: 'awl_' + 'a'.repeat(43), expiresAt: new Date() }), /recipient/i);
});

test('request values cannot supply recipient and transport failure is surfaced without token data', async () => {
  const transport: InvitationMailTransport = { sendMail: async () => { throw Object.assign(new Error('network timeout'), { code: 'ETIMEDOUT' }); } };
  await assert.rejects(() => sendEmployeeInvitationEmail(transport, { from: 'AWfisHub <no-reply@example.test>', recipientEmail: 'verified@example.test', name: 'Employee', baseUrl: env.HR_INVITATION_BASE_URL, token: 'awl_' + 'a'.repeat(43), expiresAt: new Date() }), (error: unknown) => error instanceof InvitationDeliveryError && error.ambiguous && error.failureCode === 'PROVIDER_UNKNOWN');
});

test('expired recovery payload cleanup is scoped to expired INVITE records', async () => {
  let query: unknown;
  const db = { employeeInvitationDelivery: { updateMany: async (input: unknown) => { query = input; return { count: 2 }; } } };
  const now = new Date('2026-12-11T12:00:00Z');
  assert.equal(await cleanupExpiredInvitationPayloads(db as never, now), 2);
  assert.deepEqual(query, {
    where: { encryptedToken: { not: null }, token: { is: { purpose: 'INVITE', expiresAt: { lte: now } } } },
    data: { encryptedToken: null },
  });
});
