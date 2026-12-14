import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assignedBatchIds, hasAcademicOrg } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody, text } from '@/lib/ops/core';

const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET() {
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  const scope = academicScope(auth.ctx, 'academic.batches.view');
  if (!scope) return fail(403, 'You do not have permission to view course information.');
  try {
    const batchIds = scope === 'ORG' ? undefined : await assignedBatchIds(prisma, auth.ctx.actorId);
    const courses = await prisma.course.findMany({
      where: batchIds ? { batches: { some: { id: { in: batchIds } } } } : {},
      select: { id: true, code: true, version: true, title: true, provider: true, programme: true, description: true, status: true,
        modules: { orderBy: { sortOrder: 'asc' }, select: { id: true, code: true, title: true, sortOrder: true, topics: { orderBy: { sortOrder: 'asc' }, select: { id: true, code: true, title: true, sortOrder: true } } } } },
      orderBy: [{ code: 'asc' }, { version: 'desc' }], take: 100,
    });
    return NextResponse.json({ items: courses }, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
  } catch { return fail(503, 'Academic data is temporarily unavailable.'); }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return fail(403, 'Invalid request origin.');
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  if (!hasAcademicOrg(auth.ctx, 'academic.courses.manage')) return fail(403, 'You do not have permission to manage courses.');
  const parsed = await readBody(request, ['code', 'version', 'title', 'provider', 'programme', 'description']);
  if (!parsed.ok) return parsed.response;
  const errors: Record<string, string> = {};
  const code = text(errors, parsed.body, 'code', { max: 40, required: true });
  const title = text(errors, parsed.body, 'title', { max: 180, required: true });
  const provider = text(errors, parsed.body, 'provider', { max: 120, required: true });
  const programme = text(errors, parsed.body, 'programme', { max: 120, required: true });
  const description = text(errors, parsed.body, 'description', { max: 2000 });
  const version = parsed.body.version;
  if (!Number.isSafeInteger(version) || (version as number) < 1) errors.version = 'version must be a positive integer.';
  if (Object.keys(errors).length || !code || !title || !provider || !programme) return NextResponse.json({ error: 'The request is invalid.', fields: errors }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const course = await tx.course.create({ data: { code, version: version as number, title, provider, programme, description: description ?? null, status: 'DRAFT' } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_COURSE_CREATE', entity: 'Course', entityId: course.id, details: JSON.stringify({ code, version }) } });
      return course;
    });
    return NextResponse.json({ item }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch { return fail(409, 'Course could not be created. Check for an existing code and version.'); }
}
