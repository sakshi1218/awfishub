import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleSalesAcceptance } from '@/lib/ops/sales-batch3';
const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleSalesAcceptance(request, deps());
