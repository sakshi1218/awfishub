import { getActor } from '@/server/common/actor';
import { assertSameOrigin, json, parseBody, parseQuery, route } from '@/server/common/http';
import { leaveDeps } from '@/server/leave/deps';
import { applyBody, listQuery } from '@/server/leave/schemas';
import { applyForLeave, listLeave } from '@/server/leave/service';

export const dynamic = 'force-dynamic';

/**
 * GET  /api/leave — leave requests of employees the caller may see (HR, managers, directors).
 * POST /api/leave — the caller applies for leave.
 * The previous unauthenticated GET/POST/PATCH handlers (client-supplied employee and
 * approver IDs, any status from anyone) were replaced by these and the /me, /balance,
 * /approvals and /{id}/(cancel|approve|reject) routes.
 */
export const GET = route(async (request) => {
  const actor = await getActor(request);
  return json(await listLeave(actor, parseQuery(request, listQuery), leaveDeps()));
});

export const POST = route(async (request) => {
  assertSameOrigin(request);
  const actor = await getActor(request);
  const body = await parseBody(request, applyBody);
  return json(await applyForLeave(actor, body, leaveDeps()), 201);
});
