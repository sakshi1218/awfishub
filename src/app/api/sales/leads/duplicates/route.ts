import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { andWhere, scopeWhere } from '@/lib/authz-core';
import { json, fail, gate, type OpsAuthDeps } from '@/lib/ops/core';
import type { SalesDeps } from '@/lib/ops/sales';

export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  const deps: SalesDeps = { authorize: requireActor, db: prisma } satisfies OpsAuthDeps & { db: typeof prisma };
  const auth = await gate(request, deps, 'sales.view', false);
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const email = (url.searchParams.get('email') ?? '').trim().toLowerCase();
  const phone = (url.searchParams.get('phone') ?? '').trim();
  const clientName = (url.searchParams.get('clientName') ?? '').trim();
  if ((!email && !phone && clientName.length < 2) || email.length > 254 || phone.length > 30 || clientName.length > 200) return fail(400, 'Provide a valid email, phone, or company name to search.');
  const scope = scopeWhere(auth.ctx, 'sales.view', { employee: ['assignedToId'] });
  if (!scope.ok) return fail(scope.status, scope.error);
  const OR: Record<string, unknown>[] = [];
  if (email) OR.push({ email: { equals: email, mode: 'insensitive' } });
  if (phone.length >= 6) OR.push({ phone: { contains: phone, mode: 'insensitive' } });
  if (clientName.length >= 2) OR.push({ clientName: { equals: clientName, mode: 'insensitive' } });
  try {
    const leads = await prisma.salesLead.findMany({
      where: andWhere(scope.where, { OR }), take: 20, orderBy: { updatedAt: 'desc' },
      select: { id: true, clientName: true, contactPerson: true, email: true, phone: true, currentStage: true, assignedTo: { select: { id: true, name: true } } },
    });
    return json({ candidates: leads });
  } catch (error) {
    console.error(`[AWFIS HUB] sales duplicate lookup failed: ${error instanceof Error ? error.name : 'UnknownError'}`);
    return NextResponse.json({ error: 'Sales retrieval is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
