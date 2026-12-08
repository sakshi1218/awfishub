-- Phase 9.1 follow-up, decision 2: MANAGER may manage tasks of direct reports.
--
-- Grants tasks.manage to MANAGER at DIRECT_REPORTS scope (its existing tasks.view / tasks.create scope). Nothing wider:
-- not REPORTING_TREE, not ORG. The application additionally limits a holder whose tasks.manage reaches no further than
-- DIRECT_REPORTS to tasks they created themselves (src/lib/ops/tasks.ts, canManage), so a Manager never overrides a task
-- assigned by a Director or anyone else. Director (REPORTING_TREE), Admin, Founder and ELEVATED_DIRECTOR are unchanged.
-- Catalogue convention (8.1j): the change is made only here, inside the reviewed catalogue switch, and verified below.
-- Rollback (manual, owner, inside the same switch): DELETE the one RolePermission row (MANAGER, tasks.manage).

SELECT set_config('awfishub.rbac_catalog_change', 'on', true);

INSERT INTO "RolePermission" ("roleId", "permissionId", "scope")
SELECT r."id", p."id", 'DIRECT_REPORTS'
FROM "Role" r CROSS JOIN "Permission" p
WHERE r."code" = 'MANAGER' AND p."code" = 'tasks.manage'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

SELECT set_config('awfishub.rbac_catalog_change', 'off', true);

DO $$
DECLARE
  role_rows text;
BEGIN
  SELECT string_agg(r."code" || ':' || rp."scope", ',' ORDER BY r."code") INTO role_rows
  FROM "RolePermission" rp JOIN "Role" r ON r."id" = rp."roleId" JOIN "Permission" p ON p."id" = rp."permissionId"
  WHERE p."code" = 'tasks.manage';
  IF role_rows IS DISTINCT FROM 'ADMIN:ORG,DIRECTOR:REPORTING_TREE,FOUNDER:ORG,MANAGER:DIRECT_REPORTS' THEN
    RAISE EXCEPTION 'Phase 9.1: unexpected role assignments for tasks.manage: %', role_rows USING ERRCODE = 'check_violation';
  END IF;
END $$;
