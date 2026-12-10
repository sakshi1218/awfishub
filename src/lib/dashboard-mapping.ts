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
// Deliberately NOT mapped (no authoritative evidence; see the M14 report): DIRECTOR, OPERATIONS_HEAD, HR,
// MANAGER, EMPLOYEE, SALES_DIRECTOR, SALES_EMPLOYEE, FINANCE, MEDIA and the ELEVATED_DIRECTOR bundle.
// The demo persona (AppContext) is never an input here.
import type { SessionIdentity, SessionIdentityState } from './session-identity-client';

export type VerifiedDashboard = 'FOUNDER' | 'ADMIN';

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
} as const satisfies Record<string, VerifiedDashboard>;

const ROLE_WORKSPACE_PRIORITY: readonly (keyof typeof ROLE_WORKSPACES)[] = ['ADMIN'];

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
    if (identity.roles.includes(role)) return { kind: 'mapped', dashboard: ROLE_WORKSPACES[role] };
  }
  return { kind: 'unsupported', roles: [...identity.roles] };
}
