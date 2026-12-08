-- Milestone 8.1j: catalogue permission hierarchy.manage (change reporting lines: reportingManagerId, reportingDirectorId).
-- Reference data only. It creates NO employee assignments or grants and changes no existing catalogue row.
--
-- Approved assignment (8.1j):
--   FOUNDER            ORG   RolePermission      (FOUNDER's permissions are MATERIALIZED rows: the 7B "every permission"
--                                                 SELECT ran once when 20261205160100_rbac_catalog was applied and does
--                                                 NOT cover permissions added later, so FOUNDER is inserted explicitly)
--   ELEVATED_DIRECTOR  ORG   BundlePermission    (a protected bundle, not a role; it must keep covering every permission)
--   ADMIN              ORG   RolePermission
--   HR, DIRECTOR, MANAGER, OPERATIONS_HEAD, EMPLOYEE, SALES_*, FINANCE: no row. Not part of the self-service baseline.
--   Never granted through department membership: no DepartmentAccessGrant is created.
--
-- Safe to re-run: every insert is ON CONFLICT DO NOTHING keyed on stable codes / primary keys.
-- The final self-check re-reads the catalogue and raises on any mismatch, so the whole migration (one transaction)
-- rolls back.
--
-- Rollback (manual; Prisma has no down migrations), in one transaction:
--   SELECT set_config('awfishub.rbac_catalog_change', 'on', true);
--   DELETE FROM "BundlePermission" WHERE "permissionId" = (SELECT "id" FROM "Permission" WHERE "code" = 'hierarchy.manage');
--   DELETE FROM "RolePermission"   WHERE "permissionId" = (SELECT "id" FROM "Permission" WHERE "code" = 'hierarchy.manage');
--   DELETE FROM "Permission"       WHERE "code" = 'hierarchy.manage';
-- It removes exactly the 1 permission and its 3 assignment rows. It fails (FK, ON DELETE RESTRICT) if any
-- EmployeePermissionGrant or DepartmentAccessGrant was later created for hierarchy.manage; those must be revoked and
-- reviewed first. Then delete this migration's row from _prisma_migrations only through the reviewed process.

-- The catalogue tables are write-protected by triggers (rbac_catalog_guard); reviewed migrations unlock them for this
-- transaction only.
SELECT set_config('awfishub.rbac_catalog_change', 'on', true);

-- ---------- Permission ----------
INSERT INTO "Permission" ("id", "code", "module", "action", "description", "isSensitive")
VALUES (gen_random_uuid(), 'hierarchy.manage', 'hierarchy', 'manage', 'Change reporting lines (reporting manager and reporting director)', false)
ON CONFLICT ("code") DO NOTHING;

-- ---------- Role permissions (FOUNDER and ADMIN, ORG) ----------
INSERT INTO "RolePermission" ("roleId", "permissionId", "scope")
SELECT r."id", p."id", 'ORG'
FROM "Role" r CROSS JOIN "Permission" p
WHERE r."code" IN ('FOUNDER', 'ADMIN') AND p."code" = 'hierarchy.manage'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- ---------- Protected bundle ELEVATED_DIRECTOR (ORG) ----------
INSERT INTO "BundlePermission" ("bundleId", "permissionId", "scope")
SELECT b."id", p."id", 'ORG'
FROM "PermissionBundle" b CROSS JOIN "Permission" p
WHERE b."code" = 'ELEVATED_DIRECTOR' AND p."code" = 'hierarchy.manage'
ON CONFLICT ("bundleId", "permissionId") DO NOTHING;

SELECT set_config('awfishub.rbac_catalog_change', 'off', true);

-- ---------- Self-check ----------
DO $$
DECLARE
  perm uuid;
  role_rows text;
  bundle_rows int;
  bundle_gap int;
BEGIN
  SELECT "id" INTO perm FROM "Permission" WHERE "code" = 'hierarchy.manage' AND "module" = 'hierarchy' AND "action" = 'manage' AND NOT "isSensitive";
  IF perm IS NULL THEN
    RAISE EXCEPTION '8.1j: hierarchy.manage missing or malformed' USING ERRCODE = 'check_violation';
  END IF;
  SELECT string_agg(r."code" || ':' || rp."scope", ',' ORDER BY r."code") INTO role_rows
  FROM "RolePermission" rp JOIN "Role" r ON r."id" = rp."roleId" WHERE rp."permissionId" = perm;
  IF role_rows IS DISTINCT FROM 'ADMIN:ORG,FOUNDER:ORG' THEN
    RAISE EXCEPTION '8.1j: unexpected role assignments for hierarchy.manage: %', role_rows USING ERRCODE = 'check_violation';
  END IF;
  SELECT count(*) INTO bundle_rows FROM "BundlePermission" bp JOIN "PermissionBundle" b ON b."id" = bp."bundleId"
  WHERE bp."permissionId" = perm AND ((b."code" = 'ELEVATED_DIRECTOR' AND bp."scope" = 'ORG') OR b."code" <> 'ELEVATED_DIRECTOR');
  IF bundle_rows <> 1 OR NOT EXISTS (SELECT 1 FROM "BundlePermission" bp JOIN "PermissionBundle" b ON b."id" = bp."bundleId"
                                     WHERE bp."permissionId" = perm AND b."code" = 'ELEVATED_DIRECTOR' AND bp."scope" = 'ORG') THEN
    RAISE EXCEPTION '8.1j: hierarchy.manage must be in ELEVATED_DIRECTOR (ORG) and no other bundle' USING ERRCODE = 'check_violation';
  END IF;
  -- Founder-equivalence invariants kept: FOUNDER and ELEVATED_DIRECTOR still cover every permission at ORG.
  SELECT count(*) INTO bundle_gap FROM "Permission" p
  WHERE NOT EXISTS (SELECT 1 FROM "BundlePermission" bp JOIN "PermissionBundle" b ON b."id" = bp."bundleId"
                    WHERE b."code" = 'ELEVATED_DIRECTOR' AND bp."permissionId" = p."id" AND bp."scope" = 'ORG')
     OR NOT EXISTS (SELECT 1 FROM "RolePermission" rp JOIN "Role" r ON r."id" = rp."roleId"
                    WHERE r."code" = 'FOUNDER' AND rp."permissionId" = p."id" AND rp."scope" = 'ORG');
  IF bundle_gap <> 0 THEN
    RAISE EXCEPTION '8.1j: FOUNDER or ELEVATED_DIRECTOR no longer covers every permission (% missing)', bundle_gap USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM "DepartmentAccessGrant" WHERE "permissionId" = perm)
     OR EXISTS (SELECT 1 FROM "EmployeePermissionGrant" WHERE "permissionId" = perm) THEN
    RAISE EXCEPTION '8.1j: no grant of hierarchy.manage may exist at migration time' USING ERRCODE = 'check_violation';
  END IF;
END $$;
