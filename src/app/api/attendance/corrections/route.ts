// Phase 9.1: replaces the 6I-2 lockdown stub. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleCreateCorrection, handleListCorrections } from '@/lib/ops/attendance';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const GET = (request: Request) => handleListCorrections(request, deps());
export const POST = (request: Request) => handleCreateCorrection(request, deps());
