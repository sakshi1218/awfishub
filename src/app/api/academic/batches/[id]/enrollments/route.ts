import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { hasAcademicOrg } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody } from '@/lib/ops/core';

export async function POST(request: Request, { params }: { params: { id: string } }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  if (!hasAcademicOrg(auth.ctx, 'academic.enrollments.manage')) return NextResponse.json({ error: 'You do not have permission to manage enrollments.' }, { status: 403 });
  const parsed = await readBody(request, ['studentId']); if (!parsed.ok) return parsed.response;
  const studentId = parsed.body.studentId;
  if (typeof studentId !== 'string' || !/^[0-9a-f-]{36}$/i.test(studentId) || !/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: 'The request is invalid.' }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const [batch, student] = await Promise.all([
        tx.trainingBatch.findUnique({ where: { id: params.id }, select: { id: true, status: true } }),
        tx.student.findUnique({ where: { id: studentId }, select: { id: true, status: true } }),
      ]);
      if (!batch || !student) throw new Error('NOT_FOUND');
      if (!['PLANNED', 'ACTIVE'].includes(batch.status) || student.status !== 'ACTIVE') throw new Error('LIFECYCLE');
      const enrollment = await tx.batchEnrollment.create({ data: { batchId: batch.id, studentId: student.id, createdById: auth.ctx.actorId }, select: { id: true, batchId: true, studentId: true, status: true, enrolledAt: true } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_ENROLLMENT_CREATE', entity: 'BatchEnrollment', entityId: enrollment.id, details: JSON.stringify({ batchId: batch.id, studentId: student.id }) } });
      return enrollment;
    });
    return NextResponse.json({ item }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    return NextResponse.json({ error: code === 'NOT_FOUND' ? 'Not found.' : code === 'LIFECYCLE' ? 'The batch or student is not available for enrollment.' : 'Enrollment already exists or could not be created.' }, { status: code === 'NOT_FOUND' ? 404 : 409 });
  }
}
