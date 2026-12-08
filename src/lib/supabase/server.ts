import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getSupabaseCookieOptions, getSupabasePublicConfig } from './config';

/**
 * Server-side Supabase client bound to the current request's cookies (Next.js 14 App Router).
 * Uses only the public anon/publishable key; the user's session cookie supplies identity.
 * Returns null when Supabase is not configured, so callers fail closed.
 * Must only be called inside a request scope (route handler, server action, server component).
 */
export function createSupabaseServerClient() {
  const config = getSupabasePublicConfig();
  if (!config) return null;

  const cookieStore = cookies();

  return createServerClient(config.url, config.anonKey, {
    cookieOptions: getSupabaseCookieOptions(),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Components cannot write cookies. Route handlers and server actions can;
          // session refresh for page requests will be handled by middleware in a later milestone.
        }
      },
    },
  });
}
