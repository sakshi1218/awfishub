import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleCorrectEmployeeEmail } from '@/lib/ops/employee-email-correction';

export const dynamic = 'force-dynamic';

export const POST = (request: Request, { params }: { params: { id: string } }) =>
  handleCorrectEmployeeEmail(request, params.id, { authorize: requireActor, db: prisma });
