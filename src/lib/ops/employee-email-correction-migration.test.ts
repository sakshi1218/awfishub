import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const migrationPath = path.join(process.cwd(), 'prisma/migrations/20261217100000_founder_employee_email_correction/migration.sql');

test('migration 33 checks normalized duplicates before creating the unique index in one transaction', () => {
  const sql = readFileSync(migrationPath, 'utf8');
  assert.match(sql, /^BEGIN;/);
  assert.match(sql, /GROUP BY lower\(btrim\("email"\)\)[\s\S]*HAVING count\(\*\) > 1/);
  assert.match(sql, /RAISE EXCEPTION[\s\S]*case-insensitive employee email duplicates exist/);
  assert.match(sql, /CREATE UNIQUE INDEX "Employee_email_lower_btrim_key"\s+ON public\."Employee" \(lower\(btrim\("email"\)\)\);/);
  assert.ok(sql.indexOf('RAISE EXCEPTION') < sql.indexOf('CREATE UNIQUE INDEX'));
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.awfishub_demo_identity_guard\(\)/);
  assert.match(sql, /IF has_mail AND NOT has_code THEN/);
  assert.match(sql, /IF NOT public\.awfishub_is_development\(\) THEN/);
  assert.match(sql, /COMMIT;\s*$/);
  assert.doesNotMatch(sql, /\b(INSERT|UPDATE|DELETE)\s+INTO?\s+public\."Employee"/i);
});
