import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleCreateSalesAccount, handleListSalesAccounts } from '@/lib/ops/sales-accounts';
import type { SalesDeps } from '@/lib/ops/sales';

const deps = (): SalesDeps => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleListSalesAccounts(request, deps());
export const POST = (request: Request) => handleCreateSalesAccount(request, deps());
