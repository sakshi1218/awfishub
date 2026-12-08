// Request guards for state-changing auth endpoints. Pure (Web Request API only).

/**
 * Strict same-origin check for cookie-authenticated POSTs (CSRF defence):
 * - an Origin header is required and must equal the request's own origin (scheme + host + port);
 * - when the browser sends Sec-Fetch-Site, it must be "same-origin".
 * Behind a proxy (e.g. Render) the request URL must reflect the public origin; verify on deploy.
 */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin || origin === 'null') return false;

  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite !== null && fetchSite !== 'same-origin') return false;

  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;
