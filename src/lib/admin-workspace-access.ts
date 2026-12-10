import { resolveVerifiedDashboard, type DashboardResolution } from './dashboard-mapping';
import type { SessionIdentity, SessionIdentityState } from './session-identity-client';

export type AdminWorkspaceAccess =
  | { kind: 'operational' }
  | { kind: 'demo-preview' }
  | Exclude<DashboardResolution, { kind: 'mapped' }>;

/** Presentation gate for /admin. Server APIs remain the authorization boundary. */
export function resolveAdminWorkspaceAccess(
  status: SessionIdentityState['kind'] | 'loading',
  identity: SessionIdentity | null,
  mode: 'real' | 'demo',
  adminPreviewSelected: boolean,
): AdminWorkspaceAccess {
  const resolution = resolveVerifiedDashboard(status, identity);
  if (resolution.kind === 'loading' || resolution.kind === 'signed-out' || resolution.kind === 'not-linked' || resolution.kind === 'unavailable' || resolution.kind === 'ineligible') {
    return resolution;
  }

  if (!identity || status !== 'signed-in') return { kind: 'unavailable' };
  if (mode === 'demo' && adminPreviewSelected) return { kind: 'demo-preview' };
  if (identity.roles.includes('ADMIN')) return { kind: 'operational' };
  return { kind: 'unsupported', roles: [...identity.roles] };
}
