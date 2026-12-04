import { getActor } from '@/server/common/actor';
import { assertSameOrigin, json, parseBody, route } from '@/server/common/http';
import { leaveDeps } from '@/server/leave/deps';
import { approveBody, idParam } from '@/server/leave/schemas';
import { approveLeave } from '@/server/leave/service';

export const dynamic = 'force-dynamic';

/** POST /api/leave/{id}/approve — HR or an authorized manager approves (never their own). */
export const POST = route(async (request, { params }) => {
  assertSameOrigin(request);
  const actor = await getActor(request);
  const { id } = idParam.parse(params);
  const body = await parseBody(request, approveBody);
  return json(await approveLeave(actor, id, body, leaveDeps()));
});
