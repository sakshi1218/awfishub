import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

let root = __dirname;
while (!existsSync(path.join(root, 'prisma/schema.prisma')) && path.dirname(root) !== root) root = path.dirname(root);
assert.ok(existsSync(path.join(root, 'prisma/schema.prisma')), 'repository root must be located for migration assertions');
const sql = readFileSync(path.join(root, 'prisma/migrations/20261223100000_counselor_batch1_inquiries/migration.sql'), 'utf8');
const runtimeAclSql = readFileSync(path.join(root, 'prisma/migrations/20261223110000_counselor_actor_helper_execute/migration.sql'), 'utf8');
const schema = readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');

test('CNS-001 migration adds only the new role catalogue and does not modify prior migrations', () => {
  const migrationRoot = path.join(root, 'prisma/migrations');
  const folders = readdirSync(migrationRoot).filter((name) => /^\d/.test(name)).sort();
  assert.ok(folders.includes('20261223100000_counselor_batch1_inquiries'));
  assert.equal(folders.at(-2), '20261223110000_counselor_actor_helper_execute');
  assert.equal(folders.at(-1), '20261224100000_counselor_batch2_operations');
  assert.match(sql, /BEGIN;[\s\S]*COMMIT;/);
  assert.match(sql, /'COUNSELOR','counselor\.inquiries\.view','OWN'/);
  assert.match(sql, /'FOUNDER','counselor\.inquiries\.view','ORG'/);
  assert.match(sql, /'FOUNDER','counselor\.inquiries\.assign','ORG'/);
  assert.doesNotMatch(sql, /INSERT INTO public\."EmployeeRole"/);
});

test('CNS-002 schema and migration include inquiry identity, audit, lifecycle, and restricted runtime controls', () => {
  for (const name of ['StudentInquiry', 'CounselorInquiryAssignmentHistory', 'CounselorInquiryStatusHistory', 'CounselorInquiryActivity']) {
    assert.match(schema, new RegExp(`model ${name} \\{`));
    assert.match(sql, new RegExp(`CREATE TABLE public\\."${name}"`));
    assert.match(sql, new RegExp(`ALTER TABLE public\\."${name}" ENABLE ROW LEVEL SECURITY`));
  }
  assert.match(sql, /GRANT SELECT,INSERT,UPDATE ON public\."StudentInquiry" TO awfishub_app/);
  assert.match(sql, /REVOKE ALL ON public\."StudentInquiry"/);
  assert.match(sql, /Counselor inquiry history is append-only/);
  assert.match(sql, /counselor_inquiry_integrity_guard/);
  assert.match(sql, /INQUIRY_STATUS_CHANGED/);
});

test('CNS-003 database guard rejects direct ADMITTED assignment and requires reasoned terminal transitions', () => {
  assert.match(sql, /NEW\."status"='ADMITTED'[\s\S]*Admission-controlled transitions are reserved/);
  assert.match(sql, /A reason is required for closing, declining, or reopening an inquiry/);
  assert.match(sql, /AND founder_actor/);
  assert.match(sql, /"archivedAt" IS NOT NULL[\s\S]*"archivedAt" IS NULL/);
});

test('CNS-004 forward ACL repair grants only the invoker helper to the existing runtime group', () => {
  assert.match(runtimeAclSql, /REVOKE ALL ON FUNCTION public\.counselor_inquiry_assert_actor\(\) FROM PUBLIC/);
  assert.match(runtimeAclSql, /GRANT EXECUTE ON FUNCTION public\.counselor_inquiry_assert_actor\(\) TO awfishub_app/);
  assert.match(runtimeAclSql, /has_function_privilege\('awfishub_t_app',[\s\S]*'EXECUTE'\)/);
  assert.match(runtimeAclSql, /SECURITY INVOKER/);
  assert.doesNotMatch(runtimeAclSql, /SECURITY DEFINER|CREATE POLICY|ALTER TABLE|GRANT EXECUTE[^;]*TO PUBLIC/);
});
