import { getActor } from '@/server/common/actor';
import { assertSameOrigin, json, parseBody, route } from '@/server/common/http';
import { attendanceDeps } from '@/server/attendance/deps';
import { checkInBody } from '@/server/attendance/schemas';
import { checkIn } from '@/server/attendance/service';

export const dynamic = 'force-dynamic';

/** POST /api/attendance/check-in — the caller checks in for today (Asia/Kolkata). */
export const POST = route(async (request) => {
  assertSameOrigin(request);
  const actor = await getActor(request);
  const body = await parseBody(request, checkInBody);
  return json(await checkIn(actor, body, attendanceDeps()), 201);
});
