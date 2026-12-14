import prisma from '@/lib/prisma';
import { createEmployeeDocumentStorage } from '@/lib/supabase/document-storage.server';
import { requireActor } from '@/lib/authz';
import { handleListEmployeeDocuments, handleUploadEmployeeDocument } from '@/lib/hr-documents';

export const dynamic = 'force-dynamic';
const deps = () => ({ authorize: requireActor, db: prisma, storage: createEmployeeDocumentStorage() ?? undefined });

export async function GET(request: Request) {
  return handleListEmployeeDocuments(request, deps());
}

export async function POST(request: Request) {
  return handleUploadEmployeeDocument(request, { authorize: requireActor, db: prisma, storage: createEmployeeDocumentStorage() ?? undefined });
}
