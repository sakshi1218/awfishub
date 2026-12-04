import { getActor } from '@/server/common/actor';
import { assertSameOrigin, json, parseBody, route } from '@/server/common/http';
import { attendanceDeps } from '@/server/attendance/deps';
import { checkOutBody } from '@/server/attendance/schemas';
import { checkOut } from '@/server/attendance/service';

export const dynamic = 'force-dynamic';

/** POST /api/attendance/check-out — the caller checks out once, after checking in today. */
export const POST = route(async (request) => {
  assertSameOrigin(request);
  const actor = await getActor(request);
  await parseBody(request, checkOutBody);
  return json(await checkOut(actor, attendanceDeps()));
});
