// Wave A: new. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleListProjects, handleProposeProject } from '@/lib/ops/projects';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const GET = (request: Request) => handleListProjects(request, deps());
export const POST = (request: Request) => handleProposeProject(request, deps());
