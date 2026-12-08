// M14: deterministic dashboard selection from the REAL signed-in identity (GET /api/me, via AuthContext).
//
// Only positively verified backend-role -> dashboard mappings are listed here. Every other identity resolves to an
// explicit state ('unsupported', 'ineligible', ...) and NEVER falls back to a Founder, Chairperson, Admin or Director
// dashboard. A dashboard shown here is presentation only: every API still authorizes each request on the server.
//
// Verified:
//   FOUNDER (RBAC role; /api/me isFounder, which the server derives from an active FOUNDER role on an eligible
//            account) -> the Founder dashboard (src/modules/founder-dashboard).
// Deliberately NOT mapped (no authoritative evidence; see the M14 report): DIRECTOR, OPERATIONS_HEAD, ADMIN, HR,
// MANAGER, EMPLOYEE, SALES_DIRECTOR, SALES_EMPLOYEE, FINANCE, MEDIA and the ELEVATED_DIRECTOR bundle.
// The demo persona (AppContext) is never an input here.
import type { SessionIdentity, SessionIdentityState } from './session-identity-client';

export type VerifiedDashboard = 'FOUNDER';

export type DashboardResolution =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'not-linked' }
  | { kind: 'unavailable' }
  | { kind: 'ineligible' }
  | { kind: 'unsupported'; roles: string[] }
  | { kind: 'mapped'; dashboard: VerifiedDashboard };

export function resolveVerifiedDashboard(
  status: SessionIdentityState['kind'] | 'loading',
  identity: SessionIdentity | null
): DashboardResolution {
  if (status === 'loading') return { kind: 'loading' };
  if (status === 'signed-out') return { kind: 'signed-out' };
  if (status === 'not-linked') return { kind: 'not-linked' };
  if (status !== 'signed-in' || !identity) return { kind: 'unavailable' };
  if (!identity.eligible) return { kind: 'ineligible' };
  if (identity.isFounder === true) return { kind: 'mapped', dashboard: 'FOUNDER' };
  return { kind: 'unsupported', roles: [...identity.roles] };
}
