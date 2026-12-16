import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleCreateSalesContact } from '@/lib/ops/sales-accounts';
import type { SalesDeps } from '@/lib/ops/sales';

export const dynamic = 'force-dynamic';
export const POST = (request: Request, context: { params: { id: string } }) => handleCreateSalesContact(request, context.params.id, { authorize: requireActor, db: prisma } satisfies SalesDeps);
