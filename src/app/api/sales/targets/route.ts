import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleSalesTargets } from '@/lib/ops/sales-batch3';
const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleSalesTargets(request, deps());
export const POST = (request: Request) => handleSalesTargets(request, deps());
