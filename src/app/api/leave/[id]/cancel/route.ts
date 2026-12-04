import { getActor } from '@/server/common/actor';
import { assertSameOrigin, json, parseBody, route } from '@/server/common/http';
import { leaveDeps } from '@/server/leave/deps';
import { emptyBody, idParam } from '@/server/leave/schemas';
import { cancelLeave } from '@/server/leave/service';

export const dynamic = 'force-dynamic';

/** POST /api/leave/{id}/cancel — the applicant cancels their own PENDING request. */
export const POST = route(async (request, { params }) => {
  assertSameOrigin(request);
  const actor = await getActor(request);
  const { id } = idParam.parse(params);
  await parseBody(request, emptyBody);
  return json(await cancelLeave(actor, id, leaveDeps()));
});
