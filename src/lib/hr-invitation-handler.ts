import { NextResponse } from 'next/server';
import { AUTH_ERRORS } from './auth-core';
import { holdsAtOrg, type ContextResult } from './authz-core';
import { isSameOriginRequest, NO_STORE_HEADERS } from './request-security';
import type { HrInvitationDeliveryOutcome } from './hr-invitation-delivery';

type Deps = {
  authorize: () => Promise<ContextResult>;
  deliver: (input: { employeeId: string; actorId: string; ipAddress: string | null }) => Promise<HrInvitationDeliveryOutcome>;
};

/** HR-only email issuance endpoint. It returns delivery state and the stored recipient, never a link or token. */
export async function handleHrInvitationRequest(request: Request, employeeId: string, deps: Deps): Promise<NextResponse> {
  const json = (body: unknown, status: number) => NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
  if (!isSameOriginRequest(request)) return json({ error: 'Invalid request origin.' }, 403);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(employeeId)) {
    return json({ error: 'Employee not found.' }, 404);
  }
  let auth: ContextResult;
  try { auth = await deps.authorize(); } catch { return json({ error: AUTH_ERRORS.unavailable }, 503); }
  if (!auth.ok) return json({ error: auth.error }, auth.status);
  if (!auth.ctx.roles.has('HR') || !holdsAtOrg(auth.ctx, 'employees.invite')) {
    return json({ error: 'HR invitation permission is required.' }, 403);
  }
  let outcome: HrInvitationDeliveryOutcome;
  try { outcome = await deps.deliver({ employeeId, actorId: auth.ctx.actorId, ipAddress: null }); }
  catch { return json({ error: 'Invitation delivery could not be completed. Contact the system administrator before retrying.' }, 503); }
  if (outcome.ok) {
    const status = outcome.status === 'SENDING' ? 202 : 200;
    return json({ deliveryStatus: outcome.status, recipientEmail: outcome.recipientEmail, deliveryConfirmed: false }, status);
  }
  const status = outcome.code === 'NOT_FOUND' ? 404
    : outcome.code === 'NOT_ELIGIBLE' || outcome.code === 'ACTIVE_INVITATION' || outcome.code === 'EXPIRED' ? 409
      : outcome.code === 'FAILED' || outcome.code === 'UNKNOWN' ? 502 : 503;
  return json({ error: outcome.message, ...(outcome.deliveryStatus ? { deliveryStatus: outcome.deliveryStatus } : {}) }, status);
}
