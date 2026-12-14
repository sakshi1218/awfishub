-- Forward-only ADMIN permission addition. Run after migration 35: that migration
-- deliberately verifies the original five-permission ADMIN baseline.
-- This migration changes one RolePermission row and leaves delegation policy/guards intact.
BEGIN;

DO $$
DECLARE
  admin_id uuid;
  permission_id uuid;
  actual_admin text[];
  changed_rows integer;
BEGIN
  SELECT "id" INTO STRICT admin_id
    FROM public."Role"
   WHERE "code" = 'ADMIN' AND "isActive" AND "systemAssignOnly" AND NOT "isProtected";

  SELECT "id" INTO STRICT permission_id
    FROM public."Permission"
   WHERE "code" = 'departments.manage' AND NOT "isSensitive";

  SELECT array_agg(p."code" || ':' || rp."scope" ORDER BY p."code" COLLATE "C") INTO actual_admin
    FROM public."RolePermission" rp
    JOIN public."Permission" p ON p."id" = rp."permissionId"
   WHERE rp."roleId" = admin_id;
  IF actual_admin IS DISTINCT FROM ARRAY[
    'departments.catalogue.view:ORG',
    'employees.view:ORG',
    'rbac.department_grants.manage:ORG',
    'rbac.roles.assign:ORG',
    'rbac.view:ORG'
  ]::text[] THEN
    RAISE EXCEPTION 'ADMIN department management preflight: expected the approved five-permission baseline';
  END IF;

  IF (SELECT count(*) FROM public."AdminRoleDelegationPolicy") <> 1
     OR NOT EXISTS (
       SELECT 1 FROM public."AdminRoleDelegationPolicy"
        WHERE "roleCode" = 'EMPLOYEE'
          AND "definitionHash" = public.awfishub_admin_role_permission_hash('EMPLOYEE')
     )
     OR EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy") THEN
    RAISE EXCEPTION 'ADMIN department management preflight: delegation policy differs from approved restrictions';
  END IF;

  PERFORM pg_catalog.set_config('awfishub.rbac_catalog_change', 'on', true);
  INSERT INTO public."RolePermission" ("roleId", "permissionId", "scope")
  VALUES (admin_id, permission_id, 'ORG');
  GET DIAGNOSTICS changed_rows = ROW_COUNT;
  PERFORM pg_catalog.set_config('awfishub.rbac_catalog_change', 'off', true);
  IF changed_rows <> 1 THEN
    RAISE EXCEPTION 'ADMIN department management: expected exactly one permission assignment';
  END IF;

  SELECT array_agg(p."code" || ':' || rp."scope" ORDER BY p."code" COLLATE "C") INTO actual_admin
    FROM public."RolePermission" rp
    JOIN public."Permission" p ON p."id" = rp."permissionId"
   WHERE rp."roleId" = admin_id;
  IF actual_admin IS DISTINCT FROM ARRAY[
    'departments.catalogue.view:ORG',
    'departments.manage:ORG',
    'employees.view:ORG',
    'rbac.department_grants.manage:ORG',
    'rbac.roles.assign:ORG',
    'rbac.view:ORG'
  ]::text[] THEN
    RAISE EXCEPTION 'ADMIN department management self-check: expected exactly six approved ORG permissions';
  END IF;

  IF (SELECT count(*) FROM public."AdminRoleDelegationPolicy") <> 1
     OR NOT EXISTS (
       SELECT 1 FROM public."AdminRoleDelegationPolicy"
        WHERE "roleCode" = 'EMPLOYEE'
          AND "definitionHash" = public.awfishub_admin_role_permission_hash('EMPLOYEE')
     )
     OR EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy") THEN
    RAISE EXCEPTION 'ADMIN department management self-check: delegation policy changed';
  END IF;
END $$;

COMMIT;
