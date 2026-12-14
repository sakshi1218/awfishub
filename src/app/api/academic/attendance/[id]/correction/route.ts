import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { hasAcademicOrg } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody, text } from '@/lib/ops/core';

const statuses = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'] as const;
const failure = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  if (!isSameOriginRequest(request)) return failure(403, 'Invalid request origin.');
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  if (!auth.ctx.isFounder || !hasAcademicOrg(auth.ctx, 'academic.attendance.correct')) return failure(403, 'Founder authorization is required to correct recorded student attendance.');
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return failure(404, 'Not found.');
  const parsed = await readBody(request, ['status', 'reason']);
  if (!parsed.ok) return parsed.response;
  const errors: Record<string, string> = {};
  const status = text(errors, parsed.body, 'status', { max: 16, required: true });
  const reason = text(errors, parsed.body, 'reason', { max: 1000, required: true, min: 5 });
  if (status && !(statuses as readonly string[]).includes(status)) errors.status = 'Attendance status is invalid.';
  if (Object.keys(errors).length || !status || !reason) return NextResponse.json({ error: 'The request is invalid.', fields: errors }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const previous = await tx.studentAttendance.findUnique({ where: { id: params.id }, select: { id: true, status: true, sessionId: true, enrollmentId: true } });
      if (!previous) throw new Error('NOT_FOUND');
      const updated = await tx.studentAttendance.update({ where: { id: previous.id }, data: { status, correctedAt: new Date(), correctedById: auth.ctx.actorId, correctionReason: reason }, select: { id: true, status: true, correctedAt: true } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_ATTENDANCE_CORRECT', entity: 'StudentAttendance', entityId: previous.id,
        details: JSON.stringify({ sessionId: previous.sessionId, enrollmentId: previous.enrollmentId, previousStatus: previous.status, newStatus: status, reason }) } });
      return updated;
    });
    return NextResponse.json({ item }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) { return failure(error instanceof Error && error.message === 'NOT_FOUND' ? 404 : 409, 'Attendance correction could not be saved.'); }
}
