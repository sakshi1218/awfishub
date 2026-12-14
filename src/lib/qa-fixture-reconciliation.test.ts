import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyDuplicateEmployeeGroup, needsFixtureLifecycleCleanup, type ReconciliationEmployee } from './qa-fixture-reconciliation';

const fixture = (overrides: Partial<ReconciliationEmployee> = {}): ReconciliationEmployee => ({
  id: '5a4ac1b2-0000-4000-8000-000000000001',
  employeeId: 'RBT-AL-run123-1234abcd',
  name: 'PG Test run123-1234abcd',
  email: 'RACE-abcdef12@example.test',
  designation: 'Test',
  isDemo: false,
  linkTokenIssueAuditCount: 1,
  ...overrides,
});

test('confirms account-linking fixtures using the generated code, name, designation and paired race email', () => {
  const result = classifyDuplicateEmployeeGroup([
    fixture(),
    fixture({ id: '5a4ac1b2-0000-4000-8000-000000000002', employeeId: 'RBT-AL-runabc-9876abcd', name: 'PG Test runabc-9876abcd', email: 'race-abcdef12@example.test' }),
  ]);
  assert.equal(result.confirmed, true);
  assert.deepEqual(result.reasons, []);
});

test('does not confirm a matching employee-code prefix without the test-generated field constellation', () => {
  const result = classifyDuplicateEmployeeGroup([
    fixture({ name: 'Genuine employee' }),
    fixture({ id: '5a4ac1b2-0000-4000-8000-000000000002', employeeId: 'PGT-123', name: 'Genuine employee 2' }),
  ]);
  assert.equal(result.confirmed, false);
  assert.ok(result.reasons.length > 0);
});

test('confirms historical PGT fixtures only with matching generated fields and invitation audit evidence', () => {
  const result = classifyDuplicateEmployeeGroup([
    fixture({ employeeId: 'PGT-4c79f281', name: 'PG Test 4c79f281' }),
    fixture({ id: '5a4ac1b2-0000-4000-8000-000000000002', employeeId: 'PGT-7dbd511f', name: 'PG Test 7dbd511f', email: 'race-abcdef12@example.test' }),
  ]);
  assert.equal(result.confirmed, true);
});

test('confirms legacy short RBT-AL fixture identifiers with matching generated fields', () => {
  const result = classifyDuplicateEmployeeGroup([
    fixture({ employeeId: 'RBT-AL-38411207', name: 'PG Test 38411207' }),
    fixture({ id: '5a4ac1b2-0000-4000-8000-000000000002', employeeId: 'RBT-AL-ee73d5a7', name: 'PG Test ee73d5a7', email: 'race-abcdef12@example.test' }),
  ]);
  assert.equal(result.confirmed, true);
});

test('does not classify short fixture prefixes without matching generated names and audit', () => {
  const result = classifyDuplicateEmployeeGroup([
    fixture({ employeeId: 'PGT-4c79f281', name: 'Real employee' }),
    fixture({ id: '5a4ac1b2-0000-4000-8000-000000000002', employeeId: 'RBT-AL-ee73d5a7', name: 'Another employee', linkTokenIssueAuditCount: 0 }),
  ]);
  assert.equal(result.confirmed, false);
});

test('requires persistent invitation audit evidence for the race-test pair', () => {
  const result = classifyDuplicateEmployeeGroup([
    fixture({ linkTokenIssueAuditCount: 0 }),
    fixture({ id: '5a4ac1b2-0000-4000-8000-000000000002', employeeId: 'RBT-AL-runabc-9876abcd', name: 'PG Test runabc-9876abcd', email: 'race-abcdef12@example.test', linkTokenIssueAuditCount: 0 }),
  ]);
  assert.equal(result.confirmed, false);
  assert.ok(result.reasons.some((reason) => reason.includes('audit evidence')));
});

test('rejects malformed or non-race duplicate email groups', () => {
  const result = classifyDuplicateEmployeeGroup([
    fixture({ email: 'alice@example.test' }),
    fixture({ id: '5a4ac1b2-0000-4000-8000-000000000002', employeeId: 'RBT-AL-runabc-9876abcd', name: 'PG Test runabc-9876abcd', email: 'ALICE@example.test' }),
  ]);
  assert.equal(result.confirmed, false);
});

test('skips lifecycle cleanup when fixtures are already inactive, unlinked and clear of grants and invitations', () => {
  const rows = [
    { status: 'INACTIVE', authUserId: null, activeRoles: 0, activePermissionGrants: 0, activeBundleGrants: 0, activeDepartmentGrants: 0, liveInvitations: 0, encryptedPayloads: 0 },
    { status: 'INACTIVE', authUserId: null, activeRoles: 0, activePermissionGrants: 0, activeBundleGrants: 0, activeDepartmentGrants: 0, liveInvitations: 0, encryptedPayloads: 0 },
  ];
  assert.equal(needsFixtureLifecycleCleanup(rows), false);
});

test('runs lifecycle cleanup if an employee is active, linked, or has live grants or invitations', () => {
  const clean = { status: 'INACTIVE', authUserId: null, activeRoles: 0, activePermissionGrants: 0, activeBundleGrants: 0, activeDepartmentGrants: 0, liveInvitations: 0, encryptedPayloads: 0 };
  assert.equal(needsFixtureLifecycleCleanup([clean, { ...clean, status: 'ACTIVE' }]), true);
  assert.equal(needsFixtureLifecycleCleanup([clean, { ...clean, authUserId: 'auth-id' }]), true);
  assert.equal(needsFixtureLifecycleCleanup([clean, { ...clean, activeRoles: 1 }]), true);
  assert.equal(needsFixtureLifecycleCleanup([clean, { ...clean, liveInvitations: 1 }]), true);
});
