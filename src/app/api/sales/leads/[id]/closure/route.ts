import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleCloseSalesDeal } from '@/lib/ops/sales-commercial';
const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const POST = (request: Request, { params }: { params: { id: string } }) => handleCloseSalesDeal(request, params.id, deps());
