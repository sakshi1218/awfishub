import { getActor } from '@/server/common/actor';
import { json, parseQuery, route } from '@/server/common/http';
import { attendanceDeps } from '@/server/attendance/deps';
import { rosterQuery } from '@/server/attendance/schemas';
import { dailyRoster } from '@/server/attendance/service';

export const dynamic = 'force-dynamic';

/** GET /api/attendance/roster?date=&departmentId= — daily attendance for employees the caller may see. */
export const GET = route(async (request) => {
  const actor = await getActor(request);
  const query = parseQuery(request, rosterQuery);
  return json(await dailyRoster(actor, query, attendanceDeps()));
});
