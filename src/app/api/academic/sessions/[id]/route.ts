import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { hasAcademicOrg } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody, text, timestamp } from '@/lib/ops/core';

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  if (!auth.ctx.isFounder || !hasAcademicOrg(auth.ctx, 'academic.sessions.manage')) return NextResponse.json({ error: 'Founder authorization is required to manage existing sessions.' }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const parsed = await readBody(request, ['title', 'topicId', 'startsAt', 'endsAt', 'deliveryMode', 'locationOrLink', 'status']);
  if (!parsed.ok) return parsed.response;
  const errors: Record<string, string> = {};
  const title = text(errors, parsed.body, 'title', { max: 180 });
  const topicId = text(errors, parsed.body, 'topicId', { max: 36 });
  const startsAt = timestamp(errors, parsed.body, 'startsAt');
  const endsAt = timestamp(errors, parsed.body, 'endsAt');
  const deliveryMode = text(errors, parsed.body, 'deliveryMode', { max: 20 });
  const locationOrLink = text(errors, parsed.body, 'locationOrLink', { max: 2048 });
  const status = text(errors, parsed.body, 'status', { max: 16 });
  if (title === null) errors.title = 'title cannot be empty.';
  if (deliveryMode === null) errors.deliveryMode = 'deliveryMode cannot be empty.';
  if (topicId && !/^[0-9a-f-]{36}$/i.test(topicId)) errors.topicId = 'topicId must be a UUID.';
  if (deliveryMode && !['IN_PERSON', 'ONLINE', 'HYBRID'].includes(deliveryMode)) errors.deliveryMode = 'deliveryMode is invalid.';
  if (status && status !== 'CANCELLED') errors.status = 'Only cancellation is supported for status changes.';
  if (Object.keys(errors).length) return NextResponse.json({ error: 'The request is invalid.', fields: errors }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const current = await tx.trainingSession.findUnique({ where: { id: params.id }, select: { id: true, batchId: true, title: true, topicId: true, startsAt: true, endsAt: true, deliveryMode: true, locationOrLink: true, status: true } });
      if (!current) throw new Error('NOT_FOUND');
      if (current.status === 'CANCELLED') throw new Error('CLOSED');
      const nextStart = startsAt instanceof Date ? startsAt : current.startsAt;
      const nextEnd = endsAt instanceof Date ? endsAt : current.endsAt;
      if (nextEnd <= nextStart) throw new Error('DATES');
      const batch = await tx.trainingBatch.findUnique({ where: { id: current.batchId }, select: { startsAt: true, endsAt: true } });
      if (!batch || nextStart < batch.startsAt || nextEnd > batch.endsAt) throw new Error('BATCH_DATES');
      const overlap = await tx.trainingSession.findFirst({
        where: { id: { not: current.id }, batchId: current.batchId, status: { not: 'CANCELLED' }, startsAt: { lt: nextEnd }, endsAt: { gt: nextStart } },
        select: { id: true },
      });
      if (status !== 'CANCELLED' && overlap) throw new Error('SESSION_OVERLAP');
      const changes: Prisma.TrainingSessionUncheckedUpdateInput = {};
      if (typeof title === 'string') changes.title = title;
      if (topicId !== undefined) changes.topicId = topicId || null;
      if (startsAt instanceof Date) changes.startsAt = startsAt;
      if (endsAt instanceof Date) changes.endsAt = endsAt;
      if (typeof deliveryMode === 'string') changes.deliveryMode = deliveryMode;
      if (locationOrLink !== undefined) changes.locationOrLink = locationOrLink;
      if (status) changes.status = status;
      const updated = await tx.trainingSession.update({ where: { id: current.id }, data: changes, select: { id: true, batchId: true, title: true, topicId: true, startsAt: true, endsAt: true, deliveryMode: true, locationOrLink: true, status: true } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: status ? 'ACADEMIC_SESSION_CANCEL' : 'ACADEMIC_SESSION_RESCHEDULE', entity: 'TrainingSession', entityId: updated.id, details: JSON.stringify({ previous: { title: current.title, topicId: current.topicId, startsAt: current.startsAt, endsAt: current.endsAt, deliveryMode: current.deliveryMode, status: current.status }, next: { title: updated.title, topicId: updated.topicId, startsAt: updated.startsAt, endsAt: updated.endsAt, deliveryMode: updated.deliveryMode, status: updated.status } }) } });
      return updated;
    });
    return NextResponse.json({ item }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    const message = code === 'NOT_FOUND' ? 'Not found.' : code === 'BATCH_DATES'
      ? 'Session must be within the batch date range.' : code === 'SESSION_OVERLAP'
        ? 'This session overlaps another scheduled session in the batch.' : 'Session update could not be saved.';
    return NextResponse.json({ error: message }, { status: code === 'NOT_FOUND' ? 404 : 409 });
  }
}
