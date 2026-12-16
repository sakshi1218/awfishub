import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleSalesHandover } from '@/lib/ops/sales-commercial';
const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const GET = (request: Request, { params }: { params: { id: string } }) => handleSalesHandover(request, params.id, deps());
export const POST = (request: Request, { params }: { params: { id: string } }) => handleSalesHandover(request, params.id, deps());
