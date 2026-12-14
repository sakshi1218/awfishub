import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assignedBatchIds, assertAcademicBatch } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody, text, timestamp } from '@/lib/ops/core';

const failure = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request: Request) {
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  const scope = academicScope(auth.ctx, 'academic.sessions.view');
  if (!scope) return failure(403, 'You do not have permission to view training sessions.');
  try {
    const url = new URL(request.url);
    const requestedBatch = url.searchParams.get('batchId');
    const fromText = url.searchParams.get('from');
    const toText = url.searchParams.get('to');
    const from = fromText && !Number.isNaN(Date.parse(fromText)) ? new Date(fromText) : undefined;
    const to = toText && !Number.isNaN(Date.parse(toText)) ? new Date(toText) : undefined;
    const allowedIds = scope === 'ORG' ? null : await assignedBatchIds(prisma, auth.ctx.actorId);
    const batchIds = allowedIds === null ? (requestedBatch ? [requestedBatch] : undefined) : allowedIds.filter((id) => !requestedBatch || id === requestedBatch);
    const items = await prisma.trainingSession.findMany({
      where: { ...(batchIds ? { batchId: { in: batchIds } } : {}), ...(from || to ? { startsAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {}) },
      orderBy: { startsAt: 'asc' }, take: 250,
      select: { id: true, title: true, startsAt: true, endsAt: true, deliveryMode: true, locationOrLink: true, status: true,
        batch: { select: { id: true, code: true, name: true, course: { select: { code: true, title: true, version: true } } } },
        topic: { select: { id: true, code: true, title: true } }, _count: { select: { attendance: true } } },
    });
    return NextResponse.json({ items }, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
  } catch { return failure(503, 'Academic data is temporarily unavailable.'); }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return failure(403, 'Invalid request origin.');
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  const isFounderScheduler = academicScope(auth.ctx, 'academic.sessions.manage') === 'ORG';
  const isTrainerScheduler = academicScope(auth.ctx, 'academic.sessions.schedule') === 'ASSIGNED_BATCHES';
  if (!isFounderScheduler && !isTrainerScheduler) return failure(403, 'You do not have permission to schedule this session.');
  const parsed = await readBody(request, ['batchId', 'topicId', 'title', 'startsAt', 'endsAt', 'deliveryMode', 'locationOrLink']);
  if (!parsed.ok) return parsed.response;
  const errors: Record<string, string> = {};
  const batchId = text(errors, parsed.body, 'batchId', { max: 36, min: 36, required: true });
  const topicId = text(errors, parsed.body, 'topicId', { max: 36, min: 36 });
  const title = text(errors, parsed.body, 'title', { max: 180, required: true });
  const startsAt = timestamp(errors, parsed.body, 'startsAt', true);
  const endsAt = timestamp(errors, parsed.body, 'endsAt', true);
  const deliveryMode = text(errors, parsed.body, 'deliveryMode', { max: 20, required: true });
  const locationOrLink = text(errors, parsed.body, 'locationOrLink', { max: 2048 });
  if (typeof batchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(batchId)) errors.batchId = 'batchId must be a UUID.';
  if (topicId && !/^[0-9a-f-]{36}$/i.test(topicId)) errors.topicId = 'topicId must be a UUID.';
  if (!['IN_PERSON', 'ONLINE', 'HYBRID'].includes(deliveryMode ?? '')) errors.deliveryMode = 'deliveryMode is invalid.';
  if (locationOrLink && /^https?:/i.test(locationOrLink)) {
    try { const link = new URL(locationOrLink); if (link.protocol !== 'https:' || link.username || link.password) errors.locationOrLink = 'Meeting links must use HTTPS and cannot include credentials.'; }
    catch { errors.locationOrLink = 'locationOrLink must be a safe HTTPS URL or a location.'; }
  }
  if (Object.keys(errors).length || !(startsAt instanceof Date) || !(endsAt instanceof Date) || !title || !batchId || !deliveryMode) {
    return NextResponse.json({ error: 'The request is invalid.', fields: errors }, { status: 400 });
  }
  if (endsAt <= startsAt) return failure(400, 'Session end must be after session start.');
  try {
    const item = await prisma.$transaction(async (tx) => {
      const permitted = await assertAcademicBatch(tx, auth.ctx,
        isFounderScheduler ? 'academic.sessions.manage' : 'academic.sessions.schedule', batchId, true);
      if (!permitted) throw new Error('BATCH_FORBIDDEN');
      const batch = await tx.trainingBatch.findFirst({ where: { id: batchId, status: { in: ['PLANNED', 'ACTIVE'] } }, select: { id: true, startsAt: true, endsAt: true } });
      if (!batch) throw new Error('BATCH_CLOSED');
      if (startsAt < batch.startsAt || endsAt > batch.endsAt) throw new Error('BATCH_DATES');
      const overlap = await tx.trainingSession.findFirst({
        where: { batchId, status: { not: 'CANCELLED' }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
        select: { id: true },
      });
      if (overlap) throw new Error('SESSION_OVERLAP');
      const created = await tx.trainingSession.create({ data: {
        batchId, topicId: topicId || null, title, startsAt, endsAt,
        deliveryMode, locationOrLink: locationOrLink || null, status: 'SCHEDULED', createdById: auth.ctx.actorId,
      }, select: { id: true, batchId: true, topicId: true, title: true, startsAt: true, endsAt: true, deliveryMode: true, locationOrLink: true, status: true } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_SESSION_SCHEDULE', entity: 'TrainingSession', entityId: created.id, details: JSON.stringify({ batchId, topicId: topicId || null, deliveryMode }) } });
      return created;
    });
    return NextResponse.json({ item }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    const status = code === 'BATCH_FORBIDDEN' ? 404 : 409;
    const message = code === 'BATCH_FORBIDDEN' ? 'Not found.' : code === 'BATCH_DATES'
      ? 'Session must be within the batch date range.' : code === 'SESSION_OVERLAP'
        ? 'This session overlaps another scheduled session in the batch.' : 'Session could not be scheduled for this batch.';
    return failure(status, message);
  }
}
