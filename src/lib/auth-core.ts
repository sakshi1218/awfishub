// Identity resolution for requireUser(). Pure: dependencies are injected so it can be tested
// without Next.js, Supabase or a database. The ONLY identity link is Employee.authUserId,
// matched against the Supabase Auth user id verified by the Auth server. Email is never used,
// and no employee id from a request (params, query or body) is ever accepted.

import { isUuid } from './ids';
import { hasDemoCode } from './demo-identity';

/** Minimal Employee fields exposed to route handlers. No contact details, balances or notes. */
export const AUTH_EMPLOYEE_SELECT = {
  id: true,
  employeeId: true,
  name: true,
  designation: true,
  role: true,
  status: true,
  departmentId: true,
  department: { select: { name: true } },
  leaveBalanceCasual: true,
  leaveBalanceSick: true,
  leaveBalancePrivilege: true,
} as const;

export interface AuthEmployee {
  id: string;
  employeeId: string;
  name: string;
  designation: string;
  role: string;
  status: string;
  departmentId: string | null;
  department?: { name: string } | null;
  leaveBalanceCasual?: number;
  leaveBalanceSick?: number;
  leaveBalancePrivilege?: number;
}

export interface AuthUser {
  id: string;
}

export interface SupabaseUserResult {
  user: { id: string } | null;
  error: { name?: string; status?: number } | null;
}

export interface AuthDeps {
  /** Verifies the session with Supabase Auth; null when Supabase is not configured. */
  getVerifiedUser: (() => Promise<SupabaseUserResult>) | null;
  /** Looks up an employee strictly by Employee.authUserId. */
  findEmployeeByAuthUserId: (authUserId: string) => Promise<AuthEmployee | null>;
  /**
   * Phase 8.3 G5: the DATABASE environment decision (public.awfishub_is_development). Asked only for demo
   * identities. Missing, throwing or anything but true: not development (the demo identity is refused).
   */
  isDevelopmentEnvironment?: () => Promise<boolean>;
}

export type AuthFailureStatus = 401 | 403 | 503;

export type AuthSuccess = { ok: true; user: AuthUser; employee: AuthEmployee };
export type AuthFailure = { ok: false; status: AuthFailureStatus; error: string };
export type AuthResolution = AuthSuccess | AuthFailure;

export const AUTH_ERRORS = {
  unavailable: 'Authentication is temporarily unavailable.',
  unauthenticated: 'This action requires an authenticated session.',
  noEmployee: 'Your account is not linked to an active employee profile.',
  demoOutsideDevelopment: 'Demo accounts are available only in the development environment.',
} as const;

const fail = (status: AuthFailureStatus, error: string): AuthFailure => ({ ok: false, status, error });

/** Auth-server or network trouble: fail closed as 503 rather than claiming the user is signed out. */
const isServiceError = (error: { name?: string; status?: number }) =>
  error.name === 'AuthRetryableFetchError' || (typeof error.status === 'number' && error.status >= 500);

export async function resolveAuthenticatedEmployee(deps: AuthDeps): Promise<AuthResolution> {
  // 1. Missing configuration: fail closed.
  if (!deps.getVerifiedUser) return fail(503, AUTH_ERRORS.unavailable);

  // 2. Server-side session verification.
  let result: SupabaseUserResult;
  try {
    result = await deps.getVerifiedUser();
  } catch {
    return fail(503, AUTH_ERRORS.unavailable);
  }
  if (result.error) {
    return isServiceError(result.error) ? fail(503, AUTH_ERRORS.unavailable) : fail(401, AUTH_ERRORS.unauthenticated);
  }
  if (!result.user || !isUuid(result.user.id)) return fail(401, AUTH_ERRORS.unauthenticated);

  const authUserId = result.user.id;

  // 3. Employee mapping by authUserId only.
  let employee: AuthEmployee | null;
  try {
    employee = await deps.findEmployeeByAuthUserId(authUserId);
  } catch {
    return fail(503, AUTH_ERRORS.unavailable);
  }

  // 4. Authenticated but not linked (or deactivated): forbidden.
  if (!employee || employee.status === 'INACTIVE') return fail(403, AUTH_ERRORS.noEmployee);

  // 5. Phase 8.3 G5: a demo employee code (DEMO-) acts only where the database is marked development. Fail closed on
  //    any doubt; non-demo codes never reach this query. Email is not read here (it is never identity): the database
  //    requires DEMO- and @awfishub.test together, with one exact real-employee exception; RBAC/TDS repeat that policy.
  if (hasDemoCode(employee.employeeId)) {
    let development = false;
    try {
      development = deps.isDevelopmentEnvironment ? (await deps.isDevelopmentEnvironment()) === true : false;
    } catch {
      development = false;
    }
    if (!development) return fail(403, AUTH_ERRORS.demoOutsideDevelopment);
  }

  return { ok: true, user: { id: authUserId }, employee };
}
