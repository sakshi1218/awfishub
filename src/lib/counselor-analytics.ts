import { NextResponse } from 'next/server';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { ActorContext } from './authz-core';
import { hasPermission } from './authz-core';
import { requireActor, type AuthzResult } from './authz';
import prisma from './prisma';

const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
const fail = (status: number, error: string) => json({ error }, status);
const INQUIRIES = 'counselor.inquiries.view';
const SESSIONS = 'counselor.sessions.view';
const FOLLOWUPS = 'counselor.followups.view';
const ADMISSIONS = 'counselor.admissions.view';
const OVERSIGHT = 'counselor.oversight.view';
const ANALYTICS_STATUSES = new Set(['NEW_INQUIRY', 'CONTACTED', 'COUNSELING_SCHEDULED', 'COUNSELED', 'INTERESTED', 'ADMISSION_PENDING', 'ADMITTED', 'NOT_INTERESTED', 'CLOSED', 'SCHEDULED', 'COMPLETED', 'PENDING', 'CANCELLED', 'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED']);

type Filters = { from: Date | null; to: Date | null; course: string; status: string };
type Scope = 'OWN' | 'ORG';
function scope(ctx: ActorContext, permission: string): Scope | null {
  if (!ctx.eligible || !hasPermission(ctx, permission)) return null;
  const holds = ctx.holdings.get(permission);
  return holds?.has('ORG') ? 'ORG' : holds?.has('OWN') ? 'OWN' : null;
}
export function parseCounselorAnalyticsFilters(url: URL): Filters | null {
  const readDate = (value: string | null, end: boolean) => {
    if (value === null || value === '') return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
    const date = new Date(`${value}T${end ? '23:59:59.999' : '00:00:00.000'}Z`);
    return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? undefined : date;
  };
  const from = readDate(url.searchParams.get('from'), false); const to = readDate(url.searchParams.get('to'), true);
  const course = (url.searchParams.get('course') ?? '').trim(); const status = (url.searchParams.get('status') ?? '').trim();
  if (from === undefined || to === undefined || (from && to && from > to) || course.length > 200 || (status && !ANALYTICS_STATUSES.has(status))) return null;
  return { from, to, course, status };
}
function dates(field: string, filters: Filters): Record<string, unknown> {
  return filters.from || filters.to ? { [field]: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } } : {};
}
function filtered(scope: Scope, actorId: string, field: string, filters: Filters, courseField?: string): Prisma.StudentInquiryWhereInput {
  return { AND: [
    { archivedAt: null }, ...(scope === 'OWN' ? [{ assignedCounselorId: actorId }] : []),
    dates(field, filters) as Prisma.StudentInquiryWhereInput,
    ...(filters.course && courseField ? [{ [courseField]: { contains: filters.course, mode: 'insensitive' } } as Prisma.StudentInquiryWhereInput] : []),
    ...(filters.status ? [{ status: filters.status }] : []),
  ] };
}
function relatedInquiry(scope: Scope, actorId: string): Prisma.StudentInquiryWhereInput {
  return { archivedAt: null, ...(scope === 'OWN' ? { assignedCounselorId: actorId } : {}) };
}
function csvCell(value: unknown): string {
  let text = value == null ? '' : value instanceof Date ? value.toISOString() : String(value);
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function handleCounselorAnalytics(request: Request, deps: { authorize?: () => Promise<AuthzResult>; db?: PrismaClient | Prisma.TransactionClient } = {}) {
  const auth = await (deps.authorize ?? requireActor)(); if (!auth.ok) return auth.response;
  const db = deps.db ?? prisma;
  const url = new URL(request.url); const filters = parseCounselorAnalyticsFilters(url);
  if (!filters) return fail(400, 'Date, course, or status filter is invalid.');
  const csvRequested = url.searchParams.get('format') === 'csv';
  const founder = auth.ctx.isFounder === true;
  if (founder && !scope(auth.ctx, OVERSIGHT)) return fail(403, 'Founder Counselor analytics permission is required.');
  const scopes = founder
    ? { inquiry: scope(auth.ctx, INQUIRIES) ?? 'ORG' as Scope, session: scope(auth.ctx, SESSIONS) ?? 'ORG' as Scope, followup: scope(auth.ctx, FOLLOWUPS) ?? 'ORG' as Scope, admission: scope(auth.ctx, ADMISSIONS) ?? 'ORG' as Scope }
    : { inquiry: scope(auth.ctx, INQUIRIES), session: scope(auth.ctx, SESSIONS), followup: scope(auth.ctx, FOLLOWUPS), admission: scope(auth.ctx, ADMISSIONS) };
  if (Object.values(scopes).some((value) => !value)) return fail(403, 'Counselor analytics access is unavailable.');
  const actor = auth.ctx.actorId;
  const iw = filtered(scopes.inquiry!, actor, 'createdAt', filters, 'interestedCourse');
  const sw: Prisma.CounselingSessionWhereInput = { inquiry: relatedInquiry(scopes.session!, actor), ...dates('startsAt', filters), ...(filters.status ? { status: filters.status } : {}), ...(filters.course ? { OR: [{ recommendedCourse: { title: { contains: filters.course, mode: 'insensitive' } } }, { inquiry: { is: { interestedCourse: { contains: filters.course, mode: 'insensitive' } } } }] } : {}) };
  const fw: Prisma.CounselorFollowUpWhereInput = { inquiry: relatedInquiry(scopes.followup!, actor), ...dates('dueAt', filters), ...(filters.status ? { status: filters.status } : {}), ...(filters.course ? { inquiry: { is: { AND: [{ archivedAt: null }, ...(scopes.followup === 'OWN' ? [{ assignedCounselorId: actor }] : []), { interestedCourse: { contains: filters.course, mode: 'insensitive' } }] } } } : {}) };
  const aw: Prisma.AdmissionApplicationWhereInput = { inquiry: relatedInquiry(scopes.admission!, actor), ...dates('createdAt', filters), ...(filters.status ? { status: filters.status } : {}), ...(filters.course ? { selectedCourse: { title: { contains: filters.course, mode: 'insensitive' } } } : {}) };
  try {
    const [inquiries, sessions, followUps, admissions, recentInquiries, recentSessions, recentFollowUps, recentAdmissions, courses] = await Promise.all([
      db.studentInquiry.count({ where: iw }), db.counselingSession.count({ where: sw }), db.counselorFollowUp.count({ where: fw }), db.admissionApplication.count({ where: aw }),
      db.studentInquiry.findMany({ where: iw, orderBy: { updatedAt: 'desc' }, take: csvRequested ? 5000 : 15, select: { id: true, reference: true, prospectiveStudentName: true, interestedCourse: true, status: true, updatedAt: true, assignedCounselor: { select: { name: true } } } }),
      db.counselingSession.findMany({ where: sw, orderBy: { updatedAt: 'desc' }, take: csvRequested ? 5000 : 15, select: { id: true, status: true, startsAt: true, updatedAt: true, inquiry: { select: { id: true, reference: true, prospectiveStudentName: true, assignedCounselorId: true, interestedCourse: true, createdAt: true, archivedAt: true } }, responsibleCounselor: { select: { name: true } } } }),
      db.counselorFollowUp.findMany({ where: fw, orderBy: { updatedAt: 'desc' }, take: csvRequested ? 5000 : 15, select: { id: true, status: true, dueAt: true, updatedAt: true, inquiry: { select: { id: true, reference: true, prospectiveStudentName: true, assignedCounselorId: true, interestedCourse: true, createdAt: true, archivedAt: true } }, assignedCounselor: { select: { name: true } } } }),
      db.admissionApplication.findMany({ where: aw, orderBy: { updatedAt: 'desc' }, take: csvRequested ? 5000 : 15, select: { id: true, admissionReference: true, status: true, updatedAt: true, createdAt: true, inquiry: { select: { id: true, reference: true, prospectiveStudentName: true, assignedCounselorId: true, interestedCourse: true, archivedAt: true } }, selectedCourse: { select: { title: true } }, assignedCounselor: { select: { name: true } } } }),
      db.course.findMany({ where: { status: { in: ['PUBLISHED', 'ACTIVE'] } }, orderBy: { title: 'asc' }, select: { id: true, title: true } }),
    ]);
    const activity = [
      ...recentInquiries.map((row) => ({ id: row.id, type: 'Inquiry', reference: row.reference, person: row.prospectiveStudentName, course: row.interestedCourse, status: row.status, at: row.updatedAt, counselor: row.assignedCounselor?.name ?? '' })),
      ...recentSessions.map((row) => ({ id: row.id, type: 'Counseling session', reference: row.inquiry.reference, person: row.inquiry.prospectiveStudentName, course: row.inquiry.interestedCourse, status: row.status, at: row.updatedAt, counselor: row.responsibleCounselor?.name ?? '' })),
      ...recentFollowUps.map((row) => ({ id: row.id, type: 'Follow-up', reference: row.inquiry.reference, person: row.inquiry.prospectiveStudentName, course: row.inquiry.interestedCourse, status: row.status, at: row.updatedAt, counselor: row.assignedCounselor?.name ?? '' })),
      ...recentAdmissions.map((row) => ({ id: row.id, type: 'Admission', reference: row.admissionReference, person: row.inquiry.prospectiveStudentName, course: row.selectedCourse.title, status: row.status, at: row.updatedAt, counselor: row.assignedCounselor?.name ?? '' })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());
    if (!csvRequested) activity.splice(30);
    const admitted = await db.studentInquiry.count({ where: { ...iw, status: 'ADMITTED' } });
    const payload = { filters: { from: filters.from?.toISOString().slice(0, 10) ?? '', to: filters.to?.toISOString().slice(0, 10) ?? '', course: filters.course, status: filters.status }, metrics: { inquiries, sessions, followUps, admissions, admissionsFromInquiries: inquiries ? Math.round(admitted * 1000 / inquiries) / 10 : 0, inquiryToAdmissionRate: inquiries ? Math.round(admitted * 1000 / inquiries) / 10 : 0 }, activity, courses };
    if (csvRequested) {
      const rows = [['Metric', 'Value'], ['Inquiries', inquiries], ['Counseling sessions', sessions], ['Follow-ups', followUps], ['Admissions', admissions], ['Inquiry to admission rate (%)', payload.metrics.inquiryToAdmissionRate], [], ['Activity type', 'Reference', 'Prospective student', 'Course', 'Status', 'Updated at', 'Counselor'], ...activity.map((item) => [item.type, item.reference, item.person, item.course, item.status, item.at, item.counselor])];
      return new NextResponse(`\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="counselor-analytics.csv"', 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
    }
    return json(payload);
  } catch { return fail(503, 'Counselor analytics are temporarily unavailable.'); }
}

export const counselorAnalyticsScope = scope;
export const counselorAnalyticsCsvCell = csvCell;
