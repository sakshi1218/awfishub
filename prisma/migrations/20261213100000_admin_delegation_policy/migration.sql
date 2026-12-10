-- ADMIN-004B.2A: migration-managed ADMIN delegation policy.
-- ADMIN may delegate only roles explicitly approved here, with the approved permission/scope fingerprint.
-- Department permission delegation starts empty. Existing non-ADMIN delegation behavior is unchanged.
-- This migration deliberately fails if active legacy ADMIN-created records fall outside the new policy.

-- ===== 1. Preconditions =====
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['Role', 'Permission', 'RolePermission', 'EmployeeRole', 'DepartmentAccessGrant', 'AuditLog'] LOOP
    IF pg_catalog.to_regclass(format('public.%I', t)) IS NULL THEN
      RAISE EXCEPTION 'admin delegation policy: required table public.% is missing', t;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app' AND NOT rolcanlogin) THEN
    RAISE EXCEPTION 'admin delegation policy: expected NOLOGIN role awfishub_app';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Role" WHERE "code" = 'ADMIN' AND "systemAssignOnly" AND NOT "isProtected") THEN
    RAISE EXCEPTION 'admin delegation policy: ADMIN must remain system-assigned and unprotected';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Role" WHERE "code" = 'EMPLOYEE' AND "isActive" AND NOT "isProtected" AND NOT "systemAssignOnly") THEN
    RAISE EXCEPTION 'admin delegation policy: EMPLOYEE must be active, ordinary and assignable';
  END IF;
  IF pg_catalog.to_regclass('public."AdminRoleDelegationPolicy"') IS NOT NULL
     OR pg_catalog.to_regclass('public."AdminDepartmentPermissionPolicy"') IS NOT NULL THEN
    RAISE EXCEPTION 'admin delegation policy: policy tables already exist';
  END IF;
  IF pg_catalog.to_regprocedure('public.awfishub_admin_role_permission_hash(text)') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.awfishub_is_admin_actor(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'admin delegation policy: helper functions already exist';
  END IF;
END $$;

-- ===== 2. Policy storage =====
CREATE TABLE public."AdminRoleDelegationPolicy" (
  "roleCode" text NOT NULL,
  "definitionHash" char(64) NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "AdminRoleDelegationPolicy_pkey" PRIMARY KEY ("roleCode"),
  CONSTRAINT "AdminRoleDelegationPolicy_roleCode_fkey" FOREIGN KEY ("roleCode")
    REFERENCES public."Role"("code") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "AdminRoleDelegationPolicy_hash_check" CHECK ("definitionHash" ~ '^[0-9a-f]{64}$')
);

CREATE TABLE public."AdminDepartmentPermissionPolicy" (
  "permissionCode" text NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "AdminDepartmentPermissionPolicy_pkey" PRIMARY KEY ("permissionCode"),
  CONSTRAINT "AdminDepartmentPermissionPolicy_permissionCode_fkey" FOREIGN KEY ("permissionCode")
    REFERENCES public."Permission"("code") ON DELETE RESTRICT ON UPDATE RESTRICT
);

ALTER TABLE public."AdminRoleDelegationPolicy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AdminDepartmentPermissionPolicy" ENABLE ROW LEVEL SECURITY;

-- Trigger enforcement runs as awfishub_app and needs read-only access to the allowlists.
CREATE POLICY awfishub_app_select ON public."AdminRoleDelegationPolicy"
  AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_select ON public."AdminDepartmentPermissionPolicy"
  AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);

REVOKE ALL ON TABLE public."AdminRoleDelegationPolicy", public."AdminDepartmentPermissionPolicy" FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = r) THEN
      EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public."AdminRoleDelegationPolicy", public."AdminDepartmentPermissionPolicy" FROM %I', r);
    END IF;
  END LOOP;
END $$;
GRANT SELECT ON TABLE public."AdminRoleDelegationPolicy", public."AdminDepartmentPermissionPolicy" TO awfishub_app;

-- Only the migration owner can alter policy rows. A caller-settable GUC by itself is insufficient.
CREATE FUNCTION public.awfishub_admin_delegation_policy_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE table_owner oid;
BEGIN
  SELECT c.relowner INTO table_owner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID;
  IF table_owner IS NULL
     OR NOT pg_catalog.pg_has_role(session_user, table_owner, 'MEMBER')
     OR coalesce(current_setting('awfishub.rbac_catalog_change', true), '') <> 'on' THEN
    PERFORM public.rbac_fail(format('%s is changed only by the migration owner in a reviewed catalog transaction', TG_TABLE_NAME));
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.awfishub_admin_delegation_policy_guard() FROM PUBLIC;
CREATE TRIGGER "AdminRoleDelegationPolicy_migration_only"
  BEFORE INSERT OR UPDATE OR DELETE ON public."AdminRoleDelegationPolicy"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_admin_delegation_policy_guard();
CREATE TRIGGER "AdminDepartmentPermissionPolicy_migration_only"
  BEFORE INSERT OR UPDATE OR DELETE ON public."AdminDepartmentPermissionPolicy"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_admin_delegation_policy_guard();

-- ===== 3. Deterministic permission/scope binding and active ADMIN identity =====
CREATE FUNCTION public.awfishub_admin_role_permission_hash(p_role_code text) RETURNS text
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    coalesce(pg_catalog.string_agg(p."code" || ':' || rp."scope" || ':' || p."isSensitive"::text,
      E'\n' ORDER BY p."code" COLLATE "C"), ''), 'UTF8')), 'hex')
  FROM public."Role" r
  LEFT JOIN public."RolePermission" rp ON rp."roleId" = r."id"
  LEFT JOIN public."Permission" p ON p."id" = rp."permissionId"
  WHERE r."code" = p_role_code
$$;

CREATE FUNCTION public.awfishub_is_admin_actor(p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public."EmployeeRole" er
    JOIN public."Role" r ON r."id" = er."roleId" AND r."code" = 'ADMIN' AND r."isActive"
    WHERE er."employeeId" = p_employee
      AND public.rbac_is_active(er."revokedAt", er."validFrom", er."validTo")
  )
$$;

CREATE FUNCTION public.awfishub_was_admin_actor_at(p_employee uuid, p_at timestamptz) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public."EmployeeRole" er
    JOIN public."Role" r ON r."id" = er."roleId" AND r."code" = 'ADMIN' AND r."isActive"
    WHERE er."employeeId" = p_employee AND er."createdAt" <= p_at AND er."validFrom" <= p_at
      AND (er."validTo" IS NULL OR er."validTo" > p_at)
      AND (er."revokedAt" IS NULL OR er."revokedAt" >= p_at)
  )
$$;

CREATE FUNCTION public.awfishub_admin_holds_org_code(p_employee uuid, p_code text) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public."EmployeeRole" er
    JOIN public."Role" r ON r."id" = er."roleId" AND r."isActive"
    JOIN public."RolePermission" rp ON rp."roleId" = r."id" AND rp."scope" = 'ORG'
    JOIN public."Permission" p ON p."id" = rp."permissionId" AND p."code" = p_code
    WHERE er."employeeId" = p_employee AND public.rbac_is_active(er."revokedAt", er."validFrom", er."validTo")
  ) OR EXISTS (
    SELECT 1 FROM public."EmployeePermissionGrant" g
    JOIN public."Permission" p ON p."id" = g."permissionId" AND p."code" = p_code
    WHERE g."employeeId" = p_employee AND g."scope" = 'ORG'
      AND public.rbac_is_active(g."revokedAt", g."validFrom", g."validTo")
  ) OR EXISTS (
    SELECT 1 FROM public."EmployeeBundleGrant" bg
    JOIN public."BundlePermission" bp ON bp."bundleId" = bg."bundleId" AND bp."scope" = 'ORG'
    JOIN public."Permission" p ON p."id" = bp."permissionId" AND p."code" = p_code
    WHERE bg."employeeId" = p_employee AND public.rbac_is_active(bg."revokedAt", bg."validFrom", bg."validTo")
  )
$$;

CREATE FUNCTION public.awfishub_is_finance_delegate(p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT public.rbac_is_founder(p_employee) OR EXISTS (
    SELECT 1 FROM public."EmployeeBundleGrant" bg
    JOIN public."PermissionBundle" b ON b."id" = bg."bundleId"
      AND b."code" = 'ELEVATED_DIRECTOR' AND b."isProtected"
    WHERE bg."employeeId" = p_employee
      AND public.rbac_is_active(bg."revokedAt", bg."validFrom", bg."validTo")
  )
$$;

REVOKE ALL ON FUNCTION public.awfishub_admin_role_permission_hash(text), public.awfishub_is_admin_actor(uuid),
  public.awfishub_admin_holds_org_code(uuid, text), public.awfishub_was_admin_actor_at(uuid, timestamptz),
  public.awfishub_is_finance_delegate(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.awfishub_admin_role_permission_hash(text), public.awfishub_is_admin_actor(uuid),
  public.awfishub_admin_holds_org_code(uuid, text), public.awfishub_was_admin_actor_at(uuid, timestamptz),
  public.awfishub_is_finance_delegate(uuid) TO awfishub_app;

-- ===== 4. Seed exactly EMPLOYEE; department delegation deliberately starts empty =====
SELECT pg_catalog.set_config('awfishub.rbac_catalog_change', 'on', true);
-- Fingerprint binds the reviewed 19 code/scope/sensitivity tuples, not whatever happens to be present at deploy time:
-- assets.view_own:OWN:false, attendance.checkin:OWN:false, attendance.correction.request:OWN:false,
-- attendance.view:OWN:false, dailyreports.submit:OWN:false, dailyreports.view:OWN:false,
-- departments.view:OWN:false, documents.upload_own:OWN:false, employees.view:OWN:false,
-- leave.cancel_own:OWN:false, leave.request:OWN:false, leave.view:OWN:false, media.view:ORG:false,
-- meetings.view:OWN:false, notifications.view_own:OWN:false, projects.propose:OWN:false,
-- projects.view:OWN:false, tasks.update_assigned:OWN:false, tasks.view:OWN:false.
DO $$
BEGIN
  IF public.awfishub_admin_role_permission_hash('EMPLOYEE') IS DISTINCT FROM
     '807b01e349bf55c837d1c3e51f4f8428ad49437c6eeaa6fd6b53bee89926bd67' THEN
    RAISE EXCEPTION 'admin delegation policy: EMPLOYEE permission/scope catalog differs from the explicitly approved definition';
  END IF;
END $$;
INSERT INTO public."AdminRoleDelegationPolicy" ("roleCode", "definitionHash")
VALUES ('EMPLOYEE', '807b01e349bf55c837d1c3e51f4f8428ad49437c6eeaa6fd6b53bee89926bd67');
SELECT pg_catalog.set_config('awfishub.rbac_catalog_change', 'off', true);

-- ===== 5. Fail-closed preflight for currently effective legacy ADMIN-created access =====
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n
  FROM public."EmployeeRole" er
  JOIN public."Role" target_role ON target_role."id" = er."roleId"
  WHERE er."revokedAt" IS NULL AND er."activeSlot" IS TRUE
    AND (er."validTo" IS NULL OR er."validTo" > now())
    AND NOT target_role."isProtected" AND NOT target_role."systemAssignOnly"
    AND EXISTS (
      SELECT 1 FROM public."EmployeeRole" admin_er
      JOIN public."Role" admin_role ON admin_role."id" = admin_er."roleId" AND admin_role."code" = 'ADMIN'
      WHERE admin_er."employeeId" = er."assignedById"
        AND admin_er."createdAt" <= er."createdAt"
        AND admin_er."validFrom" <= er."createdAt"
        AND (admin_er."validTo" IS NULL OR admin_er."validTo" > er."createdAt")
        AND (admin_er."revokedAt" IS NULL OR admin_er."revokedAt" > er."createdAt")
    )
    AND NOT EXISTS (
      SELECT 1 FROM public."AdminRoleDelegationPolicy" policy
      WHERE policy."roleCode" = target_role."code"
        AND policy."definitionHash" = public.awfishub_admin_role_permission_hash(target_role."code")
    );
  IF n > 0 THEN
    RAISE EXCEPTION 'admin delegation policy preflight: % out-of-policy active ADMIN role assignments; review and explicitly resolve before migration', n;
  END IF;

  SELECT count(*) INTO n
  FROM public."DepartmentAccessGrant" grant_row
  WHERE grant_row."revokedAt" IS NULL AND grant_row."activeSlot" IS TRUE
    AND (grant_row."validTo" IS NULL OR grant_row."validTo" > now())
    AND EXISTS (
      SELECT 1 FROM public."EmployeeRole" admin_er
      JOIN public."Role" admin_role ON admin_role."id" = admin_er."roleId" AND admin_role."code" = 'ADMIN'
      WHERE admin_er."employeeId" = grant_row."grantedById"
        AND admin_er."createdAt" <= grant_row."createdAt"
        AND admin_er."validFrom" <= grant_row."createdAt"
        AND (admin_er."validTo" IS NULL OR admin_er."validTo" > grant_row."createdAt")
        AND (admin_er."revokedAt" IS NULL OR admin_er."revokedAt" > grant_row."createdAt")
    )
    AND NOT EXISTS (
      SELECT 1 FROM public."AdminDepartmentPermissionPolicy" policy
      JOIN public."Permission" p ON p."code" = policy."permissionCode"
      WHERE p."id" = grant_row."permissionId"
        AND p."code" NOT LIKE 'rbac.%'
        AND p."code" NOT LIKE 'finance.%'
        AND p."code" NOT IN ('accounts.link.manage', 'audit.view')
        AND NOT p."isSensitive"
    );
  IF n > 0 THEN
    RAISE EXCEPTION 'admin delegation policy preflight: % out-of-policy active ADMIN department grants; review and explicitly resolve before migration', n;
  END IF;
END $$;

-- ===== 6. Database enforcement for role assignment and revocation =====
CREATE FUNCTION public.awfishub_admin_role_delegation_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE actor_id uuid; role_row record; approved_hash text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    actor_id := NEW."assignedById";
    SELECT r."id", r."code", r."isProtected", r."isActive", r."systemAssignOnly"
      INTO role_row FROM public."Role" r WHERE r."id" = NEW."roleId";
  ELSE
    actor_id := NEW."revokedById";
    SELECT r."id", r."code", r."isProtected", r."isActive", r."systemAssignOnly"
      INTO role_row FROM public."Role" r WHERE r."id" = OLD."roleId";
  END IF;

  IF actor_id IS NOT NULL AND NEW."employeeId" = actor_id THEN
    PERFORM public.rbac_fail('an employee cannot change their own role assignment');
  END IF;

  IF actor_id IS NOT NULL AND role_row."code" = 'FINANCE'
     AND NOT public.awfishub_is_finance_delegate(actor_id) THEN
    PERFORM public.rbac_fail('FINANCE role assignment and revocation require Founder or ELEVATED_DIRECTOR authority');
  END IF;

  -- ADMIN authority takes the policy path exclusively, even when the actor has other roles too.
  -- There is intentionally no fallback to legacy permission-coverage delegation for a mixed-role actor.
  IF actor_id IS NOT NULL AND public.awfishub_is_admin_actor(actor_id)
     AND NOT role_row."isProtected" AND NOT role_row."systemAssignOnly" THEN
    PERFORM public.rbac_assert_eligible(actor_id, CASE WHEN TG_OP = 'INSERT' THEN 'assigner' ELSE 'revoker' END);
    IF NOT public.awfishub_admin_holds_org_code(actor_id, 'rbac.roles.assign') THEN
      PERFORM public.rbac_fail('ADMIN actor lacks ORG-level rbac.roles.assign');
    END IF;
    IF role_row."isProtected" OR role_row."systemAssignOnly"
       OR role_row."code" IN ('FOUNDER', 'ADMIN', 'MEDIA', 'FINANCE') THEN
      PERFORM public.rbac_fail(format('role %s is not available through ordinary ADMIN delegation', role_row."code"));
    END IF;
    SELECT policy."definitionHash" INTO approved_hash
      FROM public."AdminRoleDelegationPolicy" policy
      WHERE policy."roleCode" = role_row."code";
    IF approved_hash IS NULL THEN
      PERFORM public.rbac_fail(format('role %s is not approved for ADMIN delegation', role_row."code"));
    END IF;
    IF approved_hash IS DISTINCT FROM public.awfishub_admin_role_permission_hash(role_row."code") THEN
      PERFORM public.rbac_fail(format('approved ADMIN delegation permission/scope definition changed for role %s', role_row."code"));
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.awfishub_admin_role_delegation_guard() FROM PUBLIC;
CREATE TRIGGER "EmployeeRole_admin_delegation_policy"
  BEFORE INSERT OR UPDATE ON public."EmployeeRole"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_admin_role_delegation_guard();

-- ===== 7. Database enforcement for department grants =====
CREATE FUNCTION public.awfishub_admin_department_delegation_guard() RETURNS trigger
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
    IF NOT public.awfishub_admin_holds_org_code(actor_id, 'rbac.grants.manage') THEN
      PERFORM public.rbac_fail('ADMIN actor lacks ORG-level rbac.grants.manage');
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

REVOKE ALL ON FUNCTION public.awfishub_admin_department_delegation_guard() FROM PUBLIC;
CREATE TRIGGER "DepartmentAccessGrant_admin_delegation_policy"
  BEFORE INSERT OR UPDATE ON public."DepartmentAccessGrant"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_admin_department_delegation_guard();

-- Keep the app/database boundary aligned with the existing API rule: Finance permission grants and
-- bundles are delegated only by Founder or an active ELEVATED_DIRECTOR holder. Revocations retain
-- their existing authority; Finance role assignment/revocation is checked above symmetrically.
CREATE FUNCTION public.awfishub_finance_permission_delegation_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE actor_id uuid; finance_permission boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    actor_id := NEW."grantedById";
    IF TG_TABLE_NAME = 'EmployeePermissionGrant' THEN
      SELECT p."code" LIKE 'finance.%' INTO finance_permission
        FROM public."Permission" p WHERE p."id" = NEW."permissionId";
    ELSE
      SELECT EXISTS (
        SELECT 1 FROM public."BundlePermission" bp
        JOIN public."Permission" p ON p."id" = bp."permissionId"
        WHERE bp."bundleId" = NEW."bundleId" AND p."code" LIKE 'finance.%'
      ) INTO finance_permission;
    END IF;
    IF coalesce(finance_permission, false) AND NOT public.awfishub_is_finance_delegate(actor_id) THEN
      PERFORM public.rbac_fail('Finance permissions may be granted only by Founder or ELEVATED_DIRECTOR');
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.awfishub_finance_permission_delegation_guard() FROM PUBLIC;
CREATE TRIGGER "EmployeePermissionGrant_finance_delegation_policy"
  BEFORE INSERT ON public."EmployeePermissionGrant"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_finance_permission_delegation_guard();
CREATE TRIGGER "EmployeeBundleGrant_finance_delegation_policy"
  BEFORE INSERT ON public."EmployeeBundleGrant"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_finance_permission_delegation_guard();

-- ===== 8. Require the API's audit record to be in the same transaction as each RBAC write =====
CREATE FUNCTION public.awfishub_require_role_change_audit() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE actor_id uuid; action_code text; reason_text text; role_code text; system_change boolean;
BEGIN
  SELECT r."code", (r."isProtected" OR r."systemAssignOnly") INTO role_code, system_change
    FROM public."Role" r WHERE r."id" = NEW."roleId";
  IF TG_OP = 'INSERT' THEN
    actor_id := NEW."assignedById";
    action_code := CASE WHEN system_change THEN 'RBAC_SYSTEM_ASSIGN' ELSE 'RBAC_ROLE_ASSIGN' END;
    reason_text := NEW."reason";
  ELSE
    actor_id := NEW."revokedById";
    action_code := CASE WHEN system_change THEN 'RBAC_SYSTEM_REVOKE' ELSE 'RBAC_ROLE_REVOKE' END;
    reason_text := NEW."revokeReason";
  END IF;
  -- Ordinary non-ADMIN changes retain their existing API audit path. This deferred database invariant
  -- specifically closes direct-write gaps for ADMIN delegation; system roles keep their owner procedure log.
  IF system_change OR actor_id IS NULL OR NOT public.awfishub_was_admin_actor_at(actor_id,
     CASE WHEN TG_OP = 'INSERT' THEN NEW."createdAt" ELSE NEW."revokedAt" END) THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public."AuditLog" a
    WHERE a."entity" = 'EmployeeRole' AND a."entityId" = NEW."id"::text
      AND a."action" = action_code AND a."userId" IS NOT DISTINCT FROM actor_id
      AND a."details"::jsonb @> pg_catalog.jsonb_build_object('employeeId', NEW."employeeId"::text, 'role', role_code, 'reason', reason_text)
      AND a.xmin::text::bigint = pg_catalog.txid_current() % 4294967296
  ) THEN
    PERFORM public.rbac_fail(format('%s requires a matching same-transaction AuditLog entry', action_code));
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION public.awfishub_require_department_change_audit() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE actor_id uuid; action_code text; reason_text text; permission_code text;
BEGIN
  SELECT p."code" INTO permission_code FROM public."Permission" p WHERE p."id" = NEW."permissionId";
  IF TG_OP = 'INSERT' THEN
    actor_id := NEW."grantedById";
    action_code := 'RBAC_DEPARTMENT_GRANT';
    reason_text := NEW."reason";
  ELSE
    actor_id := NEW."revokedById";
    action_code := 'RBAC_DEPARTMENT_REVOKE';
    reason_text := NEW."revokeReason";
  END IF;
  IF actor_id IS NULL OR NOT public.awfishub_was_admin_actor_at(actor_id,
     CASE WHEN TG_OP = 'INSERT' THEN NEW."createdAt" ELSE NEW."revokedAt" END) THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public."AuditLog" a
    WHERE a."entity" = 'DepartmentAccessGrant' AND a."entityId" = NEW."id"::text
      AND a."action" = action_code AND a."userId" IS NOT DISTINCT FROM actor_id
      AND a."details"::jsonb @> pg_catalog.jsonb_build_object('employeeId', NEW."employeeId"::text,
        'departmentId', NEW."departmentId"::text, 'permission', permission_code, 'reason', reason_text)
      AND a.xmin::text::bigint = pg_catalog.txid_current() % 4294967296
  ) THEN
    PERFORM public.rbac_fail(format('%s requires a matching same-transaction AuditLog entry', action_code));
  END IF;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.awfishub_require_role_change_audit(), public.awfishub_require_department_change_audit() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER "EmployeeRole_require_audit"
  AFTER INSERT OR UPDATE ON public."EmployeeRole"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.awfishub_require_role_change_audit();
CREATE CONSTRAINT TRIGGER "DepartmentAccessGrant_require_audit"
  AFTER INSERT OR UPDATE ON public."DepartmentAccessGrant"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.awfishub_require_department_change_audit();

-- ===== 9. Self-checks =====
DO $$
DECLARE
  owner_oid oid := (SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = 'public."AdminRoleDelegationPolicy"'::regclass);
  app_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app');
  r text;
BEGIN
  IF (SELECT count(*) FROM public."AdminRoleDelegationPolicy") <> 1
     OR NOT EXISTS (SELECT 1 FROM public."AdminRoleDelegationPolicy" p
       WHERE p."roleCode" = 'EMPLOYEE'
         AND p."definitionHash" = public.awfishub_admin_role_permission_hash('EMPLOYEE')) THEN
    RAISE EXCEPTION 'admin delegation policy self-check: EMPLOYEE must be the sole approved role with current permission/scope hash';
  END IF;
  IF EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy") THEN
    RAISE EXCEPTION 'admin delegation policy self-check: department permission allowlist must start empty';
  END IF;
  IF NOT (SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_catalog.pg_class WHERE oid = 'public."AdminRoleDelegationPolicy"'::regclass)
     OR NOT (SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_catalog.pg_class WHERE oid = 'public."AdminDepartmentPermissionPolicy"'::regclass) THEN
    RAISE EXCEPTION 'admin delegation policy self-check: RLS must be enabled and not forced on owner-controlled policy tables';
  END IF;
  IF pg_catalog.has_table_privilege(app_oid, 'public."AdminRoleDelegationPolicy"', 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     OR pg_catalog.has_table_privilege(app_oid, 'public."AdminDepartmentPermissionPolicy"', 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
    RAISE EXCEPTION 'admin delegation policy self-check: awfishub_app must be read-only on delegation policy';
  END IF;
  IF pg_catalog.pg_has_role(app_oid, owner_oid, 'MEMBER') THEN
    RAISE EXCEPTION 'admin delegation policy self-check: awfishub_app must not be able to act as policy table owner';
  END IF;
  IF NOT pg_catalog.has_table_privilege(app_oid, 'public."AdminRoleDelegationPolicy"', 'SELECT')
     OR NOT pg_catalog.has_table_privilege(app_oid, 'public."AdminDepartmentPermissionPolicy"', 'SELECT') THEN
    RAISE EXCEPTION 'admin delegation policy self-check: awfishub_app needs SELECT for trigger enforcement';
  END IF;
  IF NOT pg_catalog.has_function_privilege(app_oid, 'public.awfishub_admin_role_permission_hash(text)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege(app_oid, 'public.awfishub_is_admin_actor(uuid)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege(app_oid, 'public.awfishub_admin_holds_org_code(uuid,text)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege(app_oid, 'public.awfishub_was_admin_actor_at(uuid,timestamp with time zone)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege(app_oid, 'public.awfishub_is_finance_delegate(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'admin delegation policy self-check: runtime trigger helpers must be executable by awfishub_app';
  END IF;
  FOREACH r IN ARRAY ARRAY['awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = r)
       AND (pg_catalog.has_table_privilege(r, 'public."AdminRoleDelegationPolicy"', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
         OR pg_catalog.has_table_privilege(r, 'public."AdminDepartmentPermissionPolicy"', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')) THEN
      RAISE EXCEPTION 'admin delegation policy self-check: % must have no policy-table privileges', r;
    END IF;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
    WHERE c.oid IN ('public."AdminRoleDelegationPolicy"'::regclass, 'public."AdminDepartmentPermissionPolicy"'::regclass)
      AND a.grantee = 0 AND a.privilege_type <> 'SELECT'
  ) THEN
    RAISE EXCEPTION 'admin delegation policy self-check: PUBLIC must have no write privileges';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid IN ('public."EmployeeRole"'::regclass, 'public."DepartmentAccessGrant"'::regclass,
                        'public."EmployeePermissionGrant"'::regclass, 'public."EmployeeBundleGrant"'::regclass)
      AND t.tgname IN ('EmployeeRole_admin_delegation_policy', 'DepartmentAccessGrant_admin_delegation_policy',
                       'EmployeeRole_require_audit', 'DepartmentAccessGrant_require_audit',
                       'EmployeePermissionGrant_finance_delegation_policy', 'EmployeeBundleGrant_finance_delegation_policy') AND t.tgenabled <> 'O')
     OR (SELECT count(*) FROM pg_catalog.pg_trigger t
       WHERE t.tgname IN ('EmployeeRole_admin_delegation_policy', 'DepartmentAccessGrant_admin_delegation_policy',
                          'EmployeeRole_require_audit', 'DepartmentAccessGrant_require_audit',
                          'EmployeePermissionGrant_finance_delegation_policy', 'EmployeeBundleGrant_finance_delegation_policy')) <> 6 THEN
    RAISE EXCEPTION 'admin delegation policy self-check: enforcement triggers are missing or disabled';
  END IF;
  IF owner_oid IS NULL OR app_oid IS NULL THEN
    RAISE EXCEPTION 'admin delegation policy self-check: owner or runtime role is missing';
  END IF;
END $$;

