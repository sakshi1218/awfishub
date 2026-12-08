// Offline tests for the RBAC catalogue invariant's fixture classification (8.1l correction 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  APPROVED_LEGACY_FIXTURE_IDS, isApprovedFixtureEmployeeId, LEGACY_FLT_FIXTURE_IDS, LEGACY_H1T_FIXTURE_IDS, unapprovedAssignmentsSql,
} from './pg-fixture-classification';

test('classification: RBT- fixtures and new RBT-FLT- lifecycle fixtures are approved', () => {
  assert.equal(isApprovedFixtureEmployeeId('RBT-r8final-1a2b3c4d'), true);
  assert.equal(isApprovedFixtureEmployeeId('RBT-FLT-r8final-1a2b3c4d'), true);
  assert.equal(isApprovedFixtureEmployeeId('RBT-CLN-r8final-1a2b3c4d'), true);
});

test('classification: the exact legacy FLT- ids are approved; the list is exact, unique and free of wildcards', () => {
  assert.equal(LEGACY_FLT_FIXTURE_IDS.length, 88);
  assert.equal(new Set(LEGACY_FLT_FIXTURE_IDS).size, 88, 'no duplicates');
  for (const id of LEGACY_FLT_FIXTURE_IDS) {
    assert.match(id, /^FLT-(2e86a677|r8run1|r8final|r8final2)-[0-9a-f]{8}$/, 'generator shape for a known run');
    assert.doesNotMatch(id, /[%_*?]/, 'no wildcard characters');
    assert.equal(isApprovedFixtureEmployeeId(id), true);
  }
});

test('classification: an unrelated FLT- employee is NOT approved, including near misses of legacy ids', () => {
  const legacy = LEGACY_FLT_FIXTURE_IDS[0];
  assert.equal(isApprovedFixtureEmployeeId('FLT-realperson'), false, 'a plain FLT- id');
  assert.equal(isApprovedFixtureEmployeeId('FLT-2e86a677-00000000'), false, 'a run segment with an unknown suffix');
  assert.equal(isApprovedFixtureEmployeeId('FLT-r8final-ffffffff'), false, 'a known run with an unknown suffix');
  assert.equal(isApprovedFixtureEmployeeId(`${legacy}X`), false, 'a legacy id with a suffix appended');
  assert.equal(isApprovedFixtureEmployeeId(legacy.slice(0, -1)), false, 'a legacy id truncated');
  assert.equal(isApprovedFixtureEmployeeId('XFLT-r8final-1a2b3c4d'), false, 'not a prefix match');
  assert.equal(isApprovedFixtureEmployeeId('RBT'), false, 'the RBT rule needs its dash');
  assert.equal(isApprovedFixtureEmployeeId('H1T-r8final-1a2b3c4d'), false, 'other families are not exempt');
});

test('classification: exactly the 6 legacy H1T- ids (runs fuh1, fuv2run) are approved; H1T- is never a pattern', () => {
  assert.equal(LEGACY_H1T_FIXTURE_IDS.length, 6);
  assert.equal(new Set(LEGACY_H1T_FIXTURE_IDS).size, 6, 'no duplicates');
  for (const id of LEGACY_H1T_FIXTURE_IDS) {
    assert.match(id, /^H1T-(fuh1|fuv2run)-[0-9a-f]{8}$/, 'generator shape for a known run');
    assert.equal(isApprovedFixtureEmployeeId(id), true);
  }
  assert.deepEqual(APPROVED_LEGACY_FIXTURE_IDS, [...LEGACY_FLT_FIXTURE_IDS, ...LEGACY_H1T_FIXTURE_IDS]);
  const h1t = LEGACY_H1T_FIXTURE_IDS[0];
  assert.equal(isApprovedFixtureEmployeeId('H1T-fuh1-ffffffff'), false, 'a known run with an unknown suffix');
  assert.equal(isApprovedFixtureEmployeeId(`${h1t}X`), false, 'suffix appended');
  assert.equal(isApprovedFixtureEmployeeId(h1t.slice(0, -1)), false, 'truncated');
  assert.equal(isApprovedFixtureEmployeeId('H1T-other-0189aa7f'), false, 'another run with a known suffix');
});

test('classification SQL: the only FLT- rule is the exact-id array; no LIKE on FLT-, no prefix list for FLT-', () => {
  const sql = unapprovedAssignmentsSql('EmployeeRole');
  assert.match(sql, /NOT \(e\."employeeId" LIKE 'RBT-%' OR e\."employeeId" = ANY\(\$1::text\[\]\)\)/);
  assert.doesNotMatch(sql, /FLT/, 'no FLT literal in the SQL');
  assert.equal(sql.includes('LIKE'), true);
  assert.equal((sql.match(/LIKE/g) ?? []).length, 1, 'a single LIKE, for the unchanged RBT- rule');
});
