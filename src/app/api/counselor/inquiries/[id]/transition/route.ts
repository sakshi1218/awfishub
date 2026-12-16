import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleTransitionInquiry } from '@/lib/counselor-inquiries';

const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const POST = (request: Request, { params }: { params: { id: string } }) => handleTransitionInquiry(request, params.id, deps());
