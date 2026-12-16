import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleGetSalesAccount, handleUpdateSalesAccount } from '@/lib/ops/sales-accounts';
import type { SalesDeps } from '@/lib/ops/sales';

export const dynamic = 'force-dynamic';
const deps = (): SalesDeps => ({ authorize: requireActor, db: prisma });
export const GET = (request: Request, context: { params: { id: string } }) => handleGetSalesAccount(request, context.params.id, deps());
export const PATCH = (request: Request, context: { params: { id: string } }) => handleUpdateSalesAccount(request, context.params.id, deps());
