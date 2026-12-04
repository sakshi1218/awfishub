import { getActor } from '@/server/common/actor';
import { json, parseQuery, route } from '@/server/common/http';
import { leaveDeps } from '@/server/leave/deps';
import { balanceQuery } from '@/server/leave/schemas';
import { leaveBalance } from '@/server/leave/service';

export const dynamic = 'force-dynamic';

/** GET /api/leave/balance?year=&employeeId= — paid leave balance (default: caller, current year). */
export const GET = route(async (request) => {
  const actor = await getActor(request);
  return json(await leaveBalance(actor, parseQuery(request, balanceQuery), leaveDeps()));
});
