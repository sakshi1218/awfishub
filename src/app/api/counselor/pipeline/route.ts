import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleGetPipeline } from '@/lib/counselor-inquiries';

const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleGetPipeline(request, deps());
