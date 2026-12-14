import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(path.join(__dirname, '../../prisma/migrations/20261215100000_hr_invitation_authority/migration.sql'), 'utf8');

test('HR invitation migration grants only sensitive employees.invite:ORG and preserves Administrator policy checks', () => {
  assert.match(migration, /^BEGIN;\s/m);
  assert.match(migration, /\nCOMMIT;\s*$/);
  assert.match(migration, /UPDATE public\."Permission" SET "isSensitive"=true WHERE "code"='employees\.invite'/);
  assert.match(migration, /WHERE r\."code"='HR' AND p\."code"='employees\.invite'[\s\S]*?'ORG'/);
  assert.match(migration, /admin_permissions IS DISTINCT FROM ARRAY\['departments\.catalogue\.view:ORG','employees\.view:ORG','rbac\.department_grants\.manage:ORG','rbac\.roles\.assign:ORG','rbac\.view:ORG'\]/);
  assert.match(migration, /"roleCode"='EMPLOYEE'/);
  assert.match(migration, /AdminDepartmentPermissionPolicy/);
  assert.match(migration, /HR invitation self-check: ADMIN catalogue changed/);
});

test('database trigger enforces verified issue-only HR scope, email binding, duplicate prevention and required audit', () => {
  assert.match(migration, /awfishub_admin_holds_org_code\(actor\."id",'employees\.invite'\)/);
  assert.match(migration, /target\."identityVerifiedAt" IS NULL/);
  assert.match(migration, /target\."authUserId" IS NOT NULL/);
  assert.match(migration, /actor\."id"=target\."id"/);
  assert.match(migration, /protected_target/);
  assert.match(migration, /"boundEmail" IS DISTINCT FROM lower\(btrim\(target\."email"\)\)/);
  assert.match(migration, /AccountLinkToken_immutable_guard/);
  assert.match(migration, /OLD\."boundEmail" IS DISTINCT FROM NEW\."boundEmail"/);
  assert.match(migration, /active invitation already exists/);
  assert.match(migration, /DEFERRABLE INITIALLY DEFERRED/);
  assert.match(migration, /transactional audit row is required/);
  assert.match(migration, /ARRAY\['token','tokenHash','boundEmail','email'\]/);
  assert.match(migration, /FROM PUBLIC;/);
  assert.match(migration, /REVOKE ALL ON FUNCTION[\s\S]*?FROM PUBLIC;/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS "boundEmail" text/);
  assert.match(migration, /t\."boundEmail" IS NULL/);
  assert.equal((migration.match(/CREATE OR REPLACE FUNCTION/g) ?? []).length, 3);
  assert.match(migration, /IF NOT EXISTS \(SELECT 1 FROM pg_catalog\.pg_constraint/);
  assert.match(migration, /IF NOT EXISTS \(SELECT 1 FROM pg_catalog\.pg_trigger/);
  assert.match(migration, /FOREACH grantee IN ARRAY ARRAY\['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'\]/);
  assert.match(migration, /CONTINUE WHEN NOT EXISTS \(SELECT 1 FROM pg_catalog\.pg_roles WHERE rolname = grantee\)/);
  assert.match(migration, /has_table_privilege\(r\.oid, 'public\."AccountLinkToken"'::regclass, 'INSERT'\)/);
  assert.doesNotMatch(migration, /\bFROM\s+(?:PUBLIC\s*,\s*)?(?:anon|authenticated|service_role)\b/i);
  assert.doesNotMatch(migration, /GRANT\s+[^;]+\s+TO\s+(PUBLIC|anon|authenticated)/i);
});
