-- ADMIN-FINAL-01: approved five-permission ADMIN catalogue. Apply only after coordinated review.
-- This is a Prisma migration, not a Supabase CLI migration. Historical migrations are unchanged.
-- Run in the reviewed transactional migration harness; never execute piecemeal.
DO $$
DECLARE n bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public."Role" WHERE "code" = 'ADMIN' AND "isActive" AND "systemAssignOnly" AND NOT "isProtected") THEN
    RAISE EXCEPTION 'minimal ADMIN: invalid ADMIN role';
  END IF;
  IF (SELECT count(*) FROM public."AdminRoleDelegationPolicy") <> 1
     OR NOT EXISTS (SELECT 1 FROM public."AdminRoleDelegationPolicy" p WHERE p."roleCode" = 'EMPLOYEE'
       AND p."definitionHash" = public.awfishub_admin_role_permission_hash('EMPLOYEE'))
     OR EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy") THEN
    RAISE EXCEPTION 'minimal ADMIN: approved delegation policy does not match';
  END IF;
  IF EXISTS (SELECT 1 FROM public."Permission" WHERE "code" IN ('rbac.department_grants.manage','departments.catalogue.view')) THEN
    RAISE EXCEPTION 'minimal ADMIN: new permission already exists; review catalogue drift';
  END IF;
  IF (SELECT count(*) FROM public."RolePermission" rp JOIN public."Role" r ON r."id" = rp."roleId" WHERE r."code" = 'ADMIN') <> 37 THEN
    RAISE EXCEPTION 'minimal ADMIN: expected reviewed 37-assignment baseline; inspect catalogue drift';
  END IF;
  -- Existing direct or bundle grants created by an ADMIN must be reviewed, not silently removed.
  SELECT count(*) INTO n FROM (
    SELECT "grantedById", "createdAt" FROM public."EmployeePermissionGrant"
      WHERE "revokedAt" IS NULL AND "activeSlot" IS TRUE AND ("validTo" IS NULL OR "validTo" > now())
    UNION ALL
    SELECT "grantedById", "createdAt" FROM public."EmployeeBundleGrant"
      WHERE "revokedAt" IS NULL AND "activeSlot" IS TRUE AND ("validTo" IS NULL OR "validTo" > now())
  ) g WHERE public.awfishub_was_admin_actor_at(g."grantedById", g."createdAt");
  IF n > 0 THEN RAISE EXCEPTION 'minimal ADMIN: % existing ADMIN-created direct or bundle grants require review', n; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.awfishub_admin_department_delegation_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE actor_id uuid; permission_row record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    actor_id := NEW."grantedById";
    SELECT p."id", p."code", p."isSensitive" INTO permission_row
      FROM public."Permission" p WHERE p."id" = NEW."permissionId";
  ELSE
    actor_id := NEW."revokedById";
    SELECT p."id", p."code", p."isSensitive" INTO permission_row
      FROM public."Permission" p WHERE p."id" = OLD."permissionId";
  END IF;

  IF actor_id IS NOT NULL AND NEW."employeeId" = actor_id THEN
    PERFORM public.rbac_fail('an employee cannot change their own department grant');
  END IF;

  IF TG_OP = 'INSERT' AND permission_row."code" LIKE 'finance.%'
     AND NOT public.awfishub_is_finance_delegate(actor_id) THEN
    PERFORM public.rbac_fail('Finance permissions may be granted only by Founder or ELEVATED_DIRECTOR');
  END IF;

  IF actor_id IS NOT NULL AND public.awfishub_is_admin_actor(actor_id) THEN
    PERFORM public.rbac_assert_eligible(actor_id, CASE WHEN TG_OP = 'INSERT' THEN 'grantor' ELSE 'revoker' END);
    IF NOT public.awfishub_admin_holds_org_code(actor_id, 'rbac.department_grants.manage') THEN
      PERFORM public.rbac_fail('ADMIN actor lacks ORG-level rbac.department_grants.manage');
    END IF;
    IF permission_row."code" LIKE 'rbac.%'
       OR permission_row."code" LIKE 'finance.%'
       OR permission_row."code" IN ('accounts.link.manage', 'audit.view')
       OR permission_row."isSensitive" THEN
      PERFORM public.rbac_fail(format('sensitive permission %s cannot be delegated by department', permission_row."code"));
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public."AdminDepartmentPermissionPolicy" policy
      WHERE policy."permissionCode" = permission_row."code"
    ) THEN
      PERFORM public.rbac_fail(format('department permission %s is not approved for ADMIN delegation', permission_row."code"));
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.rbac_department_grant_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."revokedAt" IS NOT NULL OR NEW."activeSlot" IS DISTINCT FROM TRUE THEN
      PERFORM rbac_fail('new grants must be active');
    END IF;
    PERFORM rbac_assert_eligible(NEW."employeeId", 'grantee');
    PERFORM rbac_assert_eligible(NEW."grantedById", 'grantor');
    IF NOT (CASE WHEN public.awfishub_is_admin_actor(NEW."grantedById")
      THEN public.awfishub_admin_holds_org_code(NEW."grantedById", 'rbac.department_grants.manage')
      ELSE rbac_holds_code(NEW."grantedById", 'rbac.grants.manage') END) THEN
      PERFORM rbac_fail('grantor lacks department grant management authority');
    END IF;
    IF NOT (CASE WHEN public.awfishub_is_admin_actor(NEW."grantedById")
      THEN public.awfishub_admin_holds_org_code(NEW."grantedById", (SELECT "code" FROM public."Permission" WHERE "id" = NEW."permissionId"))
      ELSE rbac_holds(NEW."grantedById", NEW."permissionId") END) THEN
      PERFORM rbac_fail('grantor cannot delegate a permission they do not hold');
    END IF;
    PERFORM rbac_assert_founder_target(NEW."employeeId", NEW."grantedById");
    RETURN NEW;
  END IF;
  PERFORM rbac_revoke_only(to_jsonb(OLD), to_jsonb(NEW));
  NEW."activeSlot" := NULL;
  IF NEW."revokedById" IS NULL THEN
    PERFORM rbac_fail('a revoking employee is required');
  END IF;
  PERFORM rbac_assert_eligible(NEW."revokedById", 'revoker');
  IF NOT (CASE WHEN public.awfishub_is_admin_actor(NEW."revokedById")
      THEN public.awfishub_admin_holds_org_code(NEW."revokedById", 'rbac.department_grants.manage')
      ELSE rbac_holds_code(NEW."revokedById", 'rbac.grants.manage') END) THEN
    PERFORM rbac_fail('revoker lacks department grant management authority');
  END IF;
  PERFORM rbac_assert_founder_target(NEW."employeeId", NEW."revokedById");
  RETURN NEW;
END $$;

-- Close the alternate individual/bundle grant path for ADMIN, including mixed-role actors.
CREATE FUNCTION public.awfishub_admin_no_direct_or_bundle_delegation() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN actor_id := NEW."grantedById"; ELSE actor_id := NEW."revokedById"; END IF;
  IF actor_id IS NOT NULL AND public.awfishub_is_admin_actor(actor_id) THEN
    PERFORM public.rbac_fail('ADMIN may not delegate or revoke individual permissions or bundles');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.awfishub_admin_no_direct_or_bundle_delegation() FROM PUBLIC;
CREATE TRIGGER "EmployeePermissionGrant_admin_no_direct_delegation"
  BEFORE INSERT OR UPDATE ON public."EmployeePermissionGrant" FOR EACH ROW
  EXECUTE FUNCTION public.awfishub_admin_no_direct_or_bundle_delegation();
CREATE TRIGGER "EmployeeBundleGrant_admin_no_direct_delegation"
  BEFORE INSERT OR UPDATE ON public."EmployeeBundleGrant" FOR EACH ROW
  EXECUTE FUNCTION public.awfishub_admin_no_direct_or_bundle_delegation();

-- Make the catalogue change in one statement with a transaction-local catalogue guard flag.
DO $$
DECLARE admin_id uuid; actual text[];
BEGIN
  SELECT "id" INTO STRICT admin_id FROM public."Role" WHERE "code" = 'ADMIN';
  PERFORM pg_catalog.set_config('awfishub.rbac_catalog_change', 'on', true);
  INSERT INTO public."Permission" ("id", "code", "module", "action", "description", "isSensitive") VALUES
    (gen_random_uuid(), 'rbac.department_grants.manage', 'rbac', 'department_grants.manage', 'Manage approved department grants', true),
    (gen_random_uuid(), 'departments.catalogue.view', 'departments', 'catalogue.view', 'View department ID, name and active status only', false);
  DELETE FROM public."RolePermission" rp USING public."Permission" p
    WHERE rp."roleId" = admin_id AND p."id" = rp."permissionId"
      AND (p."code" NOT IN ('employees.view','rbac.view','rbac.roles.assign') OR rp."scope" <> 'ORG');
  INSERT INTO public."RolePermission" ("roleId", "permissionId", "scope")
    SELECT admin_id, p."id", 'ORG' FROM public."Permission" p
    WHERE p."code" IN ('employees.view','rbac.view','rbac.roles.assign','rbac.department_grants.manage','departments.catalogue.view')
    ON CONFLICT ("roleId", "permissionId") DO UPDATE SET "scope" = EXCLUDED."scope";
  SELECT array_agg(p."code" || ':' || rp."scope" ORDER BY p."code" COLLATE "C") INTO actual
    FROM public."RolePermission" rp JOIN public."Permission" p ON p."id" = rp."permissionId" WHERE rp."roleId" = admin_id;
  IF actual IS DISTINCT FROM ARRAY['departments.catalogue.view:ORG','employees.view:ORG','rbac.department_grants.manage:ORG','rbac.roles.assign:ORG','rbac.view:ORG']::text[] THEN
    RAISE EXCEPTION 'minimal ADMIN: expected exactly five ORG permissions';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."AdminRoleDelegationPolicy" p WHERE p."roleCode" = 'EMPLOYEE'
       AND p."definitionHash" = public.awfishub_admin_role_permission_hash('EMPLOYEE')) THEN
    RAISE EXCEPTION 'minimal ADMIN: EMPLOYEE fingerprint changed';
  END IF;
  PERFORM pg_catalog.set_config('awfishub.rbac_catalog_change', 'off', true);
END $$;
