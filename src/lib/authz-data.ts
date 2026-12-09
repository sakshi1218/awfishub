// Milestone 7C: loads the RBAC data of ONE employee for authz-core.loadActorContext.
// Read-only. All values are bound parameters ($queryRaw tagged templates); nothing is string-concatenated.
// "Active" is decided by the database function rbac_is_active (millisecond precision, H2), so the application
// and the database triggers always agree. Takes any Prisma executor (client or transaction), so callers can run
// it inside one REPEATABLE READ transaction and tests can run it inside a rolled-back one.
import type { Prisma } from '@prisma/client';
import type { GrantTarget, RawActorData, RawHolding } from './authz-core';

type Executor = Pick<Prisma.TransactionClient, '$queryRaw'>;

/** Reporting-chain recursion stops at this depth (also protects against cycles in bad data). */
export const MAX_REPORTING_DEPTH = 32;

export async function loadActorData(db: Executor, employeeId: string): Promise<RawActorData> {
  const actorRows = await db.$queryRaw<{ id: string; status: string; isDemo: boolean; verified: boolean; demoIdentity: boolean }[]>`
    SELECT e."id"::text AS id, e."status" AS status, e."isDemo" AS "isDemo", e."identityVerifiedAt" IS NOT NULL AS verified,
           (upper(e."employeeId") LIKE 'DEMO-%' OR (lower(e."email") LIKE '%@awfishub.test'
             AND NOT (upper(e."employeeId") = 'ML-F01' AND lower(e."email") = 'founder@awfishub.test'))) AS "demoIdentity"
    FROM public."Employee" e WHERE e."id" = ${employeeId}::uuid`;
  if (actorRows.length !== 1) throw new Error('authz: employee not found');
  const a = actorRows[0];
  // Phase 8.3 G5: only for a demo identity, ask the database whether it is marked development. If the function is
  // missing or fails, the query throws and the caller fails closed (503); non-demo identities never run it.
  let developmentEnvironment = false;
  if (a.demoIdentity !== false) {
    const env = await db.$queryRaw<{ development: boolean }[]>`SELECT public.awfishub_is_development() AS development`;
    developmentEnvironment = env[0]?.development === true;
  }

  const roles = await db.$queryRaw<{ code: string; isProtected: boolean }[]>`
    SELECT DISTINCT r."code" AS code, r."isProtected" AS "isProtected"
    FROM public."EmployeeRole" er JOIN public."Role" r ON r."id" = er."roleId"
    WHERE er."employeeId" = ${employeeId}::uuid AND r."isActive"
      AND public.rbac_is_active(er."revokedAt", er."validFrom", er."validTo")`;

  const bundles = await db.$queryRaw<{ code: string; isProtected: boolean }[]>`
    SELECT DISTINCT b."code" AS code, b."isProtected" AS "isProtected"
    FROM public."EmployeeBundleGrant" g JOIN public."PermissionBundle" b ON b."id" = g."bundleId"
    WHERE g."employeeId" = ${employeeId}::uuid
      AND public.rbac_is_active(g."revokedAt", g."validFrom", g."validTo")`;

  const holdings = await db.$queryRaw<RawHolding[]>`
    SELECT 'role'::text AS source, r."code" AS "sourceCode", p."code" AS permission, rp."scope" AS scope, p."isSensitive" AS "isSensitive"
    FROM public."EmployeeRole" er
    JOIN public."Role" r ON r."id" = er."roleId" AND r."isActive"
    JOIN public."RolePermission" rp ON rp."roleId" = er."roleId"
    JOIN public."Permission" p ON p."id" = rp."permissionId"
    WHERE er."employeeId" = ${employeeId}::uuid AND public.rbac_is_active(er."revokedAt", er."validFrom", er."validTo")
    UNION ALL
    SELECT 'grant'::text, NULL::text, p."code", g."scope", p."isSensitive"
    FROM public."EmployeePermissionGrant" g JOIN public."Permission" p ON p."id" = g."permissionId"
    WHERE g."employeeId" = ${employeeId}::uuid AND public.rbac_is_active(g."revokedAt", g."validFrom", g."validTo")
    UNION ALL
    SELECT 'bundle'::text, b."code", p."code", bp."scope", p."isSensitive"
    FROM public."EmployeeBundleGrant" g
    JOIN public."PermissionBundle" b ON b."id" = g."bundleId"
    JOIN public."BundlePermission" bp ON bp."bundleId" = g."bundleId"
    JOIN public."Permission" p ON p."id" = bp."permissionId"
    WHERE g."employeeId" = ${employeeId}::uuid AND public.rbac_is_active(g."revokedAt", g."validFrom", g."validTo")`;

  const departmentGrants = await db.$queryRaw<{ permission: string; departmentId: string }[]>`
    SELECT p."code" AS permission, d."departmentId"::text AS "departmentId"
    FROM public."DepartmentAccessGrant" d JOIN public."Permission" p ON p."id" = d."permissionId"
    WHERE d."employeeId" = ${employeeId}::uuid AND public.rbac_is_active(d."revokedAt", d."validFrom", d."validTo")`;

  const direct = await db.$queryRaw<{ id: string }[]>`
    SELECT e."id"::text AS id FROM public."Employee" e
    WHERE e."reportingManagerId" = ${employeeId}::uuid AND e."id" <> ${employeeId}::uuid`;

  // Approved Director scope (register 1.7): direct and indirect reports through the reporting-manager chain
  // (recursive, loop-protected) plus employees whose reportingDirectorId is the actor. The subordinates of a
  // reportingDirectorId assignee are NOT added (not approved; fail closed).
  const tree = await db.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE chain(id, path, depth) AS (
      SELECT e."id", ARRAY[${employeeId}::uuid, e."id"], 1
      FROM public."Employee" e WHERE e."reportingManagerId" = ${employeeId}::uuid AND e."id" <> ${employeeId}::uuid
      UNION ALL
      SELECT e."id", c.path || e."id", c.depth + 1
      FROM public."Employee" e JOIN chain c ON e."reportingManagerId" = c.id
      WHERE NOT (e."id" = ANY (c.path)) AND c.depth < ${MAX_REPORTING_DEPTH}
    )
    SELECT DISTINCT id::text AS id FROM (
      SELECT id FROM chain
      UNION
      SELECT e."id" FROM public."Employee" e WHERE e."reportingDirectorId" = ${employeeId}::uuid AND e."id" <> ${employeeId}::uuid
    ) t`;

  return {
    actor: { id: a.id, status: a.status, isDemo: a.isDemo, identityVerified: a.verified, demoIdentity: a.demoIdentity !== false, developmentEnvironment },
    roles,
    bundles,
    holdings,
    departmentGrants,
    relations: { directReportIds: direct.map((r) => r.id), reportingTreeIds: tree.map((r) => r.id) },
  };
}

/**
 * The target of a grant, revocation or protected mutation, resolved from the database (never from the request).
 * isFounder uses the database function rbac_is_founder (active RBAC FOUNDER role), the same rule as the triggers.
 * Returns null when the employee does not exist.
 */
export async function loadEmployeeTarget(db: Executor, employeeId: string): Promise<GrantTarget | null> {
  const rows = await db.$queryRaw<GrantTarget[]>`
    SELECT e."id"::text AS id, e."isDemo" AS "isDemo", e."identityVerifiedAt" IS NOT NULL AS "identityVerified",
           e."status" AS status, public.rbac_is_founder(e."id") AS "isFounder"
    FROM public."Employee" e WHERE e."id" = ${employeeId}::uuid`;
  return rows.length === 1 ? rows[0] : null;
}
