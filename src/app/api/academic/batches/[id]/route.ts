import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assertAcademicBatch } from '@/lib/academic-authz';
import { hasAcademicOrg } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody, text } from '@/lib/ops/core';

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  if (!academicScope(auth.ctx, 'academic.batches.view')) return NextResponse.json({ error: 'You do not have permission to view academic batches.' }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  try {
    if (!(await assertAcademicBatch(prisma, auth.ctx, 'academic.batches.view', params.id))) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    const item = await prisma.trainingBatch.findUnique({ where: { id: params.id }, select: {
      id: true, code: true, name: true, status: true, startsAt: true, endsAt: true,
      course: { select: { id: true, code: true, version: true, title: true, provider: true, programme: true, modules: { orderBy: { sortOrder: 'asc' }, select: { id: true, code: true, title: true, topics: { orderBy: { sortOrder: 'asc' }, select: { id: true, code: true, title: true } } } } } },
      enrollments: { where: { status: { in: ['ENROLLED', 'COMPLETED'] } }, select: { id: true, status: true, enrolledAt: true, student: { select: { id: true, studentCode: true, fullName: true, status: true } } }, orderBy: { student: { fullName: 'asc' } } },
      sessions: { orderBy: { startsAt: 'asc' }, select: { id: true, title: true, startsAt: true, endsAt: true, status: true, deliveryMode: true, locationOrLink: true, topic: { select: { title: true } } } },
    } });
    return item ? NextResponse.json({ item }, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } }) : NextResponse.json({ error: 'Not found.' }, { status: 404 });
  } catch { return NextResponse.json({ error: 'Academic data is temporarily unavailable.' }, { status: 503 }); }
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  if (!auth.ctx.isFounder || !hasAcademicOrg(auth.ctx, 'academic.batches.manage')) return NextResponse.json({ error: 'Founder authorization is required to manage batch lifecycle.' }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const parsed = await readBody(request, ['status']); if (!parsed.ok) return parsed.response;
  const errors: Record<string, string> = {}; const status = text(errors, parsed.body, 'status', { max: 16, required: true });
  if (!status || !['PLANNED', 'ACTIVE', 'COMPLETED', 'CANCELLED'].includes(status)) errors.status = 'status is invalid.';
  if (Object.keys(errors).length || !status) return NextResponse.json({ error: 'The request is invalid.', fields: errors }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const batch = await tx.trainingBatch.findUnique({ where: { id: params.id }, select: { id: true, status: true, course: { select: { status: true } } } });
      if (!batch) throw new Error('NOT_FOUND');
      if (status === 'ACTIVE' && batch.course.status !== 'ACTIVE') throw new Error('COURSE_INACTIVE');
      const updated = await tx.trainingBatch.update({ where: { id: batch.id }, data: { status }, select: { id: true, code: true, name: true, status: true } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_BATCH_STATUS', entity: 'TrainingBatch', entityId: batch.id, details: JSON.stringify({ previousStatus: batch.status, status }) } });
      return updated;
    });
    return NextResponse.json({ item }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    return NextResponse.json({ error: code === 'NOT_FOUND' ? 'Not found.' : code === 'COURSE_INACTIVE' ? 'Activate the course version before activating its batch.' : 'Batch lifecycle change was refused.' }, { status: code === 'NOT_FOUND' ? 404 : 409 });
  }
}
