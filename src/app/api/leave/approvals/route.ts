import { getActor } from '@/server/common/actor';
import { json, parseQuery, route } from '@/server/common/http';
import { leaveDeps } from '@/server/leave/deps';
import { approvalsQuery } from '@/server/leave/schemas';
import { approvalQueue } from '@/server/leave/service';

export const dynamic = 'force-dynamic';

/** GET /api/leave/approvals — pending requests the caller may approve (excludes their own). */
export const GET = route(async (request) => {
  const actor = await getActor(request);
  return json(await approvalQueue(actor, parseQuery(request, approvalsQuery), leaveDeps()));
});
