// Wave A: new. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleGetProject, handleUpdateProject } from '@/lib/ops/projects';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const GET = (request: Request, { params }: { params: { id: string } }) => handleGetProject(request, params.id, deps());
export const PATCH = (request: Request, { params }: { params: { id: string } }) => handleUpdateProject(request, params.id, deps());
