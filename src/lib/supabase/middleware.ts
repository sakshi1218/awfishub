import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { signInPathFor } from '@/lib/return-path';
import {
  getSupabaseCookieOptions,
  getSupabasePublicConfig,
  isSupabaseAuthCookieName,
  type SupabasePublicConfig,
} from './config';

type CookieToSet = { name: string; value: string; options?: Record<string, unknown> };

/** Minimal client surface used here; the real @supabase/ssr client satisfies it. */
export interface SessionRefreshClient {
  auth: { getUser: () => Promise<unknown> };
}

export interface UpdateSessionOptions {
  requireAuthenticated?: boolean;
  redirectRootToLogin?: boolean;
}

export interface UpdateSessionDeps {
  getConfig: () => SupabasePublicConfig | null;
  createClient: (
    config: SupabasePublicConfig,
    cookies: {
      getAll: () => { name: string; value: string }[];
      setAll: (cookies: CookieToSet[], headers?: Record<string, string>) => void;
    },
  ) => SessionRefreshClient;
}

const defaultDeps: UpdateSessionDeps = {
  getConfig: () => getSupabasePublicConfig(),
  createClient: (config, cookies) =>
    createServerClient(config.url, config.anonKey, { cookieOptions: getSupabaseCookieOptions(), cookies }),
};

/**
 * Refreshes Supabase cookies. When `requireAuthenticated` is enabled, redirects unauthenticated
 * page requests to login; callers must leave APIs and public auth routes ungated.
 */
export async function updateSession(
  request: NextRequest,
  deps: UpdateSessionDeps = defaultDeps,
  options: UpdateSessionOptions = {},
) {
  let response = NextResponse.next({ request });
  const { requireAuthenticated = false, redirectRootToLogin = false } = options;
  const rootRedirect = () => {
    const redirect = NextResponse.redirect(new URL('/login', request.url));
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    redirect.headers.set('Cache-Control', 'private, no-store');
    return redirect;
  };
  const loginRedirect = () => {
    const destination = `${request.nextUrl.pathname}${request.nextUrl.search}`;
    const redirect = NextResponse.redirect(new URL(signInPathFor(destination), request.url));
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    redirect.headers.set('Cache-Control', 'private, no-store');
    return redirect;
  };

  const config = deps.getConfig();
  if (!config) return requireAuthenticated ? loginRedirect() : redirectRootToLogin ? rootRedirect() : response;

  // No Supabase session cookie: nothing to refresh, and no call to the Auth server.
  if (!request.cookies.getAll().some(({ name }) => isSupabaseAuthCookieName(name))) {
    return requireAuthenticated ? loginRedirect() : redirectRootToLogin ? rootRedirect() : response;
  }

  let authenticated = false;
  try {
    const supabase = deps.createClient(config, {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        // Make refreshed cookies visible to the rest of this request, then to the browser.
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
      },
    });
    // Validates the session with the Auth server and refreshes an expired access token.
    const result = await supabase.auth.getUser();
    if (result && typeof result === 'object') {
      const { data, error } = result as { data?: { user?: unknown }; error?: unknown };
      if (!error && data?.user && typeof data.user === 'object' && 'id' in data.user) {
        const id = (data.user as { id?: unknown }).id;
        authenticated = typeof id === 'string' && id.length > 0;
      }
    }
  } catch {
    // A refresh failure never authorizes a page request; APIs still enforce their own auth.
  }

  if (requireAuthenticated && !authenticated) return loginRedirect();
  // `/` is both the public entry point and the signed-in home dashboard. Keep an authenticated
  // session on the dashboard; send only signed-out or unverifiable sessions to the login page.
  if (redirectRootToLogin && !authenticated) return rootRedirect();
  return response;
}
