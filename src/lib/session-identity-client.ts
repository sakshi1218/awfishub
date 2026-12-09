// Phase 8.3: browser-side reader for GET /api/me (the REAL signed-in identity). No React; `fetch` is injectable so it
// is testable offline. The response is validated field by field; anything unexpected becomes 'unavailable'.
//
// This is the ONLY source of real identity in the UI. It never reads or writes localStorage, never sends an employee
// id or role, and its result is for display: every API authorizes each request on the server regardless.

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface SessionIdentity {
  employee: { id: string; employeeId: string; name: string; designation: string; status: string; departmentId: string | null };
  eligible: boolean;
  isFounder: boolean;
  roles: string[];
  bundles: string[];
  capabilities: Record<string, string[]>;
  departmentGrants: Record<string, string[]>;
}

export type SessionIdentityState =
  | { kind: 'signed-in'; identity: SessionIdentity }
  | { kind: 'signed-out' }
  | { kind: 'not-linked' }
  | { kind: 'unavailable' };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(isString);
const isStringArrayRecord = (v: unknown): v is Record<string, string[]> => isRecord(v) && Object.values(v).every(isStringArray);

/** Validates a 200 body from /api/me. Returns null for anything malformed (fail closed). */
export function parseSessionIdentity(body: unknown): SessionIdentity | null {
  if (!isRecord(body) || body.authenticated !== true) return null;
  const e = body.employee;
  if (!isRecord(e) || !isString(e.id) || !isString(e.employeeId) || !isString(e.name) || !isString(e.designation) || !isString(e.status)) return null;
  if (!(e.departmentId === null || isString(e.departmentId))) return null;
  if (typeof body.eligible !== 'boolean' || typeof body.isFounder !== 'boolean') return null;
  if (!isStringArray(body.roles) || !isStringArray(body.bundles)) return null;
  if (!isStringArrayRecord(body.capabilities) || !isStringArrayRecord(body.departmentGrants)) return null;
  return {
    employee: { id: e.id, employeeId: e.employeeId, name: e.name, designation: e.designation, status: e.status, departmentId: e.departmentId as string | null },
    eligible: body.eligible,
    // An ineligible account is never shown as a Founder, whatever the payload says.
    isFounder: body.eligible && body.isFounder,
    roles: [...body.roles],
    bundles: [...body.bundles],
    capabilities: body.eligible ? { ...body.capabilities } : {},
    departmentGrants: body.eligible ? { ...body.departmentGrants } : {},
  };
}

/** One GET /api/me with the browser's own session cookie. Sends nothing else. */
async function readSessionIdentity(fetchImpl: FetchLike): Promise<SessionIdentityState> {
  let response: Response;
  try {
    response = await fetchImpl('/api/me', { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
  } catch {
    return { kind: 'unavailable' };
  }
  if (response.status === 401) return { kind: 'signed-out' };
  if (response.status === 403) return { kind: 'not-linked' };
  if (!response.ok) return { kind: 'unavailable' };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { kind: 'unavailable' };
  }
  const identity = parseSessionIdentity(body);
  return identity ? { kind: 'signed-in', identity } : { kind: 'unavailable' };
}

/** Retry a transient identity outage once before showing the unavailable state. */
export async function fetchSessionIdentity(fetchImpl: FetchLike = fetch): Promise<SessionIdentityState> {
  const first = await readSessionIdentity(fetchImpl);
  if (first.kind !== 'unavailable') return first;
  await new Promise((resolve) => setTimeout(resolve, 250));
  return readSessionIdentity(fetchImpl);
}

/** Ends the current browser session through the same-origin server logout route. */
export async function logoutSession(fetchImpl: FetchLike = fetch): Promise<void> {
  const response = await fetchImpl('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Sign-out failed with status ${response.status}.`);
}

/** Display helper: does the REAL identity hold `permission` (any scope or department grant)? UI hints only. */
export function identityHolds(identity: SessionIdentity | null, permission: string): boolean {
  if (!identity || !identity.eligible) return false;
  return (identity.capabilities[permission]?.length ?? 0) > 0 || (identity.departmentGrants[permission]?.length ?? 0) > 0;
}
