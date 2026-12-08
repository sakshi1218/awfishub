// Phase 9.2: new. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleRevokeRole } from '@/lib/ops/rbac-admin';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const PATCH = (request: Request, { params }: { params: { id: string } }) => handleRevokeRole(request, params.id, deps());
