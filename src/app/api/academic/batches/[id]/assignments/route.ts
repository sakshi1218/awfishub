import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { hasAcademicOrg } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody } from '@/lib/ops/core';

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  if (!hasAcademicOrg(auth.ctx, 'academic.assignments.manage')) return NextResponse.json({ error: 'You do not have permission to view Trainer assignments.' }, { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  try {
    const items = await prisma.batchAssignment.findMany({ where: { batchId: params.id }, orderBy: { assignedAt: 'desc' }, select: { id: true, employeeId: true, assignmentType: true, activeSlot: true, assignedAt: true, revokedAt: true, revokeReason: true, employee: { select: { employeeId: true, name: true, designation: true } } } });
    return NextResponse.json({ items }, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
  } catch { return NextResponse.json({ error: 'Academic data is temporarily unavailable.' }, { status: 503 }); }
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  if (!hasAcademicOrg(auth.ctx, 'academic.assignments.manage')) return NextResponse.json({ error: 'You do not have permission to manage Trainer assignments.' }, { status: 403 });
  const parsed = await readBody(request, ['employeeId']); if (!parsed.ok) return parsed.response;
  const employeeId = parsed.body.employeeId;
  if (typeof employeeId !== 'string' || !/^[0-9a-f-]{36}$/i.test(employeeId) || !/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: 'The request is invalid.' }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const batch = await tx.trainingBatch.findUnique({ where: { id: params.id }, select: { id: true } });
      const trainer = await tx.employee.findFirst({ where: { id: employeeId, status: 'ACTIVE', isDemo: false, identityVerifiedAt: { not: null }, roleAssignments: { some: { activeSlot: true, revokedAt: null, validFrom: { lte: new Date() }, OR: [{ validTo: null }, { validTo: { gt: new Date() } }], role: { code: 'TRAINER', isActive: true } } } }, select: { id: true } });
      if (!batch || !trainer) throw new Error('INELIGIBLE');
      const assignment = await tx.batchAssignment.create({ data: { batchId: batch.id, employeeId: trainer.id, assignmentType: 'TRAINER', assignedById: auth.ctx.actorId }, select: { id: true, batchId: true, employeeId: true, assignmentType: true, assignedAt: true } });
      await tx.auditLog.create({ data: { userId: auth.ctx.actorId, action: 'ACADEMIC_ASSIGNMENT_CREATE', entity: 'BatchAssignment', entityId: assignment.id, details: JSON.stringify({ batchId: batch.id, employeeId: trainer.id, assignmentType: 'TRAINER' }) } });
      return assignment;
    });
    return NextResponse.json({ item }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    const duplicate = error instanceof Error && error.message.includes('Unique constraint');
    return NextResponse.json({ error: duplicate ? 'This Trainer already has an active assignment to the batch.' : 'An active verified Trainer and batch are required.' }, { status: 409 });
  }
}
