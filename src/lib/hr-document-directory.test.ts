import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canViewHrDocumentDirectory } from './hr-document-directory';
import type { SessionIdentity } from './session-identity-client';

const identity = (overrides: Partial<SessionIdentity> = {}): SessionIdentity => ({
  employee: { id: 'employee-1', employeeId: 'AWF-000001', name: 'HR User', designation: 'HR', status: 'ACTIVE', departmentId: null },
  eligible: true, isFounder: false, roles: ['HR'], bundles: [], capabilities: {}, departmentGrants: {},
  ...overrides,
});

test('HR document directory requires verified eligible active HR and effective documents.view ORG', () => {
  assert.equal(canViewHrDocumentDirectory(identity({ capabilities: { 'documents.view': ['ORG'] } })), true);
  assert.equal(canViewHrDocumentDirectory(identity({ roles: ['FOUNDER'], isFounder: true, capabilities: { 'documents.view': ['ORG'] } })), true);
  assert.equal(canViewHrDocumentDirectory(identity()), false);
  assert.equal(canViewHrDocumentDirectory(identity({ capabilities: { 'documents.view': ['OWN'] } })), false);
  assert.equal(canViewHrDocumentDirectory(identity({ roles: [] , capabilities: { 'documents.view': ['ORG'] } })), false);
  assert.equal(canViewHrDocumentDirectory(identity({ eligible: false, capabilities: { 'documents.view': ['ORG'] } })), false);
  assert.equal(canViewHrDocumentDirectory(identity({ employee: { ...identity().employee, status: 'INACTIVE' }, capabilities: { 'documents.view': ['ORG'] } })), false);
});
