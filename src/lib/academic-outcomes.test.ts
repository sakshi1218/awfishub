import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertResultNotReleased, assessmentReadyForRelease, calculateTopicProgress, countPendingMarks, isValidAssessmentTransition } from './academic-outcomes';

test('progress weights active topics equally and counts missing rows as zero', () => {
  assert.equal(calculateTopicProgress([{ id: 'a' }, { id: 'b' }, { id: 'c' }], [{ topicId: 'a', progressPercent: 100 }, { topicId: 'b', progressPercent: 50 }]), 50);
});

test('progress is unavailable when the curriculum has no active topics', () => {
  assert.equal(calculateTopicProgress([], [{ topicId: 'x', progressPercent: 100 }]), null);
});

test('module progress is calculated from only that module topic set', () => {
  assert.equal(calculateTopicProgress([{ id: 'one' }, { id: 'two' }], [{ topicId: 'one', progressPercent: 100 }]), 50);
});

test('pending grading counts missing students and excludes unmarked result rows from graded', () => {
  assert.equal(countPendingMarks(3, [{ status: 'GRADED', marksObtained: 10 }, { status: 'PENDING_REVIEW', marksObtained: null }]), 2);
});

test('result release requires at least one enrollee and a mark for every active enrollee', () => {
  assert.equal(assessmentReadyForRelease(0, []), false);
  assert.equal(assessmentReadyForRelease(2, [{ status: 'GRADED', marksObtained: 1 }]), false);
  assert.equal(assessmentReadyForRelease(2, [{ status: 'GRADED', marksObtained: 1 }, { status: 'GRADED', marksObtained: 0 }]), true);
});

test('assessment lifecycle only moves forward through approved transitions', () => {
  assert.equal(isValidAssessmentTransition('DRAFT', 'PUBLISHED'), true);
  assert.equal(isValidAssessmentTransition('PUBLISHED', 'CLOSED'), true);
  assert.equal(isValidAssessmentTransition('CLOSED', 'ARCHIVED'), true);
  assert.equal(isValidAssessmentTransition('DRAFT', 'CLOSED'), false);
  assert.equal(isValidAssessmentTransition('ARCHIVED', 'PUBLISHED'), false);
});

test('released results reject Trainer grading while unreleased results remain editable', () => {
  assert.doesNotThrow(() => assertResultNotReleased(null));
  assert.throws(() => assertResultNotReleased(new Date('2026-12-14T00:00:00Z')), { message: 'RELEASED' });
});
