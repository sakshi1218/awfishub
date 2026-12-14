import { requireActor } from '@/lib/authz';
import prisma from '@/lib/prisma';
import { handleReviewEmployeeDocument } from '@/lib/hr-documents';

export const dynamic = 'force-dynamic';
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  return handleReviewEmployeeDocument(request, params.id, { authorize: requireActor, db: prisma });
}
