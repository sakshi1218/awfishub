// Wave A: new. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleTransitionPodcast } from '@/lib/ops/media';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const POST = (request: Request, { params }: { params: { id: string } }) => handleTransitionPodcast(request, params.id, deps());
