import { getActor } from '@/server/common/actor';
import { json, parseQuery, route } from '@/server/common/http';
import { attendanceDeps } from '@/server/attendance/deps';
import { myHistoryQuery } from '@/server/attendance/schemas';
import { myHistory } from '@/server/attendance/service';

export const dynamic = 'force-dynamic';

/** GET /api/attendance/me?from=&to= — the caller's own attendance history (default: current month). */
export const GET = route(async (request) => {
  const actor = await getActor(request);
  const query = parseQuery(request, myHistoryQuery);
  return json(await myHistory(actor, query, attendanceDeps()));
});
