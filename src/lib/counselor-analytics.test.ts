import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadActorContext, type RawActorData } from './authz-core';
import { counselorAnalyticsCsvCell, counselorAnalyticsScope, parseCounselorAnalyticsFilters } from './counselor-analytics';
import {
  counselorAnalyticsCompletedSessionInterval,
  counselorAnalyticsInquiryContact,
  counselorAnalyticsInquiryReference,
  counselorAnalyticsReportDateRange,
} from './counselor-analytics-fixtures';

const ACTOR = '11111111-1111-4111-8111-111111111111';
function context(permission: string, permissionScope: 'OWN' | 'ORG' | null, founder = false) {
  const data: RawActorData = {
    actor: { id: ACTOR, status: 'ACTIVE', isDemo: false, identityVerified: true },
    roles: [{ code: founder ? 'FOUNDER' : 'COUNSELOR', isProtected: founder }],
    bundles: [], departmentGrants: [],
    holdings: permissionScope ? [{ source: 'role', sourceCode: founder ? 'FOUNDER' : 'COUNSELOR', permission, scope: permissionScope, isSensitive: false }] : [],
    relations: { directReportIds: [], reportingTreeIds: [] },
  };
  const result = loadActorContext(ACTOR, data);
  assert.ok(result.ok);
  return result.ctx;
}

test('Counselor analytics scope accepts only the assigned-record OWN grant', () => {
  assert.equal(counselorAnalyticsScope(context('counselor.inquiries.view', 'OWN'), 'counselor.inquiries.view'), 'OWN');
  assert.equal(counselorAnalyticsScope(context('counselor.inquiries.view', null), 'counselor.inquiries.view'), null);
  assert.equal(counselorAnalyticsScope(context('counselor.inquiries.view', 'ORG'), 'counselor.inquiries.view'), 'ORG');
});

test('Founder analytics scope requires its organization-wide permission', () => {
  const withOversight = context('counselor.oversight.view', 'ORG', true);
  assert.equal(counselorAnalyticsScope(withOversight, 'counselor.oversight.view'), 'ORG');
  const withoutOversight = context('counselor.inquiries.view', 'ORG', true);
  assert.equal(counselorAnalyticsScope(withoutOversight, 'counselor.oversight.view'), null);
});

test('analytics filters validate calendar dates, ordering and supported record statuses', () => {
  const filters = parseCounselorAnalyticsFilters(new URL('https://local.test/api?from=2026-01-01&to=2026-01-31&course=Course&status=COMPLETED'));
  assert.ok(filters);
  assert.equal(filters.course, 'Course');
  assert.equal(filters.status, 'COMPLETED');
  assert.equal(parseCounselorAnalyticsFilters(new URL('https://local.test/api?from=2026-02-30')), null);
  assert.equal(parseCounselorAnalyticsFilters(new URL('https://local.test/api?from=2026-02-01&to=2026-01-01')), null);
  assert.equal(parseCounselorAnalyticsFilters(new URL('https://local.test/api?status=ADMIN')), null);
});

test('CSV cells quote delimiters and neutralize spreadsheet formulas', () => {
  assert.equal(counselorAnalyticsCsvCell('Smith, "Sam"'), '"Smith, ""Sam"""');
  assert.equal(counselorAnalyticsCsvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
});

test('analytics PostgreSQL fixtures satisfy reference, normalized-contact and lifecycle constraints', () => {
  const now = new Date('2026-12-15T12:00:00.000Z');
  const reference = counselorAnalyticsInquiryReference('20261215', 'ABCDEF12', 'A001');
  assert.match(reference, /^INQ-20261215-ABCDEF12A001$/);
  assert.throws(() => counselorAnalyticsInquiryReference('20261215', 'ABCDEF12', 'U001'));

  const contact = counselorAnalyticsInquiryContact('CNS Analytics Applicant', 'ABCDEF1234567890', '1234', '1');
  assert.match(contact.mobileNumber, /^\+91 98\d{5}$/);
  assert.equal(contact.mobileNormalized, contact.mobileNumber.replace(/\D/g, ''));
  assert.match(contact.email, /^[^\s@]+@example\.invalid$/);
  assert.equal(contact.emailNormalized, contact.email.trim().toLowerCase());

  const { startsAt, endsAt } = counselorAnalyticsCompletedSessionInterval(now);
  assert.ok(startsAt < endsAt && endsAt < now, 'completed session must have a positive duration and end in the past');
  const { from, to } = counselorAnalyticsReportDateRange(now);
  assert.ok(from <= startsAt.toISOString().slice(0, 10));
  assert.ok(endsAt.toISOString().slice(0, 10) <= to);
});
