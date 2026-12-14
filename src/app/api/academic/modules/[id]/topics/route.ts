import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { hasAcademicOrg } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody, text } from '@/lib/ops/core';

export async function POST(request: Request, { params }: { params: { id: string } }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  if (!hasAcademicOrg(auth.ctx, 'academic.courses.manage')) return NextResponse.json({ error: 'You do not have permission to manage curriculum.' }, { status: 403 });
  const parsed = await readBody(request, ['code', 'title', 'sortOrder']); if (!parsed.ok) return parsed.response;
  const errors: Record<string, string> = {};
  const code = text(errors, parsed.body, 'code', { max: 40, required: true });
  const title = text(errors, parsed.body, 'title', { max: 180, required: true });
  const sortOrder = parsed.body.sortOrder;
  if (!Number.isSafeInteger(sortOrder) || (sortOrder as number) < 0) errors.sortOrder = 'sortOrder must be a non-negative integer.';
  if (Object.keys(errors).length || !code || !title) return NextResponse.json({ error: 'The request is invalid.', fields: errors }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const courseModule = await tx.courseModule.findUnique({ where: { id: params.id }, select: { id: true, course: { select: { id: true, status: true } } } });
      if (!courseModule || courseModule.course.status === 'ARCHIVED' || await tx.trainingBatch.count({ where: { courseId: courseModule.course.id, status: 'ACTIVE' } })) throw new Error('COURSE_LOCKED');
      const topic = await tx.courseTopic.create({ data: { moduleId: params.id, code, title, sortOrder: sortOrder as number } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_TOPIC_CREATE', entity: 'CourseTopic', entityId: topic.id, details: JSON.stringify({ moduleId: params.id, code }) } });
      return topic;
    });
    return NextResponse.json({ item }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch { return NextResponse.json({ error: 'Topic creation conflicted with course lifecycle or an existing code.' }, { status: 409 }); }
}
