import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { hasAcademicOrg } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody, text } from '@/lib/ops/core';

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  if (!hasAcademicOrg(auth.ctx, 'academic.courses.manage')) return NextResponse.json({ error: 'You do not have permission to manage courses.' }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const parsed = await readBody(request, ['status']);
  if (!parsed.ok) return parsed.response;
  const errors: Record<string, string> = {};
  const status = text(errors, parsed.body, 'status', { max: 16, required: true });
  if (status !== 'ACTIVE' && status !== 'ARCHIVED') errors.status = 'status must be ACTIVE or ARCHIVED.';
  if (Object.keys(errors).length || !status) return NextResponse.json({ error: 'The request is invalid.', fields: errors }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const current = await tx.course.findUnique({ where: { id: params.id }, select: { id: true, status: true } });
      if (!current) throw new Error('NOT_FOUND');
      if (current.status !== 'DRAFT' && current.status !== status) throw new Error('INVALID_LIFECYCLE');
      const updated = await tx.course.update({ where: { id: params.id }, data: { status }, select: { id: true, code: true, version: true, status: true } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: `ACADEMIC_COURSE_${status}`, entity: 'Course', entityId: updated.id, details: JSON.stringify({ previousStatus: current.status, status }) } });
      return updated;
    });
    return NextResponse.json({ item }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    return NextResponse.json({ error: code === 'NOT_FOUND' ? 'Not found.' : 'Course lifecycle change was refused.' }, { status: code === 'NOT_FOUND' ? 404 : 409 });
  }
}
