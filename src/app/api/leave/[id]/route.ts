import { getActor } from '@/server/common/actor';
import { json, route } from '@/server/common/http';
import { leaveDeps } from '@/server/leave/deps';
import { idParam } from '@/server/leave/schemas';
import { leaveDetail } from '@/server/leave/service';

export const dynamic = 'force-dynamic';

/** GET /api/leave/{id} — one request with its approval history. */
export const GET = route(async (request, { params }) => {
  const actor = await getActor(request);
  const { id } = idParam.parse(params);
  return json(await leaveDetail(actor, id, leaveDeps()));
});
