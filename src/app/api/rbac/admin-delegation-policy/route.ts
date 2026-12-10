import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleAdminDelegationPolicy } from '@/lib/ops/rbac-admin';

export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleAdminDelegationPolicy(request, { authorize: requireActor, db: prisma });
