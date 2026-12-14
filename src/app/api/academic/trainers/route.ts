import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { hasAcademicOrg } from '@/lib/academic-authz';

export async function GET() {
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  if (!hasAcademicOrg(auth.ctx, 'academic.assignments.manage')) return NextResponse.json({ error: 'You do not have permission to view Trainer assignment options.' }, { status: 403 });
  try {
    const items = await prisma.employee.findMany({
      where: { status: 'ACTIVE', isDemo: false, identityVerifiedAt: { not: null }, roleAssignments: { some: { activeSlot: true, revokedAt: null, validFrom: { lte: new Date() }, OR: [{ validTo: null }, { validTo: { gt: new Date() } }], role: { code: 'TRAINER', isActive: true } } } },
      select: { id: true, employeeId: true, name: true, designation: true }, orderBy: { name: 'asc' }, take: 200,
    });
    return NextResponse.json({ items }, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
  } catch { return NextResponse.json({ error: 'Academic data is temporarily unavailable.' }, { status: 503 }); }
}
