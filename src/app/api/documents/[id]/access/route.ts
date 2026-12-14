import { requireActor } from '@/lib/authz';
import prisma from '@/lib/prisma';
import { createEmployeeDocumentStorage } from '@/lib/supabase/document-storage.server';
import { handleCreateDocumentAccessUrl } from '@/lib/hr-documents';

export const dynamic = 'force-dynamic';
export async function GET(request: Request, { params }: { params: { id: string } }) {
  return handleCreateDocumentAccessUrl(request, params.id, { authorize: requireActor, db: prisma, storage: createEmployeeDocumentStorage() ?? undefined });
}
