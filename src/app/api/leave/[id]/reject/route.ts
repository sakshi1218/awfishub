import { getActor } from '@/server/common/actor';
import { assertSameOrigin, json, parseBody, route } from '@/server/common/http';
import { leaveDeps } from '@/server/leave/deps';
import { idParam, rejectBody } from '@/server/leave/schemas';
import { rejectLeave } from '@/server/leave/service';

export const dynamic = 'force-dynamic';

/** POST /api/leave/{id}/reject — HR or an authorized manager rejects with a reason (never their own). */
export const POST = route(async (request, { params }) => {
  assertSameOrigin(request);
  const actor = await getActor(request);
  const { id } = idParam.parse(params);
  const body = await parseBody(request, rejectBody);
  return json(await rejectLeave(actor, id, body, leaveDeps()));
});
