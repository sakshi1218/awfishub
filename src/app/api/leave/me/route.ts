import { getActor } from '@/server/common/actor';
import { json, parseQuery, route } from '@/server/common/http';
import { leaveDeps } from '@/server/leave/deps';
import { myLeaveQuery } from '@/server/leave/schemas';
import { myLeave } from '@/server/leave/service';

export const dynamic = 'force-dynamic';

/** GET /api/leave/me?status=&year= — the caller's own leave requests. */
export const GET = route(async (request) => {
  const actor = await getActor(request);
  return json(await myLeave(actor, parseQuery(request, myLeaveQuery), leaveDeps()));
});
