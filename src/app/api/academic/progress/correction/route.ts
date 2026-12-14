import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assertAcademicBatch } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody } from '@/lib/ops/core';

export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  if (!auth.ctx.isFounder || !academicScope(auth.ctx, 'academic.progress.update')) return NextResponse.json({ error: 'Founder academic correction authority is required.' }, { status: 403 });
  const parsed = await readBody(request, ['enrollmentId', 'topicId', 'status', 'progressPercent', 'remarks', 'reason']);
  if (!parsed.ok) return parsed.response;
  const { enrollmentId, topicId, status, progressPercent, remarks, reason } = parsed.body;
  if (typeof enrollmentId !== 'string' || typeof topicId !== 'string' || typeof reason !== 'string' || reason.trim().length < 5 || !['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'].includes(String(status)) || !Number.isInteger(progressPercent) || Number(progressPercent) < 0 || Number(progressPercent) > 100 || (status === 'NOT_STARTED' && progressPercent !== 0) || (status === 'IN_PROGRESS' && (Number(progressPercent) < 1 || Number(progressPercent) > 99)) || (status === 'COMPLETED' && progressPercent !== 100) || (remarks !== undefined && typeof remarks !== 'string')) return NextResponse.json({ error: 'Correction details and reason are required.' }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const enrollment = await tx.batchEnrollment.findUnique({ where: { id: enrollmentId }, select: { id: true, batchId: true, status: true, batch: { select: { courseId: true } } } });
      if (!enrollment || enrollment.status !== 'ENROLLED' || !await assertAcademicBatch(tx, auth.ctx, 'academic.progress.update', enrollment.batchId, true)) throw new Error('DENIED');
      const topic = await tx.courseTopic.findFirst({ where: { id: topicId, status: 'ACTIVE', module: { courseId: enrollment.batch.courseId, status: 'ACTIVE' } }, select: { id: true } });
      if (!topic) throw new Error('TOPIC');
      const where = { enrollmentId_topicId: { enrollmentId, topicId } };
      const before = await tx.courseProgress.findUnique({ where, select: { id: true, status: true, progressPercent: true, remarks: true } });
      const after = await tx.courseProgress.upsert({ where, create: { enrollmentId, topicId, status: String(status), progressPercent: Number(progressPercent), remarks: typeof remarks === 'string' ? remarks.trim() || null : null, updatedById: auth.ctx.actorId }, update: { status: String(status), progressPercent: Number(progressPercent), remarks: typeof remarks === 'string' ? remarks.trim() || null : null, updatedById: auth.ctx.actorId } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_PROGRESS_CORRECTION', entity: 'CourseProgress', entityId: after.id, details: JSON.stringify({ enrollmentId, topicId, before, after: { status: after.status, progressPercent: after.progressPercent, remarks: after.remarks }, reason: reason.trim() }) } });
      return after;
    }, { isolationLevel: 'Serializable' });
    return NextResponse.json({ item });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    return NextResponse.json({ error: code === 'DENIED' ? 'Not found.' : code === 'TOPIC' ? 'Topic does not belong to the enrolled course.' : 'Progress correction could not be saved.' }, { status: code === 'DENIED' ? 404 : code === 'TOPIC' ? 422 : 409 });
  }
}
