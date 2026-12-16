// Run: node --import tsx --test src/lib/counselor-inquiry-domain.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadActorContext, type RawActorData } from './authz-core';
import {
  COUNSELOR_INQUIRY_STATUSES,
  inquiryAccessDecision,
  normalizeInquiryEmail,
  normalizeInquiryMobile,
  validateInquiryTransition,
} from './counselor-inquiry-domain';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

function context(permissionScope: string | null) {
  const data: RawActorData = {
    actor: { id: ACTOR, status: 'ACTIVE', isDemo: false, identityVerified: true },
    roles: [{ code: permissionScope === 'ORG' ? 'FOUNDER' : 'COUNSELOR', isProtected: permissionScope === 'ORG' }],
    bundles: [], departmentGrants: [],
    holdings: permissionScope ? [{
      source: 'role', sourceCode: permissionScope === 'ORG' ? 'FOUNDER' : 'COUNSELOR',
      permission: 'counselor.inquiries.view', scope: permissionScope, isSensitive: false,
    }] : [],
    relations: { directReportIds: [], reportingTreeIds: [] },
  };
  const result = loadActorContext(ACTOR, data);
  assert.ok(result.ok);
  return result.ctx;
}

test('CNS-003 declares the exact proposed lifecycle and never enables ADMITTED in Batch 1', () => {
  assert.deepEqual(COUNSELOR_INQUIRY_STATUSES, [
    'NEW_INQUIRY', 'CONTACTED', 'COUNSELING_SCHEDULED', 'COUNSELED', 'INTERESTED',
    'ADMISSION_PENDING', 'ADMITTED', 'NOT_INTERESTED', 'CLOSED',
  ]);
  for (const from of COUNSELOR_INQUIRY_STATUSES) {
    assert.equal(validateInquiryTransition(from, 'ADMITTED', 'approved elsewhere').ok, false, `${from} -> ADMITTED`);
  }
});

test('CNS-003 accepts only explicit lifecycle transitions', () => {
  assert.equal(validateInquiryTransition('NEW_INQUIRY', 'CONTACTED').ok, true);
  assert.equal(validateInquiryTransition('CONTACTED', 'COUNSELING_SCHEDULED').ok, true);
  assert.equal(validateInquiryTransition('COUNSELING_SCHEDULED', 'COUNSELED').ok, true);
  assert.equal(validateInquiryTransition('COUNSELED', 'INTERESTED').ok, true);
  assert.equal(validateInquiryTransition('INTERESTED', 'ADMISSION_PENDING').ok, true);
  assert.equal(validateInquiryTransition('CONTACTED', 'COUNSELED').ok, false);
  assert.equal(validateInquiryTransition('ADMITTED', 'CLOSED').ok, false);
});

test('closure, not-interested, and reopening transitions require a meaningful reason', () => {
  for (const [from, to] of [
    ['NEW_INQUIRY', 'CLOSED'], ['CONTACTED', 'NOT_INTERESTED'],
    ['CLOSED', 'NEW_INQUIRY'], ['NOT_INTERESTED', 'NEW_INQUIRY'],
  ] as const) {
    assert.equal(validateInquiryTransition(from, to).ok, false, `${from} -> ${to} without reason`);
    const founderReopen = from === 'CLOSED' || from === 'NOT_INTERESTED';
    assert.equal(validateInquiryTransition(from, to, 'Prospective student requested follow-up', founderReopen).ok, true);
  }
  assert.equal(validateInquiryTransition('CONTACTED', 'NOT_INTERESTED', 'no').ok, false);
  assert.deepEqual(validateInquiryTransition('CLOSED', 'NEW_INQUIRY', 'Restarted contact'), { ok: false, error: 'FOUNDER_REOPEN_ONLY' });
});

test('Counselor inquiry access is limited to the assigned actor while Founder ORG scope sees all', () => {
  assert.equal(inquiryAccessDecision(context('OWN'), 'counselor.inquiries.view', ACTOR), 'allow');
  assert.equal(inquiryAccessDecision(context('OWN'), 'counselor.inquiries.view', OTHER), 'not_found');
  assert.equal(inquiryAccessDecision(context('OWN'), 'counselor.inquiries.view', null), 'not_found');
  assert.equal(inquiryAccessDecision(context('ORG'), 'counselor.inquiries.view', OTHER), 'allow');
  assert.equal(inquiryAccessDecision(context(null), 'counselor.inquiries.view', ACTOR), 'forbidden');
});

test('duplicate matching normalizes mobile numbers and email without merging identities', () => {
  assert.equal(normalizeInquiryMobile('+91 (98765) 43210'), '919876543210');
  assert.equal(normalizeInquiryEmail('  Ada.Example@Example.COM '), 'ada.example@example.com');
  assert.notEqual(normalizeInquiryMobile('+91 98765 43210'), normalizeInquiryMobile('+91 98765 43211'));
});
