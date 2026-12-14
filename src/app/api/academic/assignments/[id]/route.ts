import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { hasAcademicOrg } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody, text } from '@/lib/ops/core';

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  if (!auth.ctx.isFounder || !hasAcademicOrg(auth.ctx, 'academic.assignments.manage')) return NextResponse.json({ error: 'Founder authorization is required to revoke Trainer assignments.' }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const parsed = await readBody(request, ['reason']); if (!parsed.ok) return parsed.response;
  const errors: Record<string, string> = {};
  const reason = text(errors, parsed.body, 'reason', { max: 1000, required: true, min: 5 });
  if (!reason) return NextResponse.json({ error: 'A revocation reason is required.' }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const assignment = await tx.batchAssignment.findFirst({ where: { id: params.id, activeSlot: true, revokedAt: null }, select: { id: true, batchId: true, employeeId: true } });
      if (!assignment) throw new Error('NOT_FOUND');
      const revoked = await tx.batchAssignment.update({ where: { id: assignment.id }, data: { activeSlot: null, revokedAt: new Date(), revokedById: auth.ctx.actorId, revokeReason: reason }, select: { id: true, batchId: true, employeeId: true, revokedAt: true } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_ASSIGNMENT_REVOKE', entity: 'BatchAssignment', entityId: revoked.id, details: JSON.stringify({ batchId: revoked.batchId, employeeId: revoked.employeeId, reason }) } });
      return revoked;
    });
    return NextResponse.json({ item }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) { return NextResponse.json({ error: error instanceof Error && error.message === 'NOT_FOUND' ? 'Not found.' : 'Assignment revocation could not be saved.' }, { status: error instanceof Error && error.message === 'NOT_FOUND' ? 404 : 409 }); }
}
