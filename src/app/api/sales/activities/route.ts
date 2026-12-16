import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleSalesActivities } from '@/lib/ops/sales-commercial';
const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleSalesActivities(request, deps());
export const POST = (request: Request) => handleSalesActivities(request, deps());
