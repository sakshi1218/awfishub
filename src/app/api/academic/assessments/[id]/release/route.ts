import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assertAcademicBatch } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { assessmentReadyForRelease } from '@/lib/academic-outcomes';

export async function POST(request: Request, { params }: { params: { id: string } }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  if (!academicScope(auth.ctx, 'academic.results.release')) return NextResponse.json({ error: 'You cannot release assessment results.' }, { status: 403 });
  try {
    const result = await prisma.$transaction(async (tx) => {
      const assessment = await tx.assessment.findUnique({ where: { id: params.id }, select: { id: true, batchId: true, status: true } });
      if (!assessment || !['PUBLISHED', 'CLOSED'].includes(assessment.status) || !await assertAcademicBatch(tx, auth.ctx, 'academic.results.release', assessment.batchId, true)) throw new Error('DENIED');
      const enrolledCount = await tx.batchEnrollment.count({ where: { batchId: assessment.batchId, status: 'ENROLLED' } });
      const marks = await tx.assessmentResult.findMany({ where: { assessmentId: assessment.id, enrollment: { status: 'ENROLLED' } }, select: { status: true, marksObtained: true } });
      if (!assessmentReadyForRelease(enrolledCount, marks)) throw new Error('PENDING');
      const released = await tx.assessmentResult.updateMany({ where: { assessmentId: assessment.id, status: 'GRADED', releasedAt: null }, data: { releasedAt: new Date(), releasedById: auth.ctx.actorId } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_RESULTS_RELEASE', entity: 'Assessment', entityId: assessment.id, details: JSON.stringify({ count: released.count, eligibleEnrollments: enrolledCount }) } });
      return { released: released.count };
    }, { isolationLevel: 'Serializable' });
    return NextResponse.json(result);
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    return NextResponse.json({ error: code === 'DENIED' ? 'Not found.' : code === 'PENDING' ? 'Record marks for every enrolled student before releasing results.' : 'Results could not be released.' }, { status: code === 'DENIED' ? 404 : 409 });
  }
}
