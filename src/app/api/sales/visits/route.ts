// Phase 9.3: replaces the 6I-2 lockdown stub. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleListVisits, handleRecordVisit } from '@/lib/ops/sales';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const GET = (request: Request) => handleListVisits(request, deps());
export const POST = (request: Request) => handleRecordVisit(request, deps());
