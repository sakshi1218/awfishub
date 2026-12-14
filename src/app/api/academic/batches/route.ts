import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assignedBatchIds, hasAcademicOrg } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody, text, timestamp } from '@/lib/ops/core';

const failure = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request: Request) {
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  const scope = academicScope(auth.ctx, 'academic.batches.view');
  if (!scope) return failure(403, 'You do not have permission to view academic batches.');
  try {
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
    const status = url.searchParams.get('status');
    const batchIds = scope === 'ORG' ? undefined : await assignedBatchIds(prisma, auth.ctx.actorId);
    const where = { ...(batchIds ? { id: { in: batchIds } } : {}), ...(status ? { status } : {}), ...(q ? { OR: [{ code: { contains: q, mode: 'insensitive' as const } }, { name: { contains: q, mode: 'insensitive' as const } }, { course: { title: { contains: q, mode: 'insensitive' as const } } }] } : {}) };
    const items = await prisma.trainingBatch.findMany({
      where, orderBy: [{ startsAt: 'desc' }, { code: 'asc' }], take: 100,
      select: { id: true, code: true, name: true, status: true, startsAt: true, endsAt: true, course: { select: { id: true, code: true, version: true, title: true } }, _count: { select: { enrollments: true, sessions: true } } },
    });
    return NextResponse.json({ items }, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
  } catch { return failure(503, 'Academic data is temporarily unavailable.'); }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return failure(403, 'Invalid request origin.');
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  if (!hasAcademicOrg(auth.ctx, 'academic.batches.manage')) return failure(403, 'You do not have permission to manage academic batches.');
  const parsed = await readBody(request, ['courseId', 'code', 'name', 'startsAt', 'endsAt']);
  if (!parsed.ok) return parsed.response;
  const errors: Record<string, string> = {};
  const courseId = text(errors, parsed.body, 'courseId', { max: 36, min: 36, required: true });
  const code = text(errors, parsed.body, 'code', { max: 80, required: true });
  const name = text(errors, parsed.body, 'name', { max: 160, required: true });
  const startsAt = timestamp(errors, parsed.body, 'startsAt', true);
  const endsAt = timestamp(errors, parsed.body, 'endsAt', true);
  if (typeof courseId !== 'string' || !/^[0-9a-f-]{36}$/i.test(courseId)) errors.courseId = 'courseId must be a UUID.';
  if (Object.keys(errors).length || !(startsAt instanceof Date) || !(endsAt instanceof Date) || !code || !name) {
    return NextResponse.json({ error: 'The request is invalid.', fields: errors }, { status: 400 });
  }
  if (endsAt <= startsAt) return failure(400, 'Batch end must be after batch start.');
  const safeCourseId = typeof courseId === 'string' ? courseId : '';
  const safeCode = typeof code === 'string' ? code : '';
  const safeName = typeof name === 'string' ? name : '';
  try {
    const item = await prisma.$transaction(async (tx) => {
      const course = await tx.course.findUnique({ where: { id: safeCourseId }, select: { id: true, status: true } });
      if (!course || course.status !== 'ACTIVE') throw new Error('COURSE_NOT_ACTIVE');
      const batch = await tx.trainingBatch.create({ data: { courseId: safeCourseId, code: safeCode, name: safeName, startsAt, endsAt, status: 'PLANNED', createdById: auth.ctx.actorId }, select: { id: true, code: true, name: true, status: true, startsAt: true, endsAt: true, courseId: true } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_BATCH_CREATE', entity: 'TrainingBatch', entityId: batch.id, details: JSON.stringify({ courseId, code, status: 'PLANNED' }) } });
      return batch;
    });
    return NextResponse.json({ item }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return failure(error instanceof Error && error.message === 'COURSE_NOT_ACTIVE' ? 409 : 409, 'The batch could not be created. Check the course and batch details.');
  }
}
