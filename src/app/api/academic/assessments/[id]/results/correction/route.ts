import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assertAcademicBatch } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody } from '@/lib/ops/core';

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  if (!auth.ctx.isFounder || !academicScope(auth.ctx, 'academic.results.grade')) return NextResponse.json({ error: 'Founder result correction authority is required.' }, { status: 403 });
  const parsed = await readBody(request, ['enrollmentId', 'marksObtained', 'feedback', 'reason']);
  if (!parsed.ok) return parsed.response;
  const { enrollmentId, marksObtained, feedback, reason } = parsed.body;
  if (typeof enrollmentId !== 'string' || !Number.isFinite(Number(marksObtained)) || Number(marksObtained) < 0 || (feedback !== undefined && typeof feedback !== 'string') || typeof reason !== 'string' || reason.trim().length < 5) return NextResponse.json({ error: 'A valid mark and mandatory correction reason are required.' }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const assessment = await tx.assessment.findUnique({ where: { id: params.id }, select: { id: true, batchId: true, maxMarks: true } });
      if (!assessment || !await assertAcademicBatch(tx, auth.ctx, 'academic.results.grade', assessment.batchId, true)) throw new Error('DENIED');
      if (Number(marksObtained) > Number(assessment.maxMarks)) throw new Error('MAX');
      const existing = await tx.assessmentResult.findUnique({ where: { assessmentId_enrollmentId: { assessmentId: params.id, enrollmentId } }, select: { id: true, enrollmentId: true, marksObtained: true, feedback: true, status: true, releasedAt: true, releasedById: true } });
      if (!existing || !existing.releasedAt) throw new Error('NOT_RELEASED');
      const result = await tx.assessmentResult.update({ where: { id: existing.id }, data: { marksObtained: Number(marksObtained), feedback: typeof feedback === 'string' ? feedback.trim() || null : existing.feedback, status: 'GRADED', gradedById: auth.ctx.actorId, gradedAt: new Date(), correctedAt: new Date(), correctedById: auth.ctx.actorId, correctionReason: reason.trim() } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_RELEASED_RESULT_CORRECTION', entity: 'AssessmentResult', entityId: existing.id, details: JSON.stringify({ assessmentId: params.id, enrollmentId, before: { marksObtained: existing.marksObtained, feedback: existing.feedback, releasedAt: existing.releasedAt, releasedById: existing.releasedById }, after: { marksObtained: result.marksObtained, feedback: result.feedback, releasedAt: result.releasedAt, releasedById: result.releasedById }, reason: reason.trim() }) } });
      return result;
    }, { isolationLevel: 'Serializable' });
    return NextResponse.json({ item });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    const status = code === 'DENIED' ? 404 : code === 'MAX' ? 400 : code === 'NOT_RELEASED' ? 409 : 409;
    return NextResponse.json({ error: code === 'DENIED' ? 'Not found.' : code === 'MAX' ? 'Marks exceed the assessment maximum.' : code === 'NOT_RELEASED' ? 'Only a released result can use Founder correction.' : 'Result correction could not be saved.' }, { status });
  }
}
