import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleCreateHoliday, handleListHolidays } from '@/lib/hr-holidays';

const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleListHolidays(request, deps());
export const POST = (request: Request) => handleCreateHoliday(request, deps());
