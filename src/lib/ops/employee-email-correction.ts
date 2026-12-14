// Founder-only correction of an employee's work email. The verified actor is resolved by requireActor;
// the transaction rechecks the Founder identity and locks both records before changing employee or invitation state.
import { audit, clientIp, fail, failure, isUuid, json, OpsError, readBody, text, type Errors, type OpsAuthDeps, type OpsDb } from './core';
import { isSameOriginRequest } from '../request-security';

const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export async function correctEmployeeEmail(
  db: OpsDb,
  input: { actorId: string; employeeId: string; email: string; reason: string; ipAddress: string | null },
) {
  const email = input.email.trim().toLowerCase();
  return db.$transaction(async (tx) => {
    const actors = await tx.$queryRawUnsafe<{ id: string; active: boolean; verified: boolean; linked: boolean; founder: boolean }[]>(
      `/* email-correction:actor */
       SELECT e."id"::text AS id, e."status"='ACTIVE' AND NOT e."isDemo" AS active,
              e."identityVerifiedAt" IS NOT NULL AS verified, e."authUserId" IS NOT NULL AS linked,
              public.rbac_is_founder(e."id") AS founder
         FROM public."Employee" e WHERE e."id"=$1::uuid FOR SHARE`, input.actorId,
    );
    const actor = actors[0];
    if (!actor || !actor.active || !actor.verified || !actor.linked || !actor.founder) {
      throw new OpsError(403, 'Only an active, verified, linked Founder can correct employee email addresses.');
    }

    const targets = await tx.$queryRawUnsafe<{
      id: string; email: string; status: string; authUserId: string | null; isDemo: boolean;
      identityVerifiedAt: Date | null; isFounder: boolean;
    }[]>(
      `/* email-correction:target */
       SELECT e."id"::text AS id, e."email" AS email, e."status" AS status, e."authUserId"::text AS "authUserId",
              e."isDemo" AS "isDemo", e."identityVerifiedAt" AS "identityVerifiedAt",
              public.rbac_is_founder(e."id") AS "isFounder"
         FROM public."Employee" e WHERE e."id"=$1::uuid FOR UPDATE`, input.employeeId,
    );
    const target = targets[0];
    if (!target) throw new OpsError(404, 'Employee not found.');
    if (target.status !== 'ACTIVE') throw new OpsError(409, 'Only active employees can have their email corrected.');
    if (target.isDemo || target.isFounder) throw new OpsError(409, 'Protected employee identities cannot be corrected here.');
    if (target.authUserId !== null) throw new OpsError(409, 'A linked employee email cannot be changed here.');
    if (target.email.trim().toLowerCase() === email) throw new OpsError(409, 'The corrected email must differ from the current email.');

    const access = await tx.$queryRawUnsafe<{ active: boolean; protectedIdentity: boolean }[]>(
      `/* email-correction:access */
       SELECT (
         EXISTS (SELECT 1 FROM public."EmployeeRole" x WHERE x."employeeId"=$1::uuid AND x."revokedAt" IS NULL)
         OR EXISTS (SELECT 1 FROM public."EmployeePermissionGrant" x WHERE x."employeeId"=$1::uuid AND x."revokedAt" IS NULL)
         OR EXISTS (SELECT 1 FROM public."EmployeeBundleGrant" x WHERE x."employeeId"=$1::uuid AND x."revokedAt" IS NULL)
         OR EXISTS (SELECT 1 FROM public."DepartmentAccessGrant" x WHERE x."employeeId"=$1::uuid AND x."revokedAt" IS NULL)
       ) AS active,
       EXISTS (
         SELECT 1 FROM public."EmployeeRole" x JOIN public."Role" r ON r."id"=x."roleId"
          WHERE x."employeeId"=$1::uuid AND x."revokedAt" IS NULL AND (r."isProtected" OR r."systemAssignOnly")
       ) AS "protectedIdentity"`, input.employeeId,
    );
    if (access[0]?.protectedIdentity) throw new OpsError(409, 'Protected employee identities cannot be corrected here.');
    if (access[0]?.active) throw new OpsError(409, 'Revoke the employee’s active roles and grants through the authorized access workflow before correcting their email. No access was changed.');

    const duplicates = await tx.$queryRawUnsafe<{ id: string }[]>(
      `/* email-correction:duplicate */
       SELECT e."id"::text AS id FROM public."Employee" e
        WHERE lower(btrim(e."email"))=$1 AND e."id"<>$2::uuid LIMIT 1`, email, input.employeeId,
    );
    if (duplicates.length) throw new OpsError(409, 'That email address is already used by another employee.');

    // Revoke every unused invite, including expired rows. Migration 32's trigger clears each encrypted delivery
    // payload in the same transaction; token hashes and append-only history remain intact.
    const invalidated = await tx.accountLinkToken.updateMany({
      where: { employeeId: input.employeeId, purpose: 'INVITE', usedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await tx.employee.update({
      where: { id: input.employeeId },
      data: { email, identityVerifiedAt: null, identityVerifiedById: null },
      select: { id: true },
    });
    await audit(tx, input.actorId, 'EMPLOYEE_EMAIL_CORRECT', 'Employee', input.employeeId, {
      previousEmail: target.email,
      correctedEmail: email,
      reason: input.reason,
      invalidatedInvitations: invalidated.count,
      identityVerificationCleared: target.identityVerifiedAt !== null,
    }, input.ipAddress);

    return { employeeId: input.employeeId, email, identityVerified: false, invalidatedInvitations: invalidated.count };
  }, { isolationLevel: 'Serializable' });
}

export async function handleCorrectEmployeeEmail(request: Request, employeeId: string, deps: OpsAuthDeps & { db: OpsDb }) {
  if (!isSameOriginRequest(request)) return fail(403, 'Invalid request origin.');
  let auth;
  try { auth = await deps.authorize(); }
  catch { return fail(503, 'Authorization is temporarily unavailable.'); }
  if (!auth.ok) return fail(auth.status, auth.error);
  if (!auth.ctx.eligible || !auth.ctx.isFounder) return fail(403, 'Only the Founder can correct employee email addresses.');
  if (!isUuid(employeeId)) return fail(404, 'Employee not found.');

  const body = await readBody(request, ['email', 'reason']);
  if (!body.ok) return body.response;
  const fields: Errors = {};
  const rawEmail = text(fields, body.body, 'email', { required: true, min: 3, max: 254 });
  const reason = text(fields, body.body, 'reason', { required: true, min: 3, max: 500 });
  if (typeof rawEmail === 'string' && !EMAIL.test(rawEmail.trim())) fields.email = 'Enter a valid email address.';
  if (Object.keys(fields).length || typeof rawEmail !== 'string' || typeof reason !== 'string') return fail(400, 'The request is invalid.', { fields });

  try {
    return json(await correctEmployeeEmail(deps.db, {
      actorId: auth.ctx.actorId, employeeId, email: rawEmail, reason, ipAddress: clientIp(request),
    }));
  } catch (error) { return failure(error); }
}
