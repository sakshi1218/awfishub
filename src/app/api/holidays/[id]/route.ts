import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleDeleteHoliday, handleUpdateHoliday } from '@/lib/hr-holidays';

const deps = () => ({ authorize: requireActor, db: prisma });
export const dynamic = 'force-dynamic';
type Context = { params: { id: string } };
export const PATCH = (request: Request, context: Context) => handleUpdateHoliday(request, context.params.id, deps());
export const DELETE = (request: Request, context: Context) => handleDeleteHoliday(request, context.params.id, deps());
