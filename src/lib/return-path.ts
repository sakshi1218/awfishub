// M3: the post-sign-in destination. Pure and Edge-safe (used by the middleware and the login page).
//
// Only a same-site, absolute PATH is accepted ("/tasks?tab=mine"). Anything else falls back to "/":
// absolute or protocol-relative URLs ("https://x", "//x", "/\x"), backslashes, control characters or whitespace,
// encoded slashes/backslashes that could be re-read as a host, other schemes ("javascript:"), over-long values,
// and the sign-in page itself (no redirect loop). Never a security boundary on its own: every page request is
// still checked by the middleware and every API by the server.

// `/` is the public sign-in entry point, so authenticated users must land on the dashboard route.
export const DEFAULT_RETURN_PATH = '/dashboard';
export const RETURN_PATH_PARAM = 'next';
const MAX_RETURN_PATH = 2048;
const SIGN_IN_PATH = '/login';
const SAFE_ORIGIN = 'https://awfishub.invalid';

export function safeReturnPath(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_RETURN_PATH) return DEFAULT_RETURN_PATH;
  if (!raw.startsWith('/') || raw.startsWith('//')) return DEFAULT_RETURN_PATH;
  // Backslashes are treated as slashes by browsers ("/\evil.com"); whitespace and control characters are stripped.
  if (/[\\\s\u0000-\u001f\u007f]/.test(raw)) return DEFAULT_RETURN_PATH;
  // Encoded slashes or backslashes right after the leading slash ("/%2F%2Fevil.com", "/%5Cevil.com").
  if (/^\/(%2f|%5c)/i.test(raw)) return DEFAULT_RETURN_PATH;

  let parsed: URL;
  try {
    parsed = new URL(raw, SAFE_ORIGIN);
  } catch {
    return DEFAULT_RETURN_PATH;
  }
  if (parsed.origin !== SAFE_ORIGIN || !parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) {
    return DEFAULT_RETURN_PATH;
  }
  const path = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
  if (path === SIGN_IN_PATH || path.startsWith(`${SIGN_IN_PATH}/`)) return DEFAULT_RETURN_PATH;

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/** The sign-in URL for a signed-out visitor of `pathAndQuery` (the return path is kept only when it is safe). */
export function signInPathFor(pathAndQuery: string): string {
  const next = safeReturnPath(pathAndQuery);
  return next === DEFAULT_RETURN_PATH ? SIGN_IN_PATH : `${SIGN_IN_PATH}?${RETURN_PATH_PARAM}=${encodeURIComponent(next)}`;
}

/** Resolves the optional login query parameter to a safe same-site destination. */
export function postLoginDestination(search: string): string {
  return safeReturnPath(new URLSearchParams(search).get(RETURN_PATH_PARAM));
}
