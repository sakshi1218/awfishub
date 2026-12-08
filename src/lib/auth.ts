import type { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { loadIsDevelopment } from '@/lib/demo-identity';
import { authFailureResponse } from '@/lib/auth-handlers';
import {
  AUTH_EMPLOYEE_SELECT,
  resolveAuthenticatedEmployee,
  type AuthDeps,
  type AuthFailure,
  type AuthResolution,
  type AuthSuccess,
} from '@/lib/auth-core';

export type { AuthEmployee, AuthUser } from '@/lib/auth-core';

export type RequireUserResult = AuthSuccess | (AuthFailure & { response: NextResponse });

/** Resolves the verified caller for the current request (no response building). */
export async function resolveCurrentEmployee(): Promise<AuthResolution> {
  let getVerifiedUser: AuthDeps['getVerifiedUser'] = null;
  try {
    const supabase = createSupabaseServerClient();
    if (supabase) {
      getVerifiedUser = async () => {
        // getUser() validates the session with the Supabase Auth server (not just the cookie).
        const { data, error } = await supabase.auth.getUser();
        return { user: data.user ? { id: data.user.id } : null, error };
      };
    }
  } catch {
    getVerifiedUser = null; // e.g. called outside a request scope: fail closed.
  }

  return resolveAuthenticatedEmployee({
    getVerifiedUser,
    findEmployeeByAuthUserId: (authUserId) =>
      prisma.employee.findUnique({ where: { authUserId }, select: AUTH_EMPLOYEE_SELECT }),
    isDevelopmentEnvironment: () => loadIsDevelopment(prisma),
  });
}

/**
 * Server-side authentication for API route handlers.
 *
 *   const auth = await requireUser();
 *   if (!auth.ok) return auth.response;
 *   // auth.employee.id is the verified caller; never read an actor id from the request.
 *
 * 401: no valid Supabase session. 403: authenticated but not linked to an active Employee
 * (via Employee.authUserId). 503: Supabase not configured or verification unavailable.
 * No role checks are made here (RBAC is a separate layer).
 */
export async function requireUser(): Promise<RequireUserResult> {
  const result = await resolveCurrentEmployee();
  if (result.ok) return result;
  return { ...result, response: authFailureResponse(result) };
}

// Founder authorization is RBAC-only (the protected FOUNDER role via public.rbac_is_founder and the permission
// engine in authz-core). The legacy Employee.role column is display-only and never authorizes anything.
