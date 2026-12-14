import assert from 'node:assert/strict';
import test from 'node:test';
import { formatEmployeeTenure } from './employee-profile';

test('employee tenure counts completed years and months', () => {
  assert.equal(formatEmployeeTenure('2020-01-15T00:00:00.000Z', new Date('2026-12-13T00:00:00.000Z')), '6 years, 10 months');
});

test('employee tenure does not count an incomplete month', () => {
  assert.equal(formatEmployeeTenure('2026-11-14T00:00:00.000Z', new Date('2026-12-13T00:00:00.000Z')), '29 days');
});

test('employee tenure handles missing, invalid, and future joining dates', () => {
  assert.equal(formatEmployeeTenure(null, new Date('2026-12-13T00:00:00.000Z')), 'Not provided');
  assert.equal(formatEmployeeTenure('not-a-date', new Date('2026-12-13T00:00:00.000Z')), 'Unavailable');
  assert.equal(formatEmployeeTenure('2027-01-01T00:00:00.000Z', new Date('2026-12-13T00:00:00.000Z')), 'Joining date is in the future');
});