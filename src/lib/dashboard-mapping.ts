// M14: deterministic dashboard selection from the REAL signed-in identity (GET /api/me, via AuthContext).
//
// Only positively verified backend-role -> dashboard mappings are listed here. Every other identity resolves to an
// explicit state ('unsupported', 'ineligible', ...) and NEVER falls back to a privileged workspace. A dashboard shown
// here is presentation only: every API still authorizes each request on the server.
//
// Verified:
//   FOUNDER (RBAC role; /api/me isFounder, which the server derives from an active FOUNDER role on an eligible
//            account) -> the Founder dashboard (src/modules/founder-dashboard).
//   ADMIN (active effective role on an eligible account) -> the read-only Administrator overview.
// HR maps only with an effective employees.view capability, alongside its effective HR role. Other unmapped roles:
// DIRECTOR, OPERATIONS_HEAD, MANAGER, EMPLOYEE, SALES_DIRECTOR, SALES_EMPLOYEE, FINANCE, MEDIA and ELEVATED_DIRECTOR.
// The demo persona (AppContext) is never an input here.
import type { SessionIdentity, SessionIdentityState } from './session-identity-client';

export type VerifiedDashboard = 'FOUNDER' | 'ADMIN' | 'HR' | 'TRAINER' | 'COUNSELOR' | 'SALES' | 'EMPLOYEE';

export type DashboardResolution =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'not-linked' }
  | { kind: 'unavailable' }
  | { kind: 'ineligible' }
  | { kind: 'unsupported'; roles: string[] }
  | { kind: 'mapped'; dashboard: VerifiedDashboard };

const ROLE_WORKSPACES = {
  ADMIN: 'ADMIN',
  HR: 'HR',
  TRAINER: 'TRAINER',
  COUNSELOR: 'COUNSELOR',
  SALES_DIRECTOR: 'SALES',
  SALES_EMPLOYEE: 'SALES',
} as const satisfies Record<string, VerifiedDashboard>;

const ROLE_WORKSPACE_PRIORITY: readonly (keyof typeof ROLE_WORKSPACES)[] = ['ADMIN', 'HR', 'TRAINER', 'COUNSELOR', 'SALES_DIRECTOR', 'SALES_EMPLOYEE'];

export function resolveVerifiedDashboard(
  status: SessionIdentityState['kind'] | 'loading',
  identity: SessionIdentity | null
): DashboardResolution {
  if (status === 'loading') return { kind: 'loading' };
  if (status === 'signed-out') return { kind: 'signed-out' };
  if (status === 'not-linked') return { kind: 'not-linked' };
  if (status !== 'signed-in' || !identity) return { kind: 'unavailable' };
  if (!identity.eligible || identity.employee.status === 'INACTIVE') return { kind: 'ineligible' };
  // Founder remains first when an identity has multiple supported roles. This selects one presentation only; APIs
  // continue to evaluate the server-derived role and scope context independently.
  if (identity.isFounder === true) return { kind: 'mapped', dashboard: 'FOUNDER' };
  for (const role of ROLE_WORKSPACE_PRIORITY) {
    if (identity.roles.includes(role)) {
      if (role === 'HR' && !(identity.capabilities['employees.view']?.length || identity.departmentGrants['employees.view']?.length)) continue;
      return { kind: 'mapped', dashboard: ROLE_WORKSPACES[role] };
    }
  }
  if (identity.roles.includes('EMPLOYEE') && identity.employee.status === 'ACTIVE') {
    return { kind: 'mapped', dashboard: 'EMPLOYEE' };
  }
  return { kind: 'unsupported', roles: [...identity.roles] };
}
