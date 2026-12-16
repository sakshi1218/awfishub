import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURE_PROFILES, isSupportedQaProvisioningUrl, parseProvisionEmployeeArgs } from './provision-employee-options';

test('QA provisioning supports the exact fictional HR employee code and name', () => {
  assert.deepEqual(parseProvisionEmployeeArgs([
    '--run-id', 'hr0001', '--employee-id', 'DEMO-HR-001', '--name', 'DEMO-HR-001', '--dry-run',
  ]), {
    runId: 'hr0001', dryRun: true, employeeId: 'DEMO-HR-001', name: 'DEMO-HR-001',
    profile: 'generic',
  });
});

test('QA provisioning retains the existing generated employee defaults', () => {
  assert.deepEqual(parseProvisionEmployeeArgs(['--run-id', 'hr0001', '--confirm-create']), {
    runId: 'hr0001', dryRun: false, employeeId: 'DEMO-QA-HR0001-EMP01', name: 'QA Employee HR0001',
    profile: 'generic',
  });
});

test('Trainer profile is fixed, allowlisted, and preserves generated employee ID convention', () => {
  assert.deepEqual(parseProvisionEmployeeArgs(['--run-id','trainerdemo','--profile','trainer','--dry-run']), {
    runId:'trainerdemo', dryRun:true, employeeId:'DEMO-QA-TRAINERDEMO-EMP01', name:'Trainer Demo', profile:'trainer',
  });
  assert.equal(FIXTURE_PROFILES.trainer.email(), 'trainerdemo@awfishub.test');
  assert.equal(FIXTURE_PROFILES.trainer.designation, 'Trainer');
  assert.equal(FIXTURE_PROFILES.trainer.department, 'Training & Education');
  assert.throws(() => parseProvisionEmployeeArgs(['--run-id','trainerdemo','--profile','trainer','--name','Someone Else','--dry-run']), /Usage:/);
  assert.throws(() => parseProvisionEmployeeArgs(['--run-id','trainerdemo','--profile','founder','--dry-run']), /Usage:/);
});

test('Counselor profiles are fixed, dry-run capable and use the Education department', () => {
  const first = parseProvisionEmployeeArgs(['--run-id','counselordemo1','--profile','counselor1','--dry-run']);
  const second = parseProvisionEmployeeArgs(['--run-id','counselordemo2','--profile','counselor2','--dry-run']);
  assert.deepEqual(first, { runId:'counselordemo1', dryRun:true, employeeId:'DEMO-QA-COUNSELORDEMO1-EMP01', name:'Counselor Demo 1', profile:'counselor1' });
  assert.deepEqual(second, { runId:'counselordemo2', dryRun:true, employeeId:'DEMO-QA-COUNSELORDEMO2-EMP01', name:'Counselor Demo 2', profile:'counselor2' });
  for (const profile of ['counselor1','counselor2'] as const) {
    assert.equal(FIXTURE_PROFILES[profile].designation, 'Counselor');
    assert.equal(FIXTURE_PROFILES[profile].department, 'Training & Education');
  }
  assert.equal(FIXTURE_PROFILES.counselor1.email(), 'counselordemo@awfishub.test');
  assert.equal(FIXTURE_PROFILES.counselor2.email(), 'counselordemo2@awfishub.test');
  assert.throws(() => parseProvisionEmployeeArgs(['--run-id','counselordemo1','--profile','counselor1','--name','Other Person','--dry-run']), /Usage:/);
  assert.throws(() => parseProvisionEmployeeArgs(['--run-id','counselordemo1','--profile','counselor1','--employee-id','DEMO-OTHER','--dry-run']), /Usage:/);
});

test('Sales profiles are fixed, dry-run capable and use the stable SALES department code', () => {
  const first = parseProvisionEmployeeArgs(['--run-id','salesdemo1','--profile','sales1','--dry-run']);
  const second = parseProvisionEmployeeArgs(['--run-id','salesdemo2','--profile','sales2','--dry-run']);
  const director = parseProvisionEmployeeArgs(['--run-id','salesdirector','--profile','salesdirector','--dry-run']);
  assert.deepEqual(first, { runId:'salesdemo1', dryRun:true, employeeId:'DEMO-QA-SALESDEMO1-EMP01', name:'Sales Demo 1', profile:'sales1' });
  assert.deepEqual(second, { runId:'salesdemo2', dryRun:true, employeeId:'DEMO-QA-SALESDEMO2-EMP01', name:'Sales Demo 2', profile:'sales2' });
  assert.deepEqual(director, { runId:'salesdirector', dryRun:true, employeeId:'DEMO-QA-SALESDIRECTOR-EMP01', name:'Sales Director Demo', profile:'salesdirector' });
  for (const profile of ['sales1','sales2','salesdirector'] as const) {
    assert.equal(FIXTURE_PROFILES[profile].departmentCode, 'SALES');
  }
  assert.equal(FIXTURE_PROFILES.sales1.email(), 'salesdemo@awfishub.test');
  assert.equal(FIXTURE_PROFILES.sales2.email(), 'salesdemo2@awfishub.test');
  assert.equal(FIXTURE_PROFILES.salesdirector.email(), 'salesdirector@awfishub.test');
  assert.equal(FIXTURE_PROFILES.sales1.designation, 'Sales Employee');
  assert.equal(FIXTURE_PROFILES.salesdirector.designation, 'Sales Director');
  assert.throws(() => parseProvisionEmployeeArgs(['--run-id','salesdemo1','--profile','sales1','--name','Someone Else','--dry-run']), /Usage:/);
  assert.throws(() => parseProvisionEmployeeArgs(['--run-id','salesdemo1','--profile','sales1','--employee-id','DEMO-OTHER','--dry-run']), /Usage:/);
});

test('QA provisioning rejects unsafe or conflicting option combinations', () => {
  for (const args of [
    ['--run-id', 'hr0001'],
    ['--run-id', 'hr0001', '--dry-run', '--confirm-create'],
    ['--run-id', 'hr0001', '--employee-id', 'ADMIN-001', '--dry-run'],
    ['--run-id', 'hr0001', '--name', '  ', '--dry-run'],
    ['--run-id', 'hr0001', '--other', 'x', '--dry-run'],
  ]) assert.throws(() => parseProvisionEmployeeArgs(args), /Usage:/);
});

test('QA provisioning accepts only the approved project direct or Session Pooler connection', () => {
  assert.equal(isSupportedQaProvisioningUrl('postgresql://owner:secret@db.dvhunjdjfvowkbtmmvsf.supabase.co:5432/postgres?sslmode=require'), true);
  const approved = 'postgresql://awfishub_owner.dvhunjdjfvowkbtmmvsf:secret@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require';
  assert.equal(isSupportedQaProvisioningUrl(approved), true);
  for (const url of [
    approved.replace(':5432/', ':6543/'),
    approved.replace('aws-1-ap-southeast-1.pooler.supabase.com', 'aws-0-ap-south-1.pooler.supabase.com'),
    approved.replace('awfishub_owner.dvhunjdjfvowkbtmmvsf', 'awfishub_runtime.dvhunjdjfvowkbtmmvsf'),
    approved.replace('dvhunjdjfvowkbtmmvsf', 'aaaaaaaaaaaaaaaaaaaa'),
    approved.replace('/postgres?', '/other?'),
    approved.replace('sslmode=require', 'sslmode=disable'),
  ]) assert.equal(isSupportedQaProvisioningUrl(url), false);
});
