// Founder-only employee identity verification. Identity is always resolved from the verified server session;
// no caller-supplied actor id, role, or verification timestamp is accepted.
import { assertCanGrant, type ActorContext } from '../authz-core';
import { loadEmployeeTarget } from '../authz-data';
import { audit, clientIp, fail, failure, isUuid, json, OpsError, readBody, text, type Errors, type OpsAuthDeps, type OpsDb } from './core';
import { isSameOriginRequest } from '../request-security';

export async function verifyEmployeeIdentity(db: OpsDb, ctx: ActorContext, employeeId: string, reason: string, ipAddress: string | null) {
  const actorId = ctx.actorId;
  return db.$transaction(async (tx) => {
    const locked = await tx.$queryRawUnsafe<{ id: string }[]>(
      'SELECT "id"::text AS id FROM public."Employee" WHERE "id" = $1::uuid FOR UPDATE', employeeId,
    );
    if (!locked.length) throw new OpsError(404, 'Employee not found.');

    const target = await loadEmployeeTarget(tx, employeeId);
    if (!target) throw new OpsError(404, 'Employee not found.');
    const decision = assertCanGrant(ctx, target, { kind: 'identity_verification' }, 'grant');
    if (!decision.ok) throw new OpsError(403, decision.error);
    if (target.status !== 'ACTIVE' || target.isDemo) {
      throw new OpsError(422, 'Only active, non-demo employees can be identity-verified.');
    }
    if (target.identityVerified) throw new OpsError(409, 'This employee identity is already verified.');

    const verifiedAt = new Date();
    const updated = await tx.employee.updateMany({
      where: { id: employeeId, status: 'ACTIVE', isDemo: false, identityVerifiedAt: null },
      data: { identityVerifiedAt: verifiedAt, identityVerifiedById: actorId },
    });
    if (updated.count !== 1) throw new OpsError(409, 'The employee changed while verification was being recorded. Refresh and retry.');

    await audit(tx, actorId, 'EMPLOYEE_IDENTITY_VERIFY', 'Employee', employeeId, { reason, verifiedAt: verifiedAt.toISOString() }, ipAddress);
    return { employeeId, identityVerified: true, identityVerifiedAt: verifiedAt.toISOString() };
  }, { isolationLevel: 'Serializable' });
}

export async function handleVerifyEmployeeIdentity(request: Request, employeeId: string, deps: OpsAuthDeps & { db: OpsDb }) {
  if (!isSameOriginRequest(request)) return fail(403, 'Invalid request origin.');
  let auth;
  try {
    auth = await deps.authorize();
  } catch {
    return fail(503, 'Authorization is temporarily unavailable.');
  }
  if (!auth.ok) return fail(auth.status, auth.error);
  if (!auth.ctx.eligible) return fail(403, 'Your employee identity is not eligible for this action.');
  if (!auth.ctx.isFounder) return fail(403, 'Only the Founder can verify an employee identity.');
  if (!isUuid(employeeId)) return fail(404, 'Employee not found.');

  const body = await readBody(request, ['reason']);
  if (!body.ok) return body.response;
  const fields: Errors = {};
  const reason = text(fields, body.body, 'reason', { required: true, min: 3, max: 500 });
  if (Object.keys(fields).length || typeof reason !== 'string') return fail(400, 'The request is invalid.', { fields });

  try {
    const result = await verifyEmployeeIdentity(deps.db, auth.ctx, employeeId, reason, clientIp(request));
    return json(result);
  } catch (error) {
    return failure(error);
  }
}

export async function handleGetEmployeeIdentityVerification(employeeId: string, deps: OpsAuthDeps & { db: OpsDb }) {
  let auth;
  try {
    auth = await deps.authorize();
  } catch {
    return fail(503, 'Authorization is temporarily unavailable.');
  }
  if (!auth.ok) return fail(auth.status, auth.error);
  if (!auth.ctx.eligible || !auth.ctx.isFounder) return fail(403, 'Only the Founder can view employee identity-verification status.');
  if (!isUuid(employeeId)) return fail(404, 'Employee not found.');
  try {
    const employee = await deps.db.employee.findUnique({
      where: { id: employeeId }, select: { id: true, status: true, isDemo: true, identityVerifiedAt: true },
    });
    if (!employee) return fail(404, 'Employee not found.');
    return json({ employeeId, status: employee.status, eligible: employee.status === 'ACTIVE' && !employee.isDemo,
      identityVerifiedAt: employee.identityVerifiedAt?.toISOString() ?? null });
  } catch (error) {
    return failure(error);
  }
}
