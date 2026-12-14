export type ActiveTopic = { id: string };
export type TopicProgress = { topicId: string; progressPercent: number };
export type AssessmentMark = { status: string; marksObtained: unknown; releasedAt: Date | string | null };

export function calculateTopicProgress(topics: ActiveTopic[], progress: TopicProgress[]): number | null {
  if (topics.length === 0) return null;
  const values = new Map(progress.map((row) => [row.topicId, row.progressPercent]));
  return Math.round(topics.reduce((total, topic) => total + (values.get(topic.id) ?? 0), 0) / topics.length);
}

export function countPendingMarks(enrolledCount: number, marks: Pick<AssessmentMark, 'status' | 'marksObtained'>[]): number {
  const gradedCount = marks.filter((mark) => mark.status === 'GRADED' && mark.marksObtained !== null).length;
  return Math.max(0, enrolledCount - gradedCount);
}

export function assessmentReadyForRelease(enrolledCount: number, marks: Pick<AssessmentMark, 'status' | 'marksObtained'>[]): boolean {
  return enrolledCount > 0 && countPendingMarks(enrolledCount, marks) === 0;
}

export function isValidAssessmentTransition(current: string, next: string): boolean {
  return (current === 'DRAFT' && next === 'PUBLISHED') || (current === 'PUBLISHED' && next === 'CLOSED') || (current === 'CLOSED' && next === 'ARCHIVED');
}

export function assertResultNotReleased(releasedAt: Date | string | null): void {
  if (releasedAt) throw new Error('RELEASED');
}
