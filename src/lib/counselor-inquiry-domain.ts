import { canAccessRecord, type ActorContext, type RecordDecision } from './authz-core';

export const COUNSELOR_INQUIRY_STATUSES = [
  'NEW_INQUIRY', 'CONTACTED', 'COUNSELING_SCHEDULED', 'COUNSELED', 'INTERESTED',
  'ADMISSION_PENDING', 'ADMITTED', 'NOT_INTERESTED', 'CLOSED',
] as const;
export type CounselorInquiryStatus = (typeof COUNSELOR_INQUIRY_STATUSES)[number];

const TRANSITIONS: Readonly<Record<CounselorInquiryStatus, readonly CounselorInquiryStatus[]>> = {
  NEW_INQUIRY: ['CONTACTED', 'CLOSED'],
  CONTACTED: ['COUNSELING_SCHEDULED', 'NOT_INTERESTED', 'CLOSED'],
  COUNSELING_SCHEDULED: ['COUNSELED', 'NOT_INTERESTED', 'CLOSED'],
  COUNSELED: ['INTERESTED', 'ADMISSION_PENDING', 'NOT_INTERESTED', 'CLOSED'],
  INTERESTED: ['COUNSELING_SCHEDULED', 'ADMISSION_PENDING', 'NOT_INTERESTED', 'CLOSED'],
  ADMISSION_PENDING: ['INTERESTED', 'NOT_INTERESTED', 'CLOSED'],
  ADMITTED: [],
  NOT_INTERESTED: ['NEW_INQUIRY'],
  CLOSED: ['NEW_INQUIRY'],
};

export type InquiryTransitionResult =
  | { ok: true; reason: string | null }
  | { ok: false; error: 'INVALID_TRANSITION' | 'REASON_REQUIRED' | 'FOUNDER_REOPEN_ONLY' };

export function nextInquiryStatuses(from: CounselorInquiryStatus, actorIsFounder = false): CounselorInquiryStatus[] {
  return TRANSITIONS[from].filter((status) => status !== 'ADMITTED'
    && (!(from === 'CLOSED' || from === 'NOT_INTERESTED') || actorIsFounder));
}

export function validateInquiryTransition(
  from: CounselorInquiryStatus,
  to: CounselorInquiryStatus,
  reason?: string | null,
  actorIsFounder = false,
): InquiryTransitionResult {
  if (!TRANSITIONS[from]?.includes(to) || to === 'ADMITTED' || from === 'ADMITTED') return { ok: false, error: 'INVALID_TRANSITION' };
  const reopening = (from === 'CLOSED' || from === 'NOT_INTERESTED') && to === 'NEW_INQUIRY';
  if (reopening && !actorIsFounder) return { ok: false, error: 'FOUNDER_REOPEN_ONLY' };
  const normalizedReason = reason?.trim() || null;
  const reasonRequired = to === 'CLOSED' || to === 'NOT_INTERESTED' || reopening;
  if (reasonRequired && (!normalizedReason || normalizedReason.length < 5)) return { ok: false, error: 'REASON_REQUIRED' };
  return { ok: true, reason: normalizedReason };
}

export function inquiryAccessDecision(
  ctx: ActorContext,
  permission: string,
  assignedCounselorId: string | null,
): RecordDecision {
  return canAccessRecord(ctx, permission, {
    employeeIds: assignedCounselorId ? [assignedCounselorId] : [],
    isFounderRecord: false,
  });
}

export function normalizeInquiryEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeInquiryMobile(value: string): string {
  return value.replace(/\D/g, '');
}
