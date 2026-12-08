// Supabase public configuration (URL + anon/publishable key). Pure: no Next.js or Prisma imports,
// and no Node-only globals, so it also runs in the Edge runtime (middleware).
// Only public values are read here. A service-role / secret key is never used by this app's
// request path; if one is placed in these variables by mistake, configuration is rejected.

export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
}

type Env = Record<string, string | undefined>;

const base64UrlDecode = (value: string): string => {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
};

const decodeJwtRole = (key: string): string | null => {
  const parts = key.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(base64UrlDecode(parts[1])) as { role?: unknown };
    return typeof payload.role === 'string' ? payload.role : null;
  } catch {
    return null;
  }
};

/** True when the key is a Supabase secret / service-role key, which must never be used here. */
export const isPrivilegedSupabaseKey = (key: string): boolean =>
  key.startsWith('sb_secret_') || decodeJwtRole(key) === 'service_role';

/**
 * Returns the public Supabase config, or null when it is missing or unsafe (fail closed).
 * Never logs or returns the key in an error.
 */
export function getSupabasePublicConfig(env: Env = process.env): SupabasePublicConfig | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const isLocalHttp = parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLocalHttp) return null;

  if (isPrivilegedSupabaseKey(anonKey)) return null;

  return { url: parsed.origin, anonKey };
}

/**
 * Options for the Supabase session cookies (merged by @supabase/ssr over its defaults).
 * httpOnly: this app has no browser-side Supabase client; the session is only read on the server.
 */
export const getSupabaseCookieOptions = (env: Env = process.env) => ({
  path: '/',
  sameSite: 'lax' as const,
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
});

/** Supabase Auth session cookies, including chunked (`.0`, `.1`) and PKCE verifier cookies. */
export const isSupabaseAuthCookieName = (name: string): boolean =>
  /^sb-[A-Za-z0-9_-]+-auth-token(?:-code-verifier)?(?:\.\d+)?$/.test(name);
