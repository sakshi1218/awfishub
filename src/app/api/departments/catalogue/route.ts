import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleDepartmentCatalogue } from '@/lib/ops/rbac-admin';

export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleDepartmentCatalogue(request, { authorize: requireActor, db: prisma });
