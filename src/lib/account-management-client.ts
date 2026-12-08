// Browser-side client for the Founder Account Management page (Milestone 6G-2).
// Typed wrappers over the existing APIs; every response shape is validated before use, so a
// malformed or unexpected response becomes a safe error instead of a crash. No React here, and
// `fetch` is injectable, so it is testable offline.
//
// Token safety: the one-time invitation link exists only in the value returned by
// issueInvitation(). Nothing here stores, caches or logs it.

import { fetchSessionIdentity } from './session-identity-client';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type ErrorKind = 'unauthenticated' | 'forbidden' | 'not-found' | 'invalid' | 'conflict' | 'rate-limited' | 'unavailable' | 'network' | 'malformed';
export type ApiError = { ok: false; kind: ErrorKind; status: number; message: string };
export type ApiResult<T> = { ok: true; data: T } | ApiError;

export interface PendingLink {
  purpose: string;
  expiresAt: string;
}

export interface EmployeeAccount {
  employeeId: string;
  employeeCode: string;
  name: string;
  email: string;
  employeeStatus: string;
  linked: boolean;
  pendingLink: PendingLink | null;
}

export interface Invitation {
  /** Absolute one-time URL. Keep in memory only; never persist or log it. */
  url: string;
  expiresAt: string;
}

export type SessionState =
  | { kind: 'founder'; name: string }
  | { kind: 'signed-out' }
  | { kind: 'not-linked' }
  | { kind: 'not-founder'; name: string }
  | { kind: 'unavailable' };

export const UNLINK_REASON = { min: 10, max: 500 } as const;

const GENERIC: Record<ErrorKind, string> = {
  unauthenticated: 'Your session has ended. Please sign in again.',
  forbidden: 'This action requires Founder access.',
  'not-found': 'Employee not found.',
  invalid: 'The request was not accepted.',
  conflict: 'The request conflicted with the current state. Refresh and try again.',
  'rate-limited': 'Too many requests. Please wait and try again.',
  unavailable: 'The service is temporarily unavailable. Please try again later.',
  network: 'Could not reach the server. Check your connection and try again.',
  malformed: 'The server returned an unexpected response.',
};

const kindForStatus = (status: number): ErrorKind => {
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not-found';
  if (status === 409) return 'conflict';
  if (status === 429) return 'rate-limited';
  if (status >= 500) return 'unavailable';
  return 'invalid';
};

const fail = (kind: ErrorKind, status = 0, message?: string): ApiError => ({ ok: false, kind, status, message: message ?? GENERIC[kind] });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isIsoDate = (value: unknown): value is string => isString(value) && !Number.isNaN(Date.parse(value));

/** Server error messages are fixed, user-safe strings; anything odd falls back to a generic one. */
const serverMessage = (body: unknown, kind: ErrorKind) => {
  const message = isRecord(body) ? body.error : undefined;
  return isString(message) && message.length > 0 && message.length <= 200 ? message : GENERIC[kind];
};

async function call(fetchImpl: FetchLike, url: string, init: RequestInit = {}): Promise<ApiResult<unknown>> {
  let response: Response;
  try {
    response = await fetchImpl(url, { credentials: 'same-origin', cache: 'no-store', ...init });
  } catch {
    return fail('network');
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    if (response.ok) return fail('malformed', response.status);
  }
  if (!response.ok) {
    const kind = kindForStatus(response.status);
    return fail(kind, response.status, serverMessage(body, kind));
  }
  return { ok: true, data: body };
}

const jsonInit = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

const employeePath = (employeeId: string, leaf: 'link-token' | 'auth-link') => `/api/admin/employees/${encodeURIComponent(employeeId)}/${leaf}`;

// ---------- session ----------

/** UX gate only: the server enforces Founder access on every admin endpoint. */
/**
 * Phase 8.3: the page gate uses the REAL identity from /api/me, and "Founder" means an active FOUNDER role in RBAC
 * (never the legacy Employee.role field). Display only: the admin APIs authorize every request on the server.
 */
export async function fetchSession(fetchImpl: FetchLike = fetch): Promise<SessionState> {
  const state = await fetchSessionIdentity(fetchImpl);
  if (state.kind !== 'signed-in') return state;
  const { identity } = state;
  return identity.isFounder && identity.employee.status === 'ACTIVE'
    ? { kind: 'founder', name: identity.employee.name }
    : { kind: 'not-founder', name: identity.employee.name };
}

// ---------- list ----------

function parseEmployee(value: unknown): EmployeeAccount | null {
  if (!isRecord(value)) return null;
  const { employeeId, employeeCode, name, email, employeeStatus, linked, pendingLink } = value;
  if (![employeeId, employeeCode, name, email, employeeStatus].every(isString) || typeof linked !== 'boolean') return null;
  let pending: PendingLink | null = null;
  if (pendingLink !== null) {
    if (!isRecord(pendingLink) || !isString(pendingLink.purpose) || !isIsoDate(pendingLink.expiresAt)) return null;
    pending = { purpose: pendingLink.purpose, expiresAt: pendingLink.expiresAt };
  }
  // Copy only known fields: nothing unexpected is carried into the UI.
  return { employeeId: employeeId as string, employeeCode: employeeCode as string, name: name as string, email: email as string, employeeStatus: employeeStatus as string, linked, pendingLink: pending };
}

export async function listEmployeeAccounts(fetchImpl: FetchLike = fetch): Promise<ApiResult<EmployeeAccount[]>> {
  const result = await call(fetchImpl, '/api/admin/employees/link-status');
  if (!result.ok) return result;
  const list = isRecord(result.data) ? result.data.employees : undefined;
  if (!Array.isArray(list)) return fail('malformed', 200);
  const employees: EmployeeAccount[] = [];
  for (const item of list) {
    const parsed = parseEmployee(item);
    if (!parsed) return fail('malformed', 200);
    employees.push(parsed);
  }
  return { ok: true, data: employees };
}

// ---------- actions ----------

const LINK_PATH_PATTERN = /^\/link#token=awl_[A-Za-z0-9_-]{43}$/;

/** Issues a one-time invitation. No body is sent (expectedAuthUserId is not used here). */
export async function issueInvitation(employeeId: string, origin: string, fetchImpl: FetchLike = fetch): Promise<ApiResult<Invitation>> {
  const result = await call(fetchImpl, employeePath(employeeId, 'link-token'), { method: 'POST' });
  if (!result.ok) return result;
  const data = isRecord(result.data) ? result.data : {};
  if (!isString(data.linkPath) || !LINK_PATH_PATTERN.test(data.linkPath) || !isIsoDate(data.expiresAt)) return fail('malformed', 201);
  let url: URL;
  try {
    url = new URL(data.linkPath, origin);
  } catch {
    return fail('malformed', 201);
  }
  if (url.origin !== new URL(origin).origin) return fail('malformed', 201);
  return { ok: true, data: { url: url.toString(), expiresAt: data.expiresAt } };
}

export async function revokeInvitation(employeeId: string, fetchImpl: FetchLike = fetch): Promise<ApiResult<{ revoked: number }>> {
  const result = await call(fetchImpl, employeePath(employeeId, 'link-token'), { method: 'DELETE' });
  if (!result.ok) return result;
  const revoked = isRecord(result.data) ? result.data.revoked : undefined;
  if (typeof revoked !== 'number' || !Number.isInteger(revoked) || revoked < 0) return fail('malformed', 200);
  return { ok: true, data: { revoked } };
}

export function validateUnlinkReason(reason: string): string | null {
  const length = reason.trim().length;
  if (length < UNLINK_REASON.min) return `Enter a reason of at least ${UNLINK_REASON.min} characters.`;
  if (length > UNLINK_REASON.max) return `Keep the reason under ${UNLINK_REASON.max} characters.`;
  return null;
}

export async function unlinkEmployeeAccount(employeeId: string, reason: string, fetchImpl: FetchLike = fetch): Promise<ApiResult<{ unlinked: true }>> {
  const invalid = validateUnlinkReason(reason);
  if (invalid) return fail('invalid', 0, invalid);
  const result = await call(fetchImpl, employeePath(employeeId, 'auth-link'), jsonInit('DELETE', { reason: reason.trim() }));
  if (!result.ok) return result;
  if (!isRecord(result.data) || result.data.unlinked !== true) return fail('malformed', 200);
  return { ok: true, data: { unlinked: true } };
}

// ---------- view helpers ----------

export type AccountFilter = 'all' | 'linked' | 'unlinked' | 'pending';

export function filterAccounts(accounts: EmployeeAccount[], query: string, filter: AccountFilter): EmployeeAccount[] {
  const q = query.trim().toLowerCase();
  return accounts.filter((a) => {
    if (filter === 'linked' && !a.linked) return false;
    if (filter === 'unlinked' && a.linked) return false;
    if (filter === 'pending' && !a.pendingLink) return false;
    return !q || a.employeeCode.toLowerCase().includes(q) || a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q);
  });
}

export function summarize(accounts: EmployeeAccount[]) {
  return {
    total: accounts.length,
    linked: accounts.filter((a) => a.linked).length,
    unlinked: accounts.filter((a) => !a.linked).length,
    pending: accounts.filter((a) => a.pendingLink !== null).length,
  };
}

/** Invitations can be issued only to ACTIVE, unlinked employees (the server enforces the same). */
export const canInvite = (a: EmployeeAccount) => !a.linked && a.employeeStatus === 'ACTIVE';
