// Wave A: new. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleUpdateCategory } from '@/lib/ops/assets';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const PATCH = (request: Request, { params }: { params: { id: string } }) => handleUpdateCategory(request, params.id, deps());
