// Phase 9.1: replaces the 6I-2 lockdown stub. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleChangeParticipants } from '@/lib/ops/meetings';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const PATCH = (request: Request, { params }: { params: { id: string } }) => handleChangeParticipants(request, params.id, deps());
