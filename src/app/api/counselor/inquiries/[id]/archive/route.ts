import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleArchiveInquiry } from '@/lib/counselor-inquiries';

const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const POST = (request: Request, { params }: { params: { id: string } }) => handleArchiveInquiry(request, params.id, deps());
