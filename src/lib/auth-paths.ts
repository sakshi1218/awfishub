// Routes that render in the standalone authentication layout (no dashboard sidebar, navbar or
// mock identity). Exact match or a sub-path; '/link-x' or '/login-help' do NOT match.
export const AUTH_PATHS = ['/', '/login', '/link', '/auth/confirm', '/auth/set-password'] as const;

export function isAuthPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return AUTH_PATHS.some((base) => path === base || path.startsWith(`${base}/`));
}

/** APIs keep their own authorization; only non-authentication pages are gated here. */
export function requiresAuthenticatedPage(pathname: string): boolean {
  const path = pathname.toLowerCase();
  return !(path === '/api' || path.startsWith('/api/')) && !isAuthPath(pathname);
}
