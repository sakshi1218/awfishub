-- Restore the Founder's existing ability to approve system ADMIN assignments.
-- No EmployeeRole/grant changes, no guard changes, no ADMIN catalogue changes.
DO $fix$
DECLARE founder_id uuid; admin_id uuid; perm_id uuid; missing text[]; n integer;
BEGIN
  SELECT id INTO STRICT founder_id FROM public."Role"
    WHERE code='FOUNDER' AND "isActive" AND "isProtected" AND NOT "systemAssignOnly";
  SELECT id INTO STRICT admin_id FROM public."Role"
    WHERE code='ADMIN' AND "isActive" AND "systemAssignOnly" AND NOT "isProtected";
  SELECT id INTO STRICT perm_id FROM public."Permission"
    WHERE code='rbac.department_grants.manage' AND "isSensitive";
  IF (SELECT array_agg(p.code||':'||rp.scope ORDER BY p.code COLLATE "C")
      FROM public."RolePermission" rp JOIN public."Permission" p ON p.id=rp."permissionId"
      WHERE rp."roleId"=admin_id) IS DISTINCT FROM
      ARRAY['departments.catalogue.view:ORG','employees.view:ORG','rbac.department_grants.manage:ORG','rbac.roles.assign:ORG','rbac.view:ORG']::text[]
  THEN RAISE EXCEPTION 'Founder approval repair: ADMIN catalogue drift'; END IF;
  IF (SELECT count(*) FROM public."AdminRoleDelegationPolicy") <> 1
    OR NOT EXISTS (SELECT 1 FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"='EMPLOYEE' AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE'))
    OR EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy")
  THEN RAISE EXCEPTION 'Founder approval repair: delegation policy drift'; END IF;
  SELECT array_agg(p.code ORDER BY p.code COLLATE "C") INTO missing
    FROM public."RolePermission" rp JOIN public."Permission" p ON p.id=rp."permissionId"
    WHERE rp."roleId"=admin_id AND p."isSensitive" AND NOT EXISTS (
      SELECT 1 FROM public."RolePermission" f WHERE f."roleId"=founder_id AND f."permissionId"=p.id AND f.scope='ORG');
  IF missing IS DISTINCT FROM ARRAY['rbac.department_grants.manage']::text[]
    OR EXISTS (SELECT 1 FROM public."RolePermission" WHERE "roleId"=founder_id AND "permissionId"=perm_id)
  THEN RAISE EXCEPTION 'Founder approval repair: expected exactly one missing permission; found %',missing; END IF;
  PERFORM pg_catalog.set_config('awfishub.rbac_catalog_change','on',true);
  INSERT INTO public."RolePermission" ("roleId","permissionId",scope) VALUES (founder_id,perm_id,'ORG');
  GET DIAGNOSTICS n=ROW_COUNT;
  PERFORM pg_catalog.set_config('awfishub.rbac_catalog_change','off',true);
  IF n<>1 OR EXISTS (
    SELECT 1 FROM public."RolePermission" rp JOIN public."Permission" p ON p.id=rp."permissionId"
    WHERE rp."roleId"=admin_id AND p."isSensitive" AND NOT EXISTS (
      SELECT 1 FROM public."RolePermission" f WHERE f."roleId"=founder_id AND f."permissionId"=p.id AND f.scope='ORG'))
  THEN RAISE EXCEPTION 'Founder approval repair: sensitive permission coverage failed'; END IF;
  RAISE NOTICE 'PASS: Founder covers every sensitive ADMIN permission; ADMIN unchanged';
END $fix$;
