export type ReconciliationEmployee = {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  designation: string;
  isDemo: boolean;
  linkTokenIssueAuditCount: number;
};

export type DuplicateGroupClassification = { confirmed: boolean; reasons: string[] };

export type FixtureLifecycleState = {
  status: string;
  authUserId: string | null;
  activeRoles: number;
  activePermissionGrants: number;
  activeBundleGrants: number;
  activeDepartmentGrants: number;
  liveInvitations: number;
  encryptedPayloads: number;
};

export function needsFixtureLifecycleCleanup(rows: readonly FixtureLifecycleState[]): boolean {
  return rows.some((row) => row.status !== 'INACTIVE' || row.authUserId !== null ||
    row.activeRoles > 0 || row.activePermissionGrants > 0 || row.activeBundleGrants > 0 ||
    row.activeDepartmentGrants > 0 || row.liveInvitations > 0 || row.encryptedPayloads > 0);
}

/**
 * Match the specific account-linking PG race fixture, using its full generated-field signature.
 * A code prefix alone is never sufficient evidence for local cleanup.
 */
export function classifyDuplicateEmployeeGroup(rows: readonly ReconciliationEmployee[]): DuplicateGroupClassification {
  const reasons: string[] = [];
  if (rows.length !== 2) reasons.push('expected exactly two rows from the account-linking race test');

  const normalizedEmails = new Set(rows.map((row) => row.email.trim().toLowerCase()));
  if (normalizedEmails.size !== 1) reasons.push('rows do not share one normalized email address');
  const email = rows[0]?.email.trim().toLowerCase() ?? '';
  if (!/^race-[0-9a-f]{8}@example\.test$/.test(email)) reasons.push('email does not match the generated race-test pattern');

  for (const row of rows) {
    const modernRunScoped = /^RBT-AL-([a-z0-9-]{2,32})-([0-9a-f]{8})$/.exec(row.employeeId);
    const legacyShort = /^(?:RBT-AL-|PGT-)([0-9a-f]{8})$/.exec(row.employeeId);
    const suffix = modernRunScoped ? `${modernRunScoped[1]}-${modernRunScoped[2]}` : legacyShort?.[1];
    if (!suffix) {
      reasons.push(`employee ${row.id} does not have a recognized account-linking fixture identifier`);
      continue;
    }
    if (row.name !== `PG Test ${suffix}`) reasons.push(`employee ${row.id} name does not match the fixture identifier`);
    if (row.designation !== 'Test') reasons.push(`employee ${row.id} designation is not the generated test designation`);
    if (row.isDemo) reasons.push(`employee ${row.id} unexpectedly has isDemo=true`);
    if (row.linkTokenIssueAuditCount < 1) reasons.push(`employee ${row.id} has no account-link invitation audit evidence`);
  }

  return { confirmed: reasons.length === 0, reasons };
}
