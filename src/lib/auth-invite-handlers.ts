// Invitation acceptance and password setting (Milestone 6F). Pure: the Supabase client is injected.
//
// Flow: an administrator invites a person from the Supabase dashboard. The invitation email (custom
// template) points at /auth/confirm?token_hash=...&type=invite. That page verifies only when the
// person clicks (a POST), so email link-scanners that prefetch URLs cannot consume the one-time
// code. A successful verification creates a session; the person then sets a password on
// /auth/set-password. Linking to an employee profile is a separate step (/link), so a valid invite
// alone never grants access to employee data.
import { NextResponse } from 'next/server';
import { isSameOriginRequest, NO_STORE_HEADERS } from './request-security';
import { AUTH_ERRORS } from './auth-core';

type AuthErrorLike = { name?: string; status?: number; code?: string } | null;

/** The subset of the Supabase client these handlers use (structurally typed for tests). */
export interface InviteAuthClient {
  auth: {
    verifyOtp(params: { type: 'invite' | 'recovery'; token_hash: string }): Promise<{ data: { session: unknown | null }; error: AuthErrorLike }>;
    getUser(): Promise<{ data: { user: { id: string } | null }; error: AuthErrorLike }>;
    updateUser(attributes: { password: string }): Promise<{ data: unknown; error: AuthErrorLike }>;
  };
}

export const OTP_TYPES = ['invite', 'recovery'] as const;
export type AllowedOtpType = (typeof OTP_TYPES)[number];

export const PASSWORD_LIMITS = { min: 10, maxBytes: 72, maxBodyBytes: 2048 } as const;

export const INVITE_ERRORS = {
  origin: 'Invalid request origin.',
  contentType: 'Content-Type must be application/json.',
  tooLarge: 'Request body too large.',
  invalidLink: 'This link is invalid or has expired. Ask your administrator for a new one.',
  invalidPassword: `Use a password of at least ${PASSWORD_LIMITS.min} characters (at most ${PASSWORD_LIMITS.maxBytes} bytes).`,
  weakPassword: 'This password does not meet the security requirements. Choose a stronger one.',
  samePassword: 'Choose a password different from your current one.',
  reauthenticate: 'Please open a new invitation or reset link and try again.',
  rateLimited: 'Too many attempts. Please try again later.',
  failed: 'The password could not be updated.',
} as const;

const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: NO_STORE_HEADERS });

const TOKEN_HASH_PATTERN = /^[A-Za-z0-9_-]{8,512}$/;

const isServiceError = (error: { name?: string; status?: number }) =>
  error.name === 'AuthRetryableFetchError' || (typeof error.status === 'number' && error.status >= 500);

const safeCreate = (create: () => InviteAuthClient | null): InviteAuthClient | null => {
  try {
    return create();
  } catch {
    return null;
  }
};

async function readSmallJson(request: Request): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) return { ok: false, response: json({ error: INVITE_ERRORS.contentType }, 415) };
  if (Number(request.headers.get('content-length') ?? '0') > PASSWORD_LIMITS.maxBodyBytes) {
    return { ok: false, response: json({ error: INVITE_ERRORS.tooLarge }, 413) };
  }
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return { ok: false, response: json({ error: AUTH_ERRORS.unavailable }, 400) };
  }
  if (raw.length > PASSWORD_LIMITS.maxBodyBytes) return { ok: false, response: json({ error: INVITE_ERRORS.tooLarge }, 413) };
  try {
    const body: unknown = JSON.parse(raw);
    if (body !== null && typeof body === 'object' && !Array.isArray(body)) return { ok: true, body: body as Record<string, unknown> };
  } catch {
    // fall through
  }
  return { ok: false, response: json({ error: 'Invalid request.' }, 400) };
}

/** Where to go after a successful verification. Fixed per type: no caller-controlled redirect. */
export const NEXT_PATH: Record<AllowedOtpType, string> = {
  invite: '/auth/set-password',
  recovery: '/auth/set-password',
};

/**
 * POST /api/auth/confirm — body { token_hash, type }. Verifies an invitation or password-reset
 * link with Supabase; on success the session cookies are set and the fixed next path is returned.
 */
export async function handleConfirmOtp(request: Request, deps: { createClient: () => InviteAuthClient | null }) {
  if (!isSameOriginRequest(request)) return json({ error: INVITE_ERRORS.origin }, 403);
  const parsed = await readSmallJson(request);
  if (!parsed.ok) return parsed.response;
  const { token_hash: tokenHash, type } = parsed.body;
  if (typeof tokenHash !== 'string' || !TOKEN_HASH_PATTERN.test(tokenHash) || !OTP_TYPES.includes(type as AllowedOtpType)) {
    return json({ error: INVITE_ERRORS.invalidLink }, 400);
  }

  const supabase = safeCreate(deps.createClient);
  if (!supabase) return json({ error: AUTH_ERRORS.unavailable }, 503);
  let result: Awaited<ReturnType<InviteAuthClient['auth']['verifyOtp']>>;
  try {
    result = await supabase.auth.verifyOtp({ type: type as AllowedOtpType, token_hash: tokenHash });
  } catch {
    return json({ error: AUTH_ERRORS.unavailable }, 503);
  }
  if (result.error) {
    if (result.error.status === 429 || result.error.code === 'over_request_rate_limit') return json({ error: INVITE_ERRORS.rateLimited }, 429);
    if (isServiceError(result.error)) return json({ error: AUTH_ERRORS.unavailable }, 503);
    return json({ error: INVITE_ERRORS.invalidLink }, 400); // expired, used, unknown: one answer
  }
  if (!result.data.session) return json({ error: INVITE_ERRORS.invalidLink }, 400);
  return json({ verified: true, next: NEXT_PATH[type as AllowedOtpType] }, 200);
}

/** POST /api/auth/password — body { password }. Sets the signed-in user's password. */
export async function handleSetPassword(request: Request, deps: { createClient: () => InviteAuthClient | null }) {
  if (!isSameOriginRequest(request)) return json({ error: INVITE_ERRORS.origin }, 403);
  const parsed = await readSmallJson(request);
  if (!parsed.ok) return parsed.response;
  const { password } = parsed.body;
  if (
    typeof password !== 'string' ||
    password.length < PASSWORD_LIMITS.min ||
    new TextEncoder().encode(password).length > PASSWORD_LIMITS.maxBytes ||
    password.trim().length === 0
  ) {
    return json({ error: INVITE_ERRORS.invalidPassword }, 400);
  }

  const supabase = safeCreate(deps.createClient);
  if (!supabase) return json({ error: AUTH_ERRORS.unavailable }, 503);
  try {
    const { data, error } = await supabase.auth.getUser(); // verified with the Auth server
    if (error) return isServiceError(error) ? json({ error: AUTH_ERRORS.unavailable }, 503) : json({ error: AUTH_ERRORS.unauthenticated }, 401);
    if (!data.user) return json({ error: AUTH_ERRORS.unauthenticated }, 401);

    const updated = await supabase.auth.updateUser({ password });
    if (updated.error) {
      const { status, code } = updated.error;
      if (status === 429 || code === 'over_request_rate_limit') return json({ error: INVITE_ERRORS.rateLimited }, 429);
      if (isServiceError(updated.error)) return json({ error: AUTH_ERRORS.unavailable }, 503);
      if (code === 'weak_password') return json({ error: INVITE_ERRORS.weakPassword }, 400);
      if (code === 'same_password') return json({ error: INVITE_ERRORS.samePassword }, 400);
      if (code === 'reauthentication_needed' || code === 'reauth_nonce_missing' || code === 'session_not_found' || code === 'session_expired') {
        return json({ error: INVITE_ERRORS.reauthenticate }, 401);
      }
      return json({ error: INVITE_ERRORS.failed }, 400);
    }
  } catch {
    return json({ error: AUTH_ERRORS.unavailable }, 503);
  }
  return json({ passwordSet: true }, 200);
}
