import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assertAcademicBatch } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody } from '@/lib/ops/core';

const STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'] as const;
const failure = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request: Request) {
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  if (!academicScope(auth.ctx, 'academic.attendance.view')) return failure(403, 'You do not have permission to view student attendance.');
  const sessionId = new URL(request.url).searchParams.get('sessionId');
  if (!sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId)) return failure(400, 'A valid sessionId is required.');
  try {
    const session = await prisma.trainingSession.findUnique({ where: { id: sessionId }, select: { id: true, batchId: true, title: true, startsAt: true, status: true, batch: { select: { code: true, name: true } } } });
    if (!session || !(await assertAcademicBatch(prisma, auth.ctx, 'academic.attendance.view', session.batchId))) return failure(404, 'Not found.');
    const enrollments = await prisma.batchEnrollment.findMany({
      where: { batchId: session.batchId, status: 'ENROLLED' }, orderBy: { student: { fullName: 'asc' } },
      select: { id: true, status: true, student: { select: { id: true, studentCode: true, fullName: true, status: true } }, attendance: { where: { sessionId }, select: { id: true, status: true, markedAt: true } } },
    });
    return NextResponse.json({ session, items: enrollments.map(({ attendance, ...row }) => ({ ...row, mark: attendance[0] ?? null })) }, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
  } catch { return failure(503, 'Academic data is temporarily unavailable.'); }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return failure(403, 'Invalid request origin.');
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  if (!academicScope(auth.ctx, 'academic.attendance.record')) return failure(403, 'You do not have permission to record student attendance.');
  const parsed = await readBody(request, ['sessionId', 'records']);
  if (!parsed.ok) return parsed.response;
  const sessionId = parsed.body.sessionId;
  const records = parsed.body.records;
  if (typeof sessionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(sessionId) || !Array.isArray(records) || records.length === 0 || records.length > 500) return failure(400, 'Attendance submission is invalid.');
  const rosterIds: string[] = [];
  for (const row of records) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || typeof (row as Record<string, unknown>).enrollmentId !== 'string' || !/^[0-9a-f-]{36}$/i.test((row as Record<string, unknown>).enrollmentId as string) || !(STATUSES as readonly unknown[]).includes((row as Record<string, unknown>).status)) {
      return failure(400, 'Every attendance row needs an authorized enrollment and supported status.');
    }
    rosterIds.push((row as Record<string, unknown>).enrollmentId as string);
  }
  if (new Set(rosterIds).size !== rosterIds.length) return failure(400, 'Duplicate roster identifiers are not allowed.');
  try {
    const result = await prisma.$transaction(async (tx) => {
      const session = await tx.trainingSession.findUnique({ where: { id: sessionId }, select: { id: true, batchId: true, status: true } });
      if (!session || !(await assertAcademicBatch(tx, auth.ctx, 'academic.attendance.record', session.batchId, true))) throw new Error('BATCH_FORBIDDEN');
      if (session.status === 'CANCELLED') throw new Error('SESSION_CLOSED');
      const enrollments = await tx.batchEnrollment.findMany({ where: { id: { in: rosterIds }, batchId: session.batchId, status: 'ENROLLED' }, select: { id: true } });
      if (enrollments.length !== rosterIds.length) throw new Error('ROSTER_INVALID');
      const existing = await tx.studentAttendance.findMany({ where: { sessionId, enrollmentId: { in: rosterIds } }, select: { enrollmentId: true } });
      if (existing.length) throw new Error('ALREADY_MARKED');
      const created: { id: string; enrollmentId: string; status: string }[] = [];
      for (const row of records as { enrollmentId: string; status: typeof STATUSES[number] }[]) {
        const mark = await tx.studentAttendance.create({ data: { sessionId, enrollmentId: row.enrollmentId, status: row.status, markedById: auth.ctx.actorId }, select: { id: true, enrollmentId: true, status: true } });
        created.push(mark);
        await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_ATTENDANCE_RECORD', entity: 'StudentAttendance', entityId: mark.id, details: JSON.stringify({ sessionId, enrollmentId: mark.enrollmentId, status: mark.status }) } });
      }
      return created;
    });
    return NextResponse.json({ items: result }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'BATCH_FORBIDDEN') return failure(404, 'Not found.');
    if (code === 'ROSTER_INVALID') return failure(422, 'One or more students are not enrolled in this session batch.');
    if (code === 'ALREADY_MARKED') return failure(409, 'Previously recorded attendance cannot be overwritten.');
    if (code === 'SESSION_CLOSED') return failure(409, 'Attendance cannot be recorded for a cancelled session.');
    return failure(409, 'Attendance could not be saved; no marks were changed.');
  }
}
