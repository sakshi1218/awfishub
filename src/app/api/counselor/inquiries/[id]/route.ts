import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleGetInquiry, handleUpdateInquiry } from '@/lib/counselor-inquiries';

const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const GET = (request: Request, { params }: { params: { id: string } }) => handleGetInquiry(request, params.id, deps());
export const PATCH = (request: Request, { params }: { params: { id: string } }) => handleUpdateInquiry(request, params.id, deps());
