import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const migration = readFileSync(join(process.cwd(), 'prisma/migrations/20261219100000_hr_employee_documents/migration.sql'), 'utf8');

test('employee document migration is transactional and adds constrained private metadata only', () => {
  assert.match(migration, /\bBEGIN;/);
  assert.match(migration.trimEnd(), /COMMIT;$/);
  assert.match(migration, /CREATE TABLE public\."EmployeeDocument"/);
  assert.match(migration, /UNIQUE \("storageObjectKey"\)/);
  assert.match(migration, /FOREIGN KEY \("employeeId"\) REFERENCES public\."Employee"/);
  assert.match(migration, /FOREIGN KEY \("uploadedById"\) REFERENCES public\."Employee"/);
  assert.match(migration, /FOREIGN KEY \("reviewedById"\) REFERENCES public\."Employee"/);
  assert.match(migration, /FORCE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL ON TABLE public\."EmployeeDocument" FROM PUBLIC/);
  assert.match(migration, /ARRAY\['anon','authenticated','service_role','awfishub_operator','awfishub_rbac_system'\]/);
  assert.doesNotMatch(migration, /INSERT INTO\s+storage\.buckets|CREATE POLICY[^;]+storage\.objects/i);
});

test('document permissions grant HR and Founder organization access and employee access remains own-scoped', () => {
  assert.match(migration, /gen_random_uuid\(\),'documents\.view','documents','view'/);
  assert.doesNotMatch(migration, /documents\.view_own/);
  assert.match(migration, /r\."code" IN \('FOUNDER','HR'\)[\s\S]*p\."code"='documents\.view'/);
  assert.match(migration, /'HR'[\s\S]*'documents\.manage'[\s\S]*'ORG'/);
  assert.match(migration, /departments\.catalogue\.view:ORG','employees\.view:ORG','rbac\.department_grants\.manage:ORG','rbac\.roles\.assign:ORG','rbac\.view:ORG/);
  assert.match(migration, /'EMPLOYEE'[\s\S]*awfishub_admin_role_permission_hash\('EMPLOYEE'\)/);
});

test('document changes require transactional audit and review is one-way with mandatory reason', () => {
  assert.match(migration, /CREATE CONSTRAINT TRIGGER "EmployeeDocument_require_audit"[\s\S]*DEFERRABLE INITIALLY DEFERRED/);
  assert.match(migration, /a\.xmin::text::bigint = pg_catalog\.txid_current\(\) % 4294967296/);
  assert.match(migration, /DOCUMENT_UPLOAD/);
  assert.match(migration, /DOCUMENT_VERIFY/);
  assert.match(migration, /DOCUMENT_REJECT/);
  assert.match(migration, /reviewReason/);
  assert.match(migration, /PENDING/);
});
