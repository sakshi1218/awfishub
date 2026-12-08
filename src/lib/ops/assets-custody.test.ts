import assert from 'node:assert/strict';
import { test } from 'node:test';
import { custodyTargetError } from './assets';

test('asset custody accepts employee or department, never both', () => {
  assert.equal(custodyTargetError('ASSIGN', 'employee', undefined), null);
  assert.equal(custodyTargetError('ASSIGN', undefined, 'department'), null);
  assert.equal(custodyTargetError('ASSIGN', undefined, undefined), 'An employee or department is required.');
  assert.equal(custodyTargetError('ASSIGN', 'employee', 'department'), 'Choose an employee or department, not both.');
  assert.equal(custodyTargetError('TRANSFER', 'employee', undefined), null);
  assert.equal(custodyTargetError('TRANSFER', undefined, 'department'), null);
  assert.equal(custodyTargetError('RETURN', undefined, undefined), null);
  assert.equal(custodyTargetError('RETURN', 'employee', undefined), 'A return must not name a new custodian.');
  assert.equal(custodyTargetError('RETURN', undefined, 'department'), 'A return must not name a new custodian.');
});
