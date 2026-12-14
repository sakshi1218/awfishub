import assert from 'node:assert/strict';
import test from 'node:test';
import { stringifyReconciliationJson } from '../../src/lib/reconciliation-json';

test('reconciliation output is exactly one parseable JSON document and serializes BigInt safely', () => {
  const json = stringifyReconciliationJson({ migrationCount: BigInt('32'), blockers: [], message: 'line one\nline two' });
  const parsed = JSON.parse(json) as { migrationCount: string; blockers: string[]; message: string };
  assert.deepEqual(parsed, { migrationCount: '32', blockers: [], message: 'line one\nline two' });
  assert.equal(json.trim().startsWith('{'), true);
  assert.equal(json.trim().endsWith('}'), true);
});
