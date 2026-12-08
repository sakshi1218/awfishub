// Phase 9.2: replaces the lockdown stub. Authorization: verified session + RBAC + record scope (see the service).
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleListNotifications, handleMarkRead } from '@/lib/ops/notifications';

const deps = () => ({ authorize: requireActor, db: prisma });

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export const GET = (request: Request) => handleListNotifications(request, deps());
export const PATCH = (request: Request) => handleMarkRead(request, deps());
