import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assignedBatchIds, hasAcademicOrg } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody, text } from '@/lib/ops/core';

export async function GET(request: Request) {
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  const scope = academicScope(auth.ctx, 'academic.students.view');
  if (!scope) return NextResponse.json({ error: 'You do not have permission to view academic students.' }, { status: 403 });
  try {
    const url = new URL(request.url); const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100); const requestedBatch = url.searchParams.get('batchId');
    const allowedIds = scope === 'ORG' ? null : await assignedBatchIds(prisma, auth.ctx.actorId);
    const batchIds = allowedIds === null ? (requestedBatch ? [requestedBatch] : undefined) : allowedIds.filter((id) => !requestedBatch || id === requestedBatch);
    const enrollments = await prisma.batchEnrollment.findMany({
      where: { status: { in: ['ENROLLED', 'COMPLETED'] }, ...(batchIds ? { batchId: { in: batchIds } } : {}), ...(q ? { student: { OR: [{ fullName: { contains: q, mode: 'insensitive' } }, { studentCode: { contains: q, mode: 'insensitive' } }] } } : {}) },
      orderBy: [{ student: { fullName: 'asc' } }, { enrolledAt: 'desc' }], take: 300,
      select: { id: true, status: true, enrolledAt: true, student: { select: { id: true, studentCode: true, fullName: true, status: true } }, batch: { select: { id: true, code: true, name: true, course: { select: { code: true, version: true, title: true } } } }, attendance: { select: { status: true } } },
    });
    const items = enrollments.map(({ attendance, ...enrollment }) => ({ ...enrollment, attendanceSummary: attendance.reduce<Record<string, number>>((summary, row) => { const key = row.status.toLowerCase(); summary[key] = (summary[key] ?? 0) + 1; return summary; }, {}) }));
    return NextResponse.json({ items }, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
  } catch { return NextResponse.json({ error: 'Academic data is temporarily unavailable.' }, { status: 503 }); }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  if (!hasAcademicOrg(auth.ctx, 'academic.students.manage')) return NextResponse.json({ error: 'You do not have permission to manage student records.' }, { status: 403 });
  const parsed = await readBody(request, ['studentCode', 'fullName', 'email', 'phone']); if (!parsed.ok) return parsed.response;
  const errors: Record<string, string> = {};
  const studentCode = text(errors, parsed.body, 'studentCode', { max: 60, required: true });
  const fullName = text(errors, parsed.body, 'fullName', { max: 180, required: true });
  const email = text(errors, parsed.body, 'email', { max: 254 });
  const phone = text(errors, parsed.body, 'phone', { max: 40 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'email is invalid.';
  if (Object.keys(errors).length || !studentCode || !fullName) return NextResponse.json({ error: 'The request is invalid.', fields: errors }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const student = await tx.student.create({ data: { studentCode, fullName, email: email ?? null, phone: phone ?? null } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_STUDENT_CREATE', entity: 'Student', entityId: student.id, details: JSON.stringify({ studentCode }) } });
      return { id: student.id, studentCode: student.studentCode, fullName: student.fullName, status: student.status };
    });
    return NextResponse.json({ item }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch { return NextResponse.json({ error: 'Student could not be created. Check for an existing student code.' }, { status: 409 }); }
}
