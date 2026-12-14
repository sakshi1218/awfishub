import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { hasAcademicOrg } from '@/lib/academic-authz';

export async function GET() {
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  if (!hasAcademicOrg(auth.ctx, 'academic.assignments.manage')) return NextResponse.json({ error: 'You do not have permission to view Trainer assignments.' }, { status: 403 });
  try {
    const items = await prisma.batchAssignment.findMany({ orderBy: { assignedAt: 'desc' }, take: 500, select: { id: true, batchId: true, employeeId: true, activeSlot: true, assignedAt: true, revokedAt: true, revokeReason: true, batch: { select: { code: true, name: true } }, employee: { select: { employeeId: true, name: true } } } });
    return NextResponse.json({ items }, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
  } catch { return NextResponse.json({ error: 'Academic data is temporarily unavailable.' }, { status: 503 }); }
}
