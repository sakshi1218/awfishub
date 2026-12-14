export type FounderRoleCatalogueEntry = {
  code: string;
  isActive: boolean;
  isProtected: boolean;
  systemAssignOnly: boolean;
};

export type FounderRoleAssignment = {
  id: string;
  validFrom: string;
  validTo: string | null;
  revokedAt: string | null;
  role: { isProtected: boolean; systemAssignOnly?: boolean };
};

export function activeRoleAssignments<T extends Pick<FounderRoleAssignment, 'validFrom' | 'validTo' | 'revokedAt'>>(
  assignments: readonly T[],
  now = Date.now(),
) {
  return assignments.filter((assignment) =>
    !assignment.revokedAt && Date.parse(assignment.validFrom) <= now &&
    (!assignment.validTo || Date.parse(assignment.validTo) > now),
  );
}

export function founderAssignableRoles<T extends FounderRoleCatalogueEntry>(roles: readonly T[], activeAssignedCodes: ReadonlySet<string>) {
  return roles.filter((role) => role.isActive && !role.isProtected && !role.systemAssignOnly && !activeAssignedCodes.has(role.code));
}

export function canFounderRevokeRole<T extends FounderRoleAssignment>(assignment: T, actorId: string | null, targetId: string, now = Date.now()) {
  return !!actorId && actorId !== targetId && !assignment.role.isProtected && !assignment.role.systemAssignOnly &&
    !assignment.revokedAt && Date.parse(assignment.validFrom) <= now &&
    (!assignment.validTo || Date.parse(assignment.validTo) > now);
}
