import { getActor } from '@/server/common/actor';
import { json, parseQuery, route } from '@/server/common/http';
import { attendanceDeps } from '@/server/attendance/deps';
import { summaryQuery } from '@/server/attendance/schemas';
import { monthlySummary } from '@/server/attendance/service';

export const dynamic = 'force-dynamic';

/** GET /api/attendance/summary?month=YYYY-MM&employeeId= — monthly totals (default: caller, current month). */
export const GET = route(async (request) => {
  const actor = await getActor(request);
  const query = parseQuery(request, summaryQuery);
  return json(await monthlySummary(actor, query, attendanceDeps()));
});
