import { getActor } from '@/server/common/actor';
import { json, parseQuery, route } from '@/server/common/http';
import { attendanceDeps } from '@/server/attendance/deps';
import { employeeHistoryQuery } from '@/server/attendance/schemas';
import { employeeHistory } from '@/server/attendance/service';

export const dynamic = 'force-dynamic';

/**
 * GET /api/attendance?employeeId=&from=&to=
 * Attendance history of an employee the caller is allowed to see (HR, managers, directors).
 * The previous unauthenticated GET/POST handlers (hardcoded date, overwriting check-ins)
 * were replaced by /check-in, /check-out, /me, /summary and /roster.
 */
export const GET = route(async (request) => {
  const actor = await getActor(request);
  const query = parseQuery(request, employeeHistoryQuery);
  return json(await employeeHistory(actor, query, attendanceDeps()));
});
