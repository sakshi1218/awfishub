// Phase 9.3: new. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleGetCollege, handleUpdateCollege } from '@/lib/ops/sales';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const GET = (request: Request, { params }: { params: { id: string } }) => handleGetCollege(request, params.id, deps());
export const PATCH = (request: Request, { params }: { params: { id: string } }) => handleUpdateCollege(request, params.id, deps());
