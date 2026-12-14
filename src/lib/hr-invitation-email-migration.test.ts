import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(path.join(__dirname, '../../prisma/migrations/20261216100000_hr_invitation_email_delivery/migration.sql'), 'utf8');

test('delivery outbox is transactional and HR issuance requires the encrypted durable recovery record', () => {
  assert.match(migration, /^BEGIN;\s/m);
  assert.match(migration, /\nCOMMIT;\s*$/);
  assert.match(migration, /CREATE TABLE public\."EmployeeInvitationDelivery"/);
  assert.match(migration, /"encryptedToken" text,/);
  assert.match(migration, /"encryptedToken" IS NULL OR length\("encryptedToken"\) >= 40/);
  assert.match(migration, /REFERENCES public\."AccountLinkToken"\("id"\) ON DELETE RESTRICT/);
  assert.match(migration, /DEFERRABLE INITIALLY DEFERRED/);
  assert.match(migration, /AFTER UPDATE OF "usedAt", "revokedAt" ON public\."AccountLinkToken"/);
  assert.match(migration, /Encrypted invitation payload may be cleared only after use, revocation or expiry/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.awfishub_hr_invitation_delivery_guard\(\), public\.awfishub_hr_invitation_delivery_required_guard\(\),\s+public\.awfishub_hr_invitation_payload_cleanup_guard\(\) FROM PUBLIC/);
  assert.match(migration, /requires a transactional delivery record/);
  assert.match(migration, /awfishub_admin_holds_org_code\(NEW\."issuedById", 'employees\.invite'\)/);
  assert.match(migration, /NOT public\.rbac_holds_code\(NEW\."issuedById", 'accounts\.link\.manage'\)/);
});

test('outbox binding is immutable, delivery states are guarded, and access is restricted to the runtime role', () => {
  assert.match(migration, /OLD\."recipientEmail" IS DISTINCT FROM NEW\."recipientEmail"/);
  assert.match(migration, /IF OLD\."encryptedToken" IS DISTINCT FROM NEW\."encryptedToken" THEN[\s\S]*?Encrypted invitation payload may be cleared only after use, revocation or expiry/);
  assert.match(migration, /Invalid HR invitation delivery transition/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /FORCE ROW LEVEL SECURITY/);
  assert.match(migration, /FOR ALL TO awfishub_app/);
  assert.match(migration, /GRANT SELECT, INSERT, UPDATE ON TABLE public\."EmployeeInvitationDelivery" TO awfishub_app/);
  assert.match(migration, /REVOKE ALL ON TABLE public\."EmployeeInvitationDelivery" FROM PUBLIC/);
  assert.match(migration, /REVOKE ALL ON FUNCTION[\s\S]*?FROM PUBLIC/);
  assert.match(migration, /ARRAY\['anon','authenticated','service_role','awfishub_operator','awfishub_rbac_system'\]/);
  assert.match(migration, /IF EXISTS \(SELECT 1 FROM pg_catalog\.pg_roles WHERE rolname=role_name\)/);
  assert.match(migration, /REVOKE ALL ON TABLE public\."EmployeeInvitationDelivery" FROM %I/);
  assert.match(migration, /"EmployeeInvitationDelivery"[\s\S]*?FROM PUBLIC/);
  assert.doesNotMatch(migration, /GRANT\s+[^;]+\s+TO\s+(PUBLIC|anon|authenticated|service_role)/i);
});
