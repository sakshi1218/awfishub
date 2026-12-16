import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleListAssignableCounselors } from '@/lib/counselor-inquiries';

const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleListAssignableCounselors(request, deps());
