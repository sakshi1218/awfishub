// HR onboarding status: a scoped, read-only view over the existing employee, RBAC and account-link records.
// It deliberately returns no token, token hash, Auth user id, verifier id, role name or permission name.
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { AUTH_ERRORS } from './auth-core';
import { canSeeEmail } from './employee-directory';
import { holdsAtOrg, scopeWhere, type ActorContext, type ContextResult, type WhereFragment } from './authz-core';
import { NO_STORE_HEADERS } from './request-security';

export const HR_ONBOARDING_VIEW_PERMISSION = 'employees.view';
export const HR_ONBOARDING_PAGE_SIZE = 50;
export function hrOnboardingSelect(now = new Date()) {
  return {
  id: true,
  employeeId: true,
  name: true,
  email: true,
  status: true,
  createdAt: true,
  joiningDate: true,
  departmentId: true,
  department: { select: { id: true, name: true } },
  identityVerifiedAt: true,
  authUserId: true,
  isDemo: true,
  accountLinkTokens: {
    where: { purpose: 'INVITE' },
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
    take: 1,
    select: { purpose: true, expiresAt: true, usedAt: true, revokedAt: true, delivery: { select: { status: true, acceptedAt: true } } },
  },
  roleAssignments: {
    where: { revokedAt: null, validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }], role: { isActive: true } },
    select: { id: true, role: { select: { code: true, isProtected: true, systemAssignOnly: true, permissions: { select: { permission: { select: { isSensitive: true } } } } } } },
  },
  permissionGrants: {
    where: { revokedAt: null, validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] },
    select: { id: true, permission: { select: { isSensitive: true } } },
  },
  bundleGrants: {
    where: { revokedAt: null, validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] },
    select: { id: true, bundle: { select: { permissions: { select: { permission: { select: { isSensitive: true } } } } } } },
  },
  departmentGrants: {
    where: { revokedAt: null, validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] },
    select: { id: true }, take: 1,
  },
  } satisfies Prisma.EmployeeSelect;
}

export type HrOnboardingRow = {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  status: string;
  createdAt: Date;
  joiningDate: Date;
  departmentId: string | null;
  department: { id: string; name: string } | null;
  identityVerifiedAt: Date | null;
  authUserId: string | null;
  isDemo: boolean;
  accountLinkTokens: { purpose: string; expiresAt: Date; usedAt: Date | null; revokedAt: Date | null; delivery?: { status: string; acceptedAt: Date | null } | null }[];
  roleAssignments: { id: string; role: { code: string; isProtected: boolean; systemAssignOnly: boolean; permissions: { permission: { isSensitive: boolean } }[] } }[];
  permissionGrants: { id: string; permission: { isSensitive: boolean } }[];
  bundleGrants: { id: string; bundle: { permissions: { permission: { isSensitive: boolean } }[] } }[];
  departmentGrants: { id: string }[];
};

export type InvitationStatus = 'NOT_ISSUED' | 'PENDING' | 'EXPIRED' | 'REVOKED' | 'USED';
export type InvitationDeliveryStatus = 'NOT_TRACKED' | 'PENDING' | 'SENDING' | 'ACCEPTED' | 'UNKNOWN' | 'FAILED';
export type AccessReadiness = 'READY' | 'EMPLOYMENT_INACTIVE' | 'NOT_ELIGIBLE' | 'IDENTITY_VERIFICATION_REQUIRED' | 'ACCOUNT_LINK_REQUIRED' | 'ROLE_ASSIGNMENT_REQUIRED';
export type HrOnboardingEntry = {
  id: string;
  employeeId: string;
  name: string;
  email?: string;
  employmentStatus: string;
  createdAt: string;
  joiningDate: string;
  department: { id: string; name: string } | null;
  identityStatus: 'VERIFIED' | 'UNVERIFIED';
  identityVerifiedAt: string | null;
  invitationStatus: InvitationStatus;
  invitationExpiresAt: string | null;
  invitationDeliveryStatus: InvitationDeliveryStatus;
  invitationAcceptedAt: string | null;
  accountLinked: boolean;
  accessReadiness: AccessReadiness;
  invitationEligible: boolean;
};

export function toHrOnboardingEntry(ctx: ActorContext, row: HrOnboardingRow, now = new Date()): HrOnboardingEntry {
  const latest = row.accountLinkTokens[0];
  let invitationStatus: InvitationStatus = 'NOT_ISSUED';
  let invitationExpiresAt: string | null = null;
  const delivery = latest?.delivery;
  const invitationDeliveryStatus = delivery && ['PENDING', 'SENDING', 'ACCEPTED', 'UNKNOWN', 'FAILED'].includes(delivery.status)
    ? delivery.status as InvitationDeliveryStatus : 'NOT_TRACKED';
  const invitationAcceptedAt = invitationDeliveryStatus === 'ACCEPTED' ? delivery?.acceptedAt?.toISOString() ?? null : null;
  if (latest) {
    if (latest.usedAt) invitationStatus = 'USED';
    else if (latest.revokedAt) invitationStatus = 'REVOKED';
    else if (latest.expiresAt.getTime() <= now.getTime()) invitationStatus = 'EXPIRED';
    else { invitationStatus = 'PENDING'; invitationExpiresAt = latest.expiresAt.toISOString(); }
  }

  const accountLinked = row.authUserId !== null;
  const hasEffectiveAssignment = row.roleAssignments.some((assignment) => assignment.role.permissions.length > 0)
    || row.permissionGrants.length > 0
    || row.bundleGrants.some((grant) => grant.bundle.permissions.length > 0)
    || row.departmentGrants.length > 0;
  let accessReadiness: AccessReadiness;
  if (row.status !== 'ACTIVE') accessReadiness = 'EMPLOYMENT_INACTIVE';
  else if (row.isDemo) accessReadiness = 'NOT_ELIGIBLE';
  else if (!row.identityVerifiedAt) accessReadiness = 'IDENTITY_VERIFICATION_REQUIRED';
  else if (!accountLinked) accessReadiness = 'ACCOUNT_LINK_REQUIRED';
  else if (!hasEffectiveAssignment) accessReadiness = 'ROLE_ASSIGNMENT_REQUIRED';
  else accessReadiness = 'READY';
  const protectedTarget = row.isDemo || row.roleAssignments.some((assignment) => assignment.role.isProtected || assignment.role.systemAssignOnly
    || assignment.role.code === 'FOUNDER' || assignment.role.permissions.some((permission) => permission.permission.isSensitive))
    || row.permissionGrants.some((grant) => grant.permission.isSensitive)
    || row.bundleGrants.some((grant) => grant.bundle.permissions.some((permission) => permission.permission.isSensitive));
  const invitationEligible = ctx.roles.has('HR') && holdsAtOrg(ctx, 'employees.invite')
    && row.status === 'ACTIVE' && !!row.identityVerifiedAt && !accountLinked && row.id !== ctx.actorId && !protectedTarget
    && invitationStatus !== 'PENDING';

  return {
    id: row.id,
    employeeId: row.employeeId,
    name: row.name,
    ...(canSeeEmail(ctx, row) ? { email: row.email } : {}),
    employmentStatus: row.status,
    createdAt: row.createdAt.toISOString(),
    joiningDate: row.joiningDate.toISOString(),
    department: row.department ? { id: row.department.id, name: row.department.name } : null,
    identityStatus: row.identityVerifiedAt ? 'VERIFIED' : 'UNVERIFIED',
    identityVerifiedAt: row.identityVerifiedAt?.toISOString() ?? null,
    invitationStatus,
    invitationExpiresAt,
    invitationDeliveryStatus,
    invitationAcceptedAt,
    accountLinked,
    accessReadiness,
    invitationEligible,
  };
}

export interface HrOnboardingDeps {
  authorize: () => Promise<ContextResult>;
  list: (where: WhereFragment, skip: number, take: number) => Promise<HrOnboardingRow[]>;
  count: (where: WhereFragment) => Promise<number>;
  deliveryReady?: () => Promise<boolean>;
  cleanupExpired?: () => Promise<number>;
}

const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
const error = (status: number, message: string) => json({ error: message }, status);

/** GET /api/hr/onboarding. HR or Founder, employees.view scope, fixed-size paging, no mutations. */
export async function handleListHrOnboarding(request: Request, deps: HrOnboardingDeps): Promise<NextResponse> {
  let auth: ContextResult;
  try { auth = await deps.authorize(); } catch { return error(503, AUTH_ERRORS.unavailable); }
  if (!auth.ok) return error(auth.status, auth.error);
  const ctx = auth.ctx;
  if (!ctx.roles.has('HR') && !ctx.isFounder) return error(403, 'HR onboarding access is required.');
  const scope = scopeWhere(ctx, HR_ONBOARDING_VIEW_PERMISSION, { employee: ['id'], department: ['departmentId'] });
  if (!scope.ok) return error(scope.status, scope.error);

  try {
    await deps.cleanupExpired?.().catch(() => 0);
    const total = await deps.count(scope.where);
    const pageCount = Math.max(1, Math.ceil(total / HR_ONBOARDING_PAGE_SIZE));
    const requested = Number(new URL(request.url).searchParams.get('page') ?? '1');
    const page = Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, pageCount) : 1;
    const rows = await deps.list(scope.where, (page - 1) * HR_ONBOARDING_PAGE_SIZE, HR_ONBOARDING_PAGE_SIZE);
    const now = new Date();
    const deliveryReady = ctx.roles.has('HR') && holdsAtOrg(ctx, 'employees.invite') && deps.deliveryReady ? await deps.deliveryReady().catch(() => false) : false;
    return json({ items: rows.map((row) => toHrOnboardingEntry(ctx, row, now)), page, pageSize: HR_ONBOARDING_PAGE_SIZE, total, pageCount, deliveryReady }, 200);
  } catch {
    return error(503, 'Employee onboarding status is temporarily unavailable.');
  }
}
