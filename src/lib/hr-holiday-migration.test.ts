import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(join(process.cwd(), 'prisma/migrations/20261218100000_hr_holiday_management/migration.sql'), 'utf8');

test('holiday migration is forward-only and transactional', () => {
  assert.match(sql, /\nBEGIN;\s/);
  assert.match(sql.trimEnd(), /COMMIT;$/);
  assert.match(sql, /CREATE TABLE public\."Holiday"/);
  assert.match(sql, /UNIQUE \("date", "name"\)/);
  assert.match(sql, /lower\(btrim\("name"\)\)/);
});

test('holiday migration gives only HR and Founder ORG scope and preserves Admin policy', () => {
  assert.match(sql, /r\."code" IN \('FOUNDER','HR'\)[\s\S]*p\."code" IN \('holidays\.view','holidays\.manage'\)/);
  assert.match(sql, /departments\.catalogue\.view:ORG','employees\.view:ORG','rbac\.department_grants\.manage:ORG','rbac\.roles\.assign:ORG','rbac\.view:ORG/);
  assert.match(sql, /'EMPLOYEE'[\s\S]*awfishub_admin_role_permission_hash\('EMPLOYEE'\)/);
  assert.match(sql, /FORCE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON TABLE public\."Holiday" FROM PUBLIC/);
  assert.match(sql, /ARRAY\['anon','authenticated','service_role','awfishub_operator','awfishub_rbac_system'\]/);
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\."Holiday" TO awfishub_app/);
});

test('holiday migration enforces an audit row in the mutation transaction', () => {
  assert.match(sql, /CREATE CONSTRAINT TRIGGER "Holiday_require_audit"[\s\S]*DEFERRABLE INITIALLY DEFERRED/);
  assert.match(sql, /a\.xmin::text::bigint = pg_catalog\.txid_current\(\) % 4294967296/);
  assert.match(sql, /HOLIDAY_CREATE/);
  assert.match(sql, /HOLIDAY_UPDATE/);
  assert.match(sql, /HOLIDAY_DELETE/);
});
