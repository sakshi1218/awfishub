// Wave A: new. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleRemoveMember } from '@/lib/ops/projects';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const DELETE = (request: Request, { params }: { params: { id: string; employeeId: string } }) => handleRemoveMember(request, params.id, params.employeeId, deps());
