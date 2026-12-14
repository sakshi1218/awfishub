import type { SessionIdentity, SessionIdentityState } from './session-identity-client';

export type HrOverviewRoute = 'founder' | 'hr' | 'denied';

/** Selects the /hr presentation from verified identity only; APIs still enforce every data permission. */
export function resolveHrOverviewRoute(
  status: SessionIdentityState['kind'] | 'loading',
  identity: SessionIdentity | null,
): HrOverviewRoute {
  if (status !== 'signed-in' || !identity?.eligible || identity.employee.status === 'INACTIVE') return 'denied';
  if (identity.isFounder === true) return 'founder';
  const canViewEmployees = (identity.capabilities['employees.view']?.length ?? 0) > 0
    || (identity.departmentGrants['employees.view']?.length ?? 0) > 0;
  return identity.roles.includes('HR') && canViewEmployees ? 'hr' : 'denied';
}
