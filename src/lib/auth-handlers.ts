// Login / logout / identity handlers with injected dependencies (testable offline).
// Route files in src/app/api/auth/* wire them to the real Supabase server client and cookies.
// No Prisma or next/headers imports here.

import { NextResponse } from 'next/server';
import type { AuthFailure, AuthResolution } from './auth-core';
import { AUTH_ERRORS } from './auth-core';
import { getSupabaseCookieOptions, isSupabaseAuthCookieName } from './supabase/config';
import { isSameOriginRequest, NO_STORE_HEADERS } from './request-security';

/** Minimal Supabase auth surface used by these handlers; the real client satisfies it. */
export interface SupabaseAuthClient {
  auth: {
    signInWithPassword: (credentials: { email: string; password: string }) => Promise<{
      data: { session: unknown | null };
      error: { name?: string; status?: number; code?: string } | null;
    }>;
    signOut: (options: { scope: 'local' }) => Promise<{ error: unknown }>;
  };
}

export interface CookieJar {
  getAll: () => { name: string; value: string }[];
  set: (name: string, value: string, options: Record<string, unknown>) => void;
}

export const LOGIN_LIMITS = { maxBodyBytes: 4096, maxEmail: 254, maxPassword: 200 } as const;

export const LOGIN_ERRORS = {
  origin: 'Invalid request origin.',
  contentType: 'Content-Type must be application/json.',
  tooLarge: 'Request body too large.',
  invalidInput: 'A valid email and password are required.',
  invalidCredentials: 'Invalid email or password.',
  rateLimited: 'Too many sign-in attempts. Please try again later.',
} as const;

const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: NO_STORE_HEADERS });

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const safeCreate = (create: () => SupabaseAuthClient | null): SupabaseAuthClient | null => {
  try {
    return create();
  } catch {
    return null;
  }
};

export function authFailureResponse(result: AuthFailure) {
  return json({ error: result.error }, result.status);
}

/** POST /api/auth/login: Supabase email + password sign-in. Generic failures, no enumeration. */
export async function handleLogin(request: Request, deps: { createClient: () => SupabaseAuthClient | null }) {
  if (!isSameOriginRequest(request)) return json({ error: LOGIN_ERRORS.origin }, 403);

  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) return json({ error: LOGIN_ERRORS.contentType }, 415);

  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (declaredLength > LOGIN_LIMITS.maxBodyBytes) return json({ error: LOGIN_ERRORS.tooLarge }, 413);

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return json({ error: LOGIN_ERRORS.invalidInput }, 400);
  }
  if (raw.length > LOGIN_LIMITS.maxBodyBytes) return json({ error: LOGIN_ERRORS.tooLarge }, 413);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: LOGIN_ERRORS.invalidInput }, 400);
  }
  const { email, password } = (body ?? {}) as { email?: unknown; password?: unknown };
  if (typeof email !== 'string' || typeof password !== 'string') return json({ error: LOGIN_ERRORS.invalidInput }, 400);
  const normalizedEmail = email.trim();
  if (
    normalizedEmail.length > LOGIN_LIMITS.maxEmail ||
    !EMAIL_PATTERN.test(normalizedEmail) ||
    password.length === 0 ||
    password.length > LOGIN_LIMITS.maxPassword
  ) {
    return json({ error: LOGIN_ERRORS.invalidInput }, 400);
  }

  const supabase = safeCreate(deps.createClient);
  if (!supabase) return json({ error: AUTH_ERRORS.unavailable }, 503);

  let result: Awaited<ReturnType<SupabaseAuthClient['auth']['signInWithPassword']>>;
  try {
    result = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
  } catch {
    return json({ error: AUTH_ERRORS.unavailable }, 503);
  }

  if (result.error) {
    const { status, code, name } = result.error;
    if (status === 429 || code === 'over_request_rate_limit') return json({ error: LOGIN_ERRORS.rateLimited }, 429);
    if (name === 'AuthRetryableFetchError' || (typeof status === 'number' && status >= 500)) {
      return json({ error: AUTH_ERRORS.unavailable }, 503);
    }
    // Wrong password, unknown user, unconfirmed email, banned user...: one indistinguishable answer.
    return json({ error: LOGIN_ERRORS.invalidCredentials }, 401);
  }
  if (!result.data.session) return json({ error: LOGIN_ERRORS.invalidCredentials }, 401);

  // Session cookies were written by the Supabase client; no tokens or profile data in the body.
  return json({ authenticated: true }, 200);
}

/** POST /api/auth/logout: signs out this session and clears every Supabase auth cookie. Idempotent. */
export async function handleLogout(
  request: Request,
  deps: { createClient: () => SupabaseAuthClient | null; cookies: CookieJar },
) {
  if (!isSameOriginRequest(request)) return json({ error: LOGIN_ERRORS.origin }, 403);

  // Expire local session cookies before contacting Supabase, so remote latency cannot hold the
  // browser on the signed-in page. The cookie changes are sent with this response.
  const expire = { ...getSupabaseCookieOptions(), maxAge: 0 };
  for (const { name } of deps.cookies.getAll()) {
    if (isSupabaseAuthCookieName(name)) deps.cookies.set(name, '', expire);
  }

  // Best-effort server-side sign-out. Bound the wait so an unreachable Auth service cannot
  // prevent the response (and cookie expiry) from reaching the browser.
  const supabase = safeCreate(deps.createClient);
  if (supabase) {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        supabase.auth.signOut({ scope: 'local' }).then(() => undefined),
        new Promise<void>((resolve) => { timeout = setTimeout(resolve, 1000); }),
      ]);
    } catch {
      // The local cookies are already expired; remote sign-out is best effort.
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
    }
  }

  return json({ signedOut: true }, 200);
}

/** GET /api/auth/me: the verified caller's minimal employee profile. */
export async function handleMe(resolve: () => Promise<AuthResolution>) {
  let result: AuthResolution;
  try {
    result = await resolve();
  } catch {
    return json({ error: AUTH_ERRORS.unavailable }, 503);
  }
  if (!result.ok) return authFailureResponse(result);
  return json({ user: result.user, employee: result.employee }, 200);
}
