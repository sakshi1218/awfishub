import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleUpdateSalesActivity } from '@/lib/ops/sales-commercial';
const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const PATCH = (request: Request, { params }: { params: { id: string } }) => handleUpdateSalesActivity(request, params.id, deps());
