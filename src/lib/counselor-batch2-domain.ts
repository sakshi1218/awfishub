export const COUNSELOR_INTERACTION_METHODS = ['PHONE', 'IN_PERSON', 'ONLINE', 'EMAIL', 'WHATSAPP', 'OTHER'] as const;
export const COUNSELOR_SESSION_STATES = ['SCHEDULED', 'COMPLETED', 'CANCELLED'] as const;
export const COUNSELOR_FOLLOW_UP_STATES = ['PENDING', 'COMPLETED', 'CANCELLED'] as const;
export const COUNSELOR_ADMISSION_STATES = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;

export type AdmissionState = (typeof COUNSELOR_ADMISSION_STATES)[number];

const ADMISSION_TRANSITIONS: Record<AdmissionState, readonly AdmissionState[]> = {
  DRAFT: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['UNDER_REVIEW', 'CANCELLED'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED'],
  APPROVED: ['CANCELLED'],
  REJECTED: ['SUBMITTED', 'CANCELLED'],
  CANCELLED: [],
};

export type AdmissionTransitionError = 'INVALID_TRANSITION' | 'FOUNDER_REQUIRED' | 'REASON_REQUIRED' | 'SELF_REVIEW' | 'ALREADY_CONVERTED';

export function validateAdmissionAction(input: {
  state: AdmissionState;
  action: 'submit' | 'start-review' | 'approve' | 'reject' | 'cancel' | 'resubmit' | 'edit-draft';
  founder: boolean;
  actorId: string;
  createdById: string;
  assignedCounselorId: string;
  converted: boolean;
  reason?: string | null;
}): { ok: true; next: AdmissionState } | { ok: false; error: AdmissionTransitionError } {
  const target: Record<typeof input.action, AdmissionState> = {
    submit: 'SUBMITTED', 'start-review': 'UNDER_REVIEW', approve: 'APPROVED', reject: 'REJECTED', cancel: 'CANCELLED', resubmit: 'SUBMITTED', 'edit-draft': 'DRAFT',
  };
  const next = target[input.action];
  if (input.action === 'edit-draft' && input.state !== 'DRAFT') return { ok: false, error: 'INVALID_TRANSITION' };
  if (input.converted && input.action === 'cancel') return { ok: false, error: 'ALREADY_CONVERTED' };
  if (input.action === 'start-review' || input.action === 'approve' || input.action === 'reject') {
    if (!input.founder) return { ok: false, error: 'FOUNDER_REQUIRED' };
    if ((input.action === 'approve' || input.action === 'reject') && (input.actorId === input.createdById || input.actorId === input.assignedCounselorId)) return { ok: false, error: 'SELF_REVIEW' };
  }
  if (!ADMISSION_TRANSITIONS[input.state].includes(next)) return { ok: false, error: 'INVALID_TRANSITION' };
  if (['approve', 'reject', 'cancel'].includes(input.action) && (input.reason?.trim().length ?? 0) < 5) return { ok: false, error: 'REASON_REQUIRED' };
  return { ok: true, next };
}

export function isFollowUpOverdue(status: string, dueAt: Date, now = new Date()): boolean {
  return status === 'PENDING' && dueAt.getTime() < now.getTime();
}

export function normalizeIdentityName(value: string): string {
  return value.trim().toLocaleLowerCase('en').replace(/\s+/g, ' ');
}

export function normalizeIdentityEmail(value: string | null | undefined): string | null {
  const normalized = value?.trim().toLowerCase();
  return normalized || null;
}

export function normalizeIdentityPhone(value: string | null | undefined): string | null {
  const normalized = value?.replace(/\D/g, '');
  return normalized || null;
}
