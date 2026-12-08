// Phase 9.1: replaces the 6I-2 lockdown stub. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleAddComment } from '@/lib/ops/tasks';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const POST = (request: Request, { params }: { params: { id: string } }) => handleAddComment(request, params.id, deps());
