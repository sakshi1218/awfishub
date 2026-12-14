import type { SessionIdentity } from './session-identity-client';

/** UI gate only; document APIs must repeat authorization server-side before returning metadata or a file URL. */
export function canViewHrDocumentDirectory(identity: SessionIdentity | null): boolean {
  return identity?.eligible === true
    && identity.employee.status === 'ACTIVE'
    && (identity.roles.includes('HR') || identity.isFounder)
    && identity.capabilities['documents.view']?.includes('ORG') === true;
}
