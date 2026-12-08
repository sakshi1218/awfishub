// Wave A: new. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleGetPodcast, handleUpdatePodcast } from '@/lib/ops/media';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const GET = (request: Request, { params }: { params: { id: string } }) => handleGetPodcast(request, params.id, deps());
export const PATCH = (request: Request, { params }: { params: { id: string } }) => handleUpdatePodcast(request, params.id, deps());
