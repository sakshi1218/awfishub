export type AssignmentRole = { code: string; isActive: boolean; isProtected: boolean; systemAssignOnly: boolean };
export function canShowRoleAssignment(identity: { eligible: boolean; capabilities: Record<string, string[]> } | null, actorId: string | null, targetId: string) {
  return !!identity?.eligible && !!actorId && actorId !== targetId && identity.capabilities['rbac.roles.assign']?.includes('ORG') === true;
}
export function availableAssignmentRoles<T extends AssignmentRole>(roles: T[], activeAssignedCodes: Set<string>) {
  return roles.filter((role) => role.isActive && !role.isProtected && !role.systemAssignOnly && role.code !== 'FINANCE' && !activeAssignedCodes.has(role.code));
}
export type RevocableRole = { id: string; revokedAt: string | null; validTo: string | null; role: { code: string; isProtected: boolean; systemAssignOnly?: boolean } };
export function isRevocableRole(assignment: RevocableRole, actorId: string | null, targetId: string) {
  return !!actorId && actorId !== targetId && !assignment.revokedAt &&
    (!assignment.validTo || Date.parse(assignment.validTo) > Date.now()) &&
    !assignment.role.isProtected && !assignment.role.systemAssignOnly &&
    !['ADMIN', 'MEDIA', 'FINANCE', 'FOUNDER'].includes(assignment.role.code);
}
export function canManageDepartmentAccess(identity: { eligible: boolean; capabilities: Record<string, string[]> } | null, actorId: string | null, targetId: string) {
  return !!identity?.eligible && !!actorId && actorId !== targetId && identity.capabilities['rbac.department_grants.manage']?.includes('ORG') === true;
}
export function filterGrantablePermissionCodes(permissionCodes: string[], orgCapabilities: string[]) {
  const held = new Set(orgCapabilities);
  return permissionCodes.filter((code) => held.has(code) && !code.startsWith('finance.'));
}
export function isActiveDepartmentGrant(grant: { revokedAt: string | null; validFrom: string; validTo: string | null }, now = Date.now()) {
  return !grant.revokedAt && Date.parse(grant.validFrom) <= now && (!grant.validTo || Date.parse(grant.validTo) > now);
}
export function canRevokeDepartmentGrant(grant: { id: string; revokedAt: string | null }, eligibleActor: boolean, actorId: string | null, targetId: string) {
  return eligibleActor && !!actorId && actorId !== targetId && !grant.revokedAt;
}

/** Server-approved policy is required for Admin role controls. Missing policy never enables a role. */
export function isApprovedAdminRole(code: string, approvedRoleCodes: readonly string[] | null | undefined) {
  return !['FOUNDER', 'ADMIN', 'MEDIA', 'FINANCE'].includes(code) && approvedRoleCodes?.includes(code) === true;
}
