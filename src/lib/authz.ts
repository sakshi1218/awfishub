// Milestone 7C: server-side authorization wiring (Prisma + verified Supabase session). The decisions live in
// authz-core.ts; this file only supplies the trusted dependencies.
//
//   const auth = await requirePermission('tasks.view');
//   if (!auth.ok) return auth.response;
//   const scope = scopeWhere(auth.ctx, 'tasks.view', { employee: ['assignedToId', 'assignedById'] });
//   if (!scope.ok) return authzFailureResponse(scope);
//   prisma.task.findMany({ where: andWhere(scope.where, filtersFromRequest) });
//
// The actor always comes from resolveCurrentEmployee() (Employee.authUserId of the verified session). No request
// header, parameter or body field is read here, so nothing a client sends can choose or change the actor.
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { resolveCurrentEmployee } from '@/lib/auth';
import { loadActorData, loadEmployeeTarget } from '@/lib/authz-data';
import { isUuid } from '@/lib/ids';
import {
  authorizeActor,
  authorizePermission,
  type ActorContext,
  type AuthorizeDeps,
  type AuthzFailure,
  type GrantTarget,
  type IdentityResult,
} from '@/lib/authz-core';

export {
  andWhere,
  assertCanGrant,
  assertCanMutateEmployee,
  canAccessRecord,
  pickWritable,
  scopeWhere,
  SELF_PROFILE_FIELDS,
} from '@/lib/authz-core';

const deps: AuthorizeDeps = {
  resolveIdentity: async (): Promise<IdentityResult> => {
    const r = await resolveCurrentEmployee();
    return r.ok ? { ok: true, employee: { id: r.employee.id } } : { ok: false, status: r.status, error: r.error };
  },
  // One consistent snapshot of roles, grants, bundles and reporting relations.
  loadActorData: (employeeId: string) =>
    prisma.$transaction((tx) => loadActorData(tx, employeeId), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    }),
  // Fixed label and error class name only: no message, SQL, parameters, ids or personal data.
  log: (label, errorName) => console.error(`[AWFIS HUB] authorization ${label}: ${errorName}`),
};

export type AuthzResult = { ok: true; ctx: ActorContext } | (AuthzFailure & { response: NextResponse });

/** JSON error response for an authorization failure (never cached). */
export function authzFailureResponse(failure: AuthzFailure): NextResponse {
  return NextResponse.json(
    failure.fields ? { error: failure.error, fields: failure.fields } : { error: failure.error },
    { status: failure.status, headers: { 'Cache-Control': 'no-store' } },
  );
}

const withResponse = (r: Awaited<ReturnType<typeof authorizeActor>>): AuthzResult =>
  r.ok ? r : { ...r, response: authzFailureResponse(r) };

/** The verified actor with their RBAC context (401/403/503 on failure). */
export async function requireActor(): Promise<AuthzResult> {
  return withResponse(await authorizeActor(deps));
}

/** The verified actor, who must hold `permission` (403 otherwise). Record scope is checked separately. */
export async function requirePermission(permission: string): Promise<AuthzResult> {
  return withResponse(await authorizePermission(deps, permission));
}

/**
 * The employee a grant, revocation or protected mutation targets, from the database (null if it does not exist).
 * Pass the result to assertCanGrant / assertCanMutateEmployee, and its isFounder flag as RecordSubject.isFounderRecord.
 */
export async function getEmployeeTarget(employeeId: string): Promise<GrantTarget | null> {
  if (!isUuid(employeeId)) return null;
  return loadEmployeeTarget(prisma, employeeId);
}
