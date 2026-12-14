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
  type SnapshotRow = {
    id: string;
    status: string;
    isDemo: boolean;
    verified: boolean;
    demoIdentity: boolean;
    developmentEnvironment: boolean;
    roles: RawActorData['roles'];
    bundles: RawActorData['bundles'];
    holdings: RawHolding[];
    departmentGrants: RawActorData['departmentGrants'];
    directReportIds: string[];
    reportingTreeIds: string[];
  };

  // One statement reduces interactive-transaction occupancy while keeping every authorization input in the
  // same REPEATABLE READ snapshot. All nested selects execute through this supplied transaction client.
  const rows = await db.$queryRaw<SnapshotRow[]>`
    WITH RECURSIVE actor AS (
      SELECT e."id", e."status", e."isDemo", e."identityVerifiedAt" IS NOT NULL AS verified,
             (upper(e."employeeId") LIKE 'DEMO-%' OR (lower(e."email") LIKE '%@awfishub.test'
               AND NOT (upper(e."employeeId") = 'ML-F01' AND lower(e."email") = 'founder@awfishub.test'))) AS "demoIdentity"
      FROM public."Employee" e WHERE e."id" = ${employeeId}::uuid
    ), reporting_chain(id, path, depth) AS (
      SELECT e."id", ARRAY[a."id", e."id"], 1
      FROM public."Employee" e CROSS JOIN actor a
      WHERE e."reportingManagerId" = a."id" AND e."id" <> a."id"
      UNION ALL
      SELECT e."id", c.path || e."id", c.depth + 1
      FROM public."Employee" e JOIN reporting_chain c ON e."reportingManagerId" = c.id
      WHERE NOT (e."id" = ANY (c.path)) AND c.depth < ${MAX_REPORTING_DEPTH}
    ), reporting_tree(id) AS (
      SELECT id FROM reporting_chain
      UNION
      SELECT e."id" FROM public."Employee" e CROSS JOIN actor a
      WHERE e."reportingDirectorId" = a."id" AND e."id" <> a."id"
    )
    SELECT a."id"::text AS id, a."status", a."isDemo", a.verified, a."demoIdentity",
           CASE WHEN a."demoIdentity" THEN public.awfishub_is_development() ELSE false END AS "developmentEnvironment",
           COALESCE((
             SELECT jsonb_agg(jsonb_build_object('code', r.code, 'isProtected', r."isProtected") ORDER BY r.code)
             FROM (SELECT DISTINCT role."code", role."isProtected"
                   FROM public."EmployeeRole" er JOIN public."Role" role ON role."id" = er."roleId"
                   WHERE er."employeeId" = a."id" AND role."isActive"
                     AND public.rbac_is_active(er."revokedAt", er."validFrom", er."validTo")) r
           ), '[]'::jsonb) AS roles,
           COALESCE((
             SELECT jsonb_agg(jsonb_build_object('code', b.code, 'isProtected', b."isProtected") ORDER BY b.code)
             FROM (SELECT DISTINCT bundle."code", bundle."isProtected"
                   FROM public."EmployeeBundleGrant" g JOIN public."PermissionBundle" bundle ON bundle."id" = g."bundleId"
                   WHERE g."employeeId" = a."id" AND public.rbac_is_active(g."revokedAt", g."validFrom", g."validTo")) b
           ), '[]'::jsonb) AS bundles,
           COALESCE((
             SELECT jsonb_agg(jsonb_build_object('source', h.source, 'sourceCode', h."sourceCode", 'permission', h.permission,
                                                'scope', h.scope, 'isSensitive', h."isSensitive"))
             FROM (
               SELECT 'role'::text AS source, r."code" AS "sourceCode", p."code" AS permission, rp."scope" AS scope, p."isSensitive"
               FROM public."EmployeeRole" er JOIN public."Role" r ON r."id" = er."roleId" AND r."isActive"
               JOIN public."RolePermission" rp ON rp."roleId" = er."roleId"
               JOIN public."Permission" p ON p."id" = rp."permissionId"
               WHERE er."employeeId" = a."id" AND public.rbac_is_active(er."revokedAt", er."validFrom", er."validTo")
               UNION ALL
               SELECT 'grant'::text, NULL::text, p."code", g."scope", p."isSensitive"
               FROM public."EmployeePermissionGrant" g JOIN public."Permission" p ON p."id" = g."permissionId"
               WHERE g."employeeId" = a."id" AND public.rbac_is_active(g."revokedAt", g."validFrom", g."validTo")
               UNION ALL
               SELECT 'bundle'::text, b."code", p."code", bp."scope", p."isSensitive"
               FROM public."EmployeeBundleGrant" g JOIN public."PermissionBundle" b ON b."id" = g."bundleId"
               JOIN public."BundlePermission" bp ON bp."bundleId" = g."bundleId"
               JOIN public."Permission" p ON p."id" = bp."permissionId"
               WHERE g."employeeId" = a."id" AND public.rbac_is_active(g."revokedAt", g."validFrom", g."validTo")
             ) h
           ), '[]'::jsonb) AS holdings,
           COALESCE((
             SELECT jsonb_agg(jsonb_build_object('permission', p."code", 'departmentId', d."departmentId"::text))
             FROM public."DepartmentAccessGrant" d JOIN public."Permission" p ON p."id" = d."permissionId"
             WHERE d."employeeId" = a."id" AND public.rbac_is_active(d."revokedAt", d."validFrom", d."validTo")
           ), '[]'::jsonb) AS "departmentGrants",
           COALESCE((
             SELECT jsonb_agg(e."id"::text ORDER BY e."id") FROM public."Employee" e
             WHERE e."reportingManagerId" = a."id" AND e."id" <> a."id"
           ), '[]'::jsonb) AS "directReportIds",
           COALESCE((SELECT jsonb_agg(t.id::text ORDER BY t.id) FROM reporting_tree t), '[]'::jsonb) AS "reportingTreeIds"
    FROM actor a`;

  const row = rows[0];
  if (!row) throw new Error('authz: employee not found');
  return {
    actor: {
      id: row.id,
      status: row.status,
      isDemo: row.isDemo,
      identityVerified: row.verified,
      demoIdentity: row.demoIdentity,
      developmentEnvironment: row.developmentEnvironment,
    },
    roles: row.roles,
    bundles: row.bundles,
    holdings: row.holdings,
    departmentGrants: row.departmentGrants,
    relations: { directReportIds: row.directReportIds, reportingTreeIds: row.reportingTreeIds },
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
