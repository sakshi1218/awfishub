import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleCreateInquiry, handleListInquiries } from '@/lib/counselor-inquiries';

const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleListInquiries(request, deps());
export const POST = (request: Request) => handleCreateInquiry(request, deps());
