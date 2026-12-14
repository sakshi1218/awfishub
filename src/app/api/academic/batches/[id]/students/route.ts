import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { hasAcademicOrg } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody, text } from '@/lib/ops/core';

export async function POST(request: Request, { params }: { params: { id: string } }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  if (!hasAcademicOrg(auth.ctx, 'academic.students.manage') || !hasAcademicOrg(auth.ctx, 'academic.enrollments.manage')) return NextResponse.json({ error: 'You do not have permission to create and enroll students.' }, { status: 403 });
  const parsed = await readBody(request, ['studentCode', 'fullName', 'email', 'phone']); if (!parsed.ok) return parsed.response;
  const errors: Record<string, string> = {};
  const studentCode = text(errors, parsed.body, 'studentCode', { max: 60, required: true });
  const fullName = text(errors, parsed.body, 'fullName', { max: 180, required: true });
  const email = text(errors, parsed.body, 'email', { max: 254 });
  const phone = text(errors, parsed.body, 'phone', { max: 40 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'email is invalid.';
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) errors.batchId = 'batchId is invalid.';
  if (Object.keys(errors).length || !studentCode || !fullName) return NextResponse.json({ error: 'The request is invalid.', fields: errors }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const batch = await tx.trainingBatch.findFirst({ where: { id: params.id, status: { in: ['PLANNED', 'ACTIVE'] } }, select: { id: true } });
      if (!batch) throw new Error('BATCH_NOT_FOUND');
      const student = await tx.student.create({ data: { studentCode, fullName, email: email ?? null, phone: phone ?? null } });
      const enrollment = await tx.batchEnrollment.create({ data: { batchId: batch.id, studentId: student.id, createdById: auth.ctx.actorId } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_STUDENT_CREATE', entity: 'Student', entityId: student.id, details: JSON.stringify({ studentCode }) } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_ENROLLMENT_CREATE', entity: 'BatchEnrollment', entityId: enrollment.id, details: JSON.stringify({ batchId: batch.id, studentId: student.id }) } });
      return { student: { id: student.id, studentCode: student.studentCode, fullName: student.fullName, status: student.status }, enrollment: { id: enrollment.id, status: enrollment.status, enrolledAt: enrollment.enrolledAt } };
    });
    return NextResponse.json({ item }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    return NextResponse.json({ error: code === 'BATCH_NOT_FOUND' ? 'Not found.' : 'Student or enrollment could not be created. Check for a duplicate student code.' }, { status: code === 'BATCH_NOT_FOUND' ? 404 : 409 });
  }
}
