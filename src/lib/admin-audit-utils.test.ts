import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAdminAuditQuery, hasNextAdminAuditPage, hasPreviousAdminAuditPage, searchAdminAuditPage, summarizeAdminAuditEntry, type AdminAuditEntry } from './admin-audit-utils';

const entries: AdminAuditEntry[] = [
  { id: 'a', action: 'RBAC_ROLE_ASSIGN', entity: 'EmployeeRole', entityId: 'x', userId: 'actor-1', details: { role: 'TRAINER' }, createdAt: '2026-01-01T00:00:00.000Z' },
  { id: 'b', action: 'RBAC_ROLE_REVOKE', details: null },
];

test('audit search filters only the supplied current-page entries', () => {
  assert.deepEqual(searchAdminAuditPage(entries, 'trainer').map((e) => e.id), ['a']);
  assert.deepEqual(searchAdminAuditPage(entries, 'no-match'), []);
  assert.equal(searchAdminAuditPage(entries, '').length, 2);
});

test('audit query preserves server action filter and requested pagination', () => {
  assert.equal(buildAdminAuditQuery(2, 25, 'RBAC_ROLE_ASSIGN').toString(), 'page=2&pageSize=25&action=RBAC_ROLE_ASSIGN');
  assert.equal(buildAdminAuditQuery(1, 25, '').toString(), 'page=1&pageSize=25');
});

test('audit pagination boundaries reflect server page metadata', () => {
  assert.equal(hasPreviousAdminAuditPage(1), false);
  assert.equal(hasPreviousAdminAuditPage(2), true);
  assert.equal(hasNextAdminAuditPage(1, 25, 26), true);
  assert.equal(hasNextAdminAuditPage(2, 25, 26), false);
});

test('optional audit fields may be absent and missing details have a safe summary', () => {
  const partial: AdminAuditEntry = { id: 'partial', action: 'RBAC_EVENT' };
  assert.deepEqual(searchAdminAuditPage([partial], 'rbac'), [partial]);
  assert.equal(summarizeAdminAuditEntry(partial), 'No change details supplied');
  assert.equal(summarizeAdminAuditEntry(entries[0]), '{"role":"TRAINER"}');
});
