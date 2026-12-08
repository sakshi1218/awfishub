// Wave A: new. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleListPodcasts, handleCreatePodcast } from '@/lib/ops/media';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const GET = (request: Request) => handleListPodcasts(request, deps());
export const POST = (request: Request) => handleCreatePodcast(request, deps());
