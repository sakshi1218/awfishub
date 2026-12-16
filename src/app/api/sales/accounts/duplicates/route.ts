import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleSalesAccountDuplicates } from '@/lib/ops/sales-accounts';
import type { SalesDeps } from '@/lib/ops/sales';

export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleSalesAccountDuplicates(request, { authorize: requireActor, db: prisma } satisfies SalesDeps);
