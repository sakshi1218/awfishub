import type { NextRequest } from 'next/server';
import { requiresAuthenticatedPage } from '@/lib/auth-paths';
import { updateSession } from '@/lib/supabase/middleware';

// Refreshes Supabase sessions and gates application pages. API routes keep their own authentication
// and authorization; TDS keeps its separate session.
export async function middleware(request: NextRequest) {
  return updateSession(request, undefined, {
    requireAuthenticated: requiresAuthenticatedPage(request.nextUrl.pathname),
    redirectRootToLogin: request.nextUrl.pathname === '/',
  });
}

export const config = {
  matcher: [
    // Everything except Next.js assets, static files and the separately-authenticated TDS API.
    '/((?!_next/static|_next/image|favicon\\.ico|api/accounts/tds(?:/|$)|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)',
  ],
};
