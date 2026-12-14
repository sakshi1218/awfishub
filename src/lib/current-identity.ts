// Phase 8.3: GET /api/me — the signed-in user's REAL identity and capabilities, for the UI to display.
//
// Identity: the verified Supabase session -> Employee.authUserId (resolveCurrentEmployee). Capabilities: the RBAC
// context built by authorizeActor from the database (roles, bundles, grants, department grants). Nothing the browser
// sends (query, headers, body, cookies other than the Supabase session, localStorage) is read. The response is
// informational only: every API still authorizes each request on the server.
//
// The legacy Employee.role column is not returned, so no client can mistake it for authority.
import { NextResponse } from 'next/server';
import type { AuthEmployee, AuthResolution } from './auth-core';
import { AUTH_ERRORS } from './auth-core';
import { authorizeActor, type ActorContext, type RawActorData } from './authz-core';

export interface CurrentIdentityDeps {
  /** resolveCurrentEmployee(): the verified session mapped to its linked employee. */
  resolve: () => Promise<AuthResolution>;
  /** One-statement RBAC snapshot loaded from the employee id resolved from the verified session. */
  loadActorData: (employeeId: string) => Promise<RawActorData>;
  /** Additional self-profile fields are loaded only by /api/me, after resolving the verified employee id. */
  loadProfile?: (employeeId: string) => Promise<CurrentEmployeeProfile | null>;
  log?: (label: string, errorName: string) => void;
}

export type CurrentEmployeeProfile = {
  email: string;
  phone: string | null;
  joiningDate: Date;
  identityVerifiedAt: Date | null;
  reportingManager: { name: string } | null;
};

export interface CurrentIdentity {
  authenticated: true;
  employee: {
    id: string;
    employeeId: string;
    name: string;
    designation: string;
    status: string;
    departmentId: string | null;
    departmentName: string | null;
    leaveBalances: { casual: number; sick: number; privilege: number } | null;
    email: string | null;
    phone: string | null;
    joiningDate: string | null;
    reportingManagerName: string | null;
    identityVerified: boolean;
    accountLinked: boolean;
  };
  /** False for demo or unverified accounts: such an actor holds no permissions at all. */
  eligible: boolean;
  isFounder: boolean;
  roles: string[];
  bundles: string[];
  /** permission -> organization-level scopes (from roles, bundles and individual grants). */
  capabilities: Record<string, string[]>;
  /** permission -> department ids (department-scoped grants). */
  departmentGrants: Record<string, string[]>;
}

const json = (body: unknown, status: number) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });

const sortedRecord = (map: ReadonlyMap<string, ReadonlySet<string>>) =>
  Object.fromEntries(Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, Array.from(v).sort()]));

/** Builds the response body from the verified employee and their RBAC context (pure). */
export function toCurrentIdentity(employee: AuthEmployee, ctx: ActorContext, profile: CurrentEmployeeProfile | null = null): CurrentIdentity {
  return {
    authenticated: true,
    employee: {
      id: employee.id,
      employeeId: employee.employeeId,
      name: employee.name,
      designation: employee.designation,
      status: employee.status,
      departmentId: employee.departmentId,
      departmentName: employee.department?.name ?? null,
      leaveBalances: employee.leaveBalanceCasual === undefined
        || employee.leaveBalanceSick === undefined
        || employee.leaveBalancePrivilege === undefined
        ? null
        : {
            casual: employee.leaveBalanceCasual,
            sick: employee.leaveBalanceSick,
            privilege: employee.leaveBalancePrivilege,
          },
      email: profile?.email ?? null,
      phone: profile?.phone ?? null,
      joiningDate: profile?.joiningDate.toISOString() ?? null,
      reportingManagerName: profile?.reportingManager?.name ?? null,
      identityVerified: profile?.identityVerifiedAt !== null && profile?.identityVerifiedAt !== undefined,
      // A successful /api/me identity is resolved through Employee.authUserId and the verified Auth session.
      accountLinked: true,
    },
    eligible: ctx.eligible,
    isFounder: ctx.isFounder,
    roles: Array.from(ctx.roles).sort(),
    bundles: Array.from(ctx.bundles).sort(),
    capabilities: ctx.eligible ? sortedRecord(ctx.holdings) : {},
    departmentGrants: ctx.eligible ? sortedRecord(ctx.departmentGrants) : {},
  };
}

export async function handleCurrentIdentity(deps: CurrentIdentityDeps): Promise<NextResponse> {
  let employee: AuthEmployee | null = null;
  const result = await authorizeActor({
    resolveIdentity: async () => {
      const r = await deps.resolve();
      if (!r.ok) return { ok: false, status: r.status, error: r.error };
      employee = r.employee;
      return { ok: true, employee: { id: r.employee.id } };
    },
    loadActorData: deps.loadActorData,
    log: deps.log,
  });
  if (!result.ok) {
    // 401 unauthenticated, 403 not linked / inactive, 500 inconsistent data, 503 outage: never a partial identity.
    const status = result.status === 401 || result.status === 403 ? result.status : 503;
    // Only a 403 proves a valid session (signed in, but no usable employee profile).
    return json({ authenticated: status === 403, error: status === 503 ? AUTH_ERRORS.unavailable : result.error }, status);
  }
  const verified = employee as AuthEmployee | null;
  if (!verified || verified.id !== result.ctx.actorId) return json({ authenticated: false, error: AUTH_ERRORS.unavailable }, 503);
  try {
    const profile = deps.loadProfile ? await deps.loadProfile(verified.id) : null;
    if (deps.loadProfile && !profile) return json({ authenticated: false, error: AUTH_ERRORS.unavailable }, 503);
    return json(toCurrentIdentity(verified, result.ctx, profile), 200);
  } catch (error) {
    deps.log?.('self-profile lookup failed', error instanceof Error ? error.name : 'UnknownError');
    return json({ authenticated: false, error: AUTH_ERRORS.unavailable }, 503);
  }
}
