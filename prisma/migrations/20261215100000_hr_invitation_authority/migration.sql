-- HR-003B: narrowly authorize verified HR identities to issue employee invitations.
-- Forward-only. This migration preserves ADMIN's reviewed five-permission catalogue and grants
-- no database privileges to PUBLIC, anon or authenticated.
-- PostgreSQL supports transactional DDL for every operation in this migration.
BEGIN;

DO $$
DECLARE admin_id uuid; invite_id uuid; founder_id uuid; hr_id uuid; admin_permissions text[];
BEGIN
  SELECT "id" INTO STRICT admin_id FROM public."Role" WHERE "code"='ADMIN' AND "isActive" AND "systemAssignOnly" AND NOT "isProtected";
  SELECT "id" INTO STRICT invite_id FROM public."Permission" WHERE "code"='employees.invite' AND "module"='employees' AND "action"='invite';
  SELECT "id" INTO STRICT founder_id FROM public."Role" WHERE "code"='FOUNDER' AND "isActive" AND "isProtected" AND NOT "systemAssignOnly";
  SELECT "id" INTO STRICT hr_id FROM public."Role" WHERE "code"='HR' AND "isActive" AND NOT "isProtected" AND NOT "systemAssignOnly";

  SELECT array_agg(p."code" || ':' || rp."scope" ORDER BY p."code" COLLATE "C") INTO admin_permissions
    FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId"
    WHERE rp."roleId"=admin_id;
  IF admin_permissions IS DISTINCT FROM ARRAY['departments.catalogue.view:ORG','employees.view:ORG','rbac.department_grants.manage:ORG','rbac.roles.assign:ORG','rbac.view:ORG']::text[] THEN
    RAISE EXCEPTION 'HR invitation policy: ADMIN must retain its exact approved five-permission catalogue';
  END IF;
  IF (SELECT count(*) FROM public."AdminRoleDelegationPolicy") <> 1
     OR NOT EXISTS (SELECT 1 FROM public."AdminRoleDelegationPolicy" WHERE "roleCode"='EMPLOYEE' AND "definitionHash"=public.awfishub_admin_role_permission_hash('EMPLOYEE'))
     OR EXISTS (SELECT 1 FROM public."AdminDepartmentPermissionPolicy") THEN
    RAISE EXCEPTION 'HR invitation policy: ADMIN delegation policy drift';
  END IF;
  IF EXISTS (SELECT 1 FROM public."RolePermission" WHERE "roleId"=admin_id AND "permissionId"=invite_id) THEN
    RAISE EXCEPTION 'HR invitation policy: ADMIN must not receive employees.invite';
  END IF;
END $$;

-- The permission was catalogued earlier, but deliberately left unassigned to HR. It is sensitive:
-- an invitation is an account-access action. Founder already has this permission at ORG scope.
SELECT pg_catalog.set_config('awfishub.rbac_catalog_change','on',true);
UPDATE public."Permission" SET "isSensitive"=true WHERE "code"='employees.invite';
INSERT INTO public."RolePermission" ("roleId","permissionId","scope")
SELECT r."id",p."id",'ORG' FROM public."Role" r CROSS JOIN public."Permission" p
WHERE r."code"='HR' AND p."code"='employees.invite'
ON CONFLICT ("roleId","permissionId") DO UPDATE SET "scope"=EXCLUDED."scope";
SELECT pg_catalog.set_config('awfishub.rbac_catalog_change','off',true);

-- Snapshot the invitation recipient so later changes to Employee.email cannot retarget a live token.
ALTER TABLE public."AccountLinkToken" ADD COLUMN IF NOT EXISTS "boundEmail" text;
UPDATE public."AccountLinkToken" t SET "boundEmail"=lower(btrim(e."email"))
FROM public."Employee" e WHERE e."id"=t."employeeId" AND t."purpose"='INVITE' AND t."boundEmail" IS NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
                 WHERE conrelid='public."AccountLinkToken"'::regclass AND conname='AccountLinkToken_boundEmail_check') THEN
    ALTER TABLE public."AccountLinkToken" ADD CONSTRAINT "AccountLinkToken_boundEmail_check"
      CHECK (("purpose"='INVITE' AND "boundEmail" IS NOT NULL AND "boundEmail"<>'' AND "boundEmail"=lower(btrim("boundEmail")))
          OR ("purpose"='BOOTSTRAP' AND "boundEmail" IS NULL));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.awfishub_hr_invite_issue_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE actor record; target record; broad_link_admin boolean; invite_only boolean; protected_target boolean;
BEGIN
  IF NEW."purpose"='BOOTSTRAP' THEN
    -- Founder bootstrap remains governed by the existing CLI core and the existing table checks.
    RETURN NEW;
  END IF;
  IF NEW."purpose" <> 'INVITE' OR NEW."issuedById" IS NULL OR NEW."expectedAuthUserId" IS NOT NULL THEN
    RAISE EXCEPTION 'HR invitation guard: invalid invitation shape' USING ERRCODE='check_violation';
  END IF;

  -- Serialize issuance for this target. The separate subsequent statements see a prior committed
  -- invitation after waiting at READ COMMITTED, preventing concurrent duplicate active invites.
  PERFORM 1 FROM public."Employee" e WHERE e."id"=NEW."employeeId" FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HR invitation guard: target missing' USING ERRCODE='check_violation'; END IF;

  PERFORM public.rbac_assert_eligible(NEW."issuedById", 'invitation issuer');
  SELECT e."id",e."status",e."identityVerifiedAt",e."authUserId",e."isDemo",e."email"
    INTO target FROM public."Employee" e WHERE e."id"=NEW."employeeId";
  SELECT e."id",e."status",e."identityVerifiedAt",e."authUserId",e."isDemo"
    INTO actor FROM public."Employee" e WHERE e."id"=NEW."issuedById";
  IF actor."id" IS NULL OR target."id" IS NULL OR actor."authUserId" IS NULL OR actor."isDemo"
     OR actor."status" <> 'ACTIVE' OR actor."identityVerifiedAt" IS NULL
     OR target."status" <> 'ACTIVE' OR target."authUserId" IS NOT NULL
     OR target."identityVerifiedAt" IS NULL OR actor."id"=target."id" OR lower(btrim(target."email"))=''
     OR NEW."boundEmail" IS DISTINCT FROM lower(btrim(target."email")) THEN
    RAISE EXCEPTION 'HR invitation guard: issuer or target is not eligible' USING ERRCODE='check_violation';
  END IF;

  broad_link_admin := public.rbac_holds_code(actor."id",'accounts.link.manage');
  invite_only := public.awfishub_admin_holds_org_code(actor."id",'employees.invite') AND NOT broad_link_admin;
  IF NOT broad_link_admin AND NOT invite_only THEN
    RAISE EXCEPTION 'HR invitation guard: issuer lacks invitation authority' USING ERRCODE='check_violation';
  END IF;

  IF invite_only THEN
    SELECT EXISTS (
      SELECT 1 FROM public."Employee" e WHERE e."id"=target."id" AND e."isDemo"
      UNION ALL
      SELECT 1 FROM public."EmployeeRole" er JOIN public."Role" r ON r."id"=er."roleId"
      WHERE er."employeeId"=target."id" AND r."isActive"
        AND public.rbac_is_active(er."revokedAt",er."validFrom",er."validTo")
        AND (r."isProtected" OR r."systemAssignOnly")
      UNION ALL
      SELECT 1 FROM public."EmployeeRole" er JOIN public."RolePermission" rp ON rp."roleId"=er."roleId"
        JOIN public."Permission" p ON p."id"=rp."permissionId"
      WHERE er."employeeId"=target."id" AND p."isSensitive"
        AND public.rbac_is_active(er."revokedAt",er."validFrom",er."validTo")
      UNION ALL
      SELECT 1 FROM public."EmployeePermissionGrant" g JOIN public."Permission" p ON p."id"=g."permissionId"
      WHERE g."employeeId"=target."id" AND p."isSensitive"
        AND public.rbac_is_active(g."revokedAt",g."validFrom",g."validTo")
      UNION ALL
      SELECT 1 FROM public."EmployeeBundleGrant" g JOIN public."BundlePermission" bp ON bp."bundleId"=g."bundleId"
        JOIN public."Permission" p ON p."id"=bp."permissionId"
      WHERE g."employeeId"=target."id" AND p."isSensitive"
        AND public.rbac_is_active(g."revokedAt",g."validFrom",g."validTo")
    ) INTO protected_target;
    IF protected_target OR public.rbac_is_founder(target."id") THEN
      RAISE EXCEPTION 'HR invitation guard: privileged target requires existing account-link authority' USING ERRCODE='check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM public."AccountLinkToken" t WHERE t."employeeId"=target."id"
      AND t."purpose"='INVITE' AND t."usedAt" IS NULL AND t."revokedAt" IS NULL AND t."expiresAt">clock_timestamp()) THEN
      RAISE EXCEPTION 'HR invitation guard: active invitation already exists' USING ERRCODE='check_violation';
    END IF;
  ELSIF public.rbac_is_founder(target."id") AND NOT public.rbac_is_founder(actor."id") THEN
    RAISE EXCEPTION 'HR invitation guard: Founder target requires Founder authority' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid='public."AccountLinkToken"'::regclass AND tgname='AccountLinkToken_hr_invite_guard' AND NOT tgisinternal) THEN
    EXECUTE 'CREATE TRIGGER "AccountLinkToken_hr_invite_guard" BEFORE INSERT ON public."AccountLinkToken" FOR EACH ROW EXECUTE FUNCTION public.awfishub_hr_invite_issue_guard()';
  END IF;
END $$;

-- The target, recipient, token hash and expiry cannot be retargeted after issuance.
-- Consumption and revocation timestamps remain mutable for the existing single-use flow.
CREATE OR REPLACE FUNCTION public.awfishub_account_link_token_immutable_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF OLD."employeeId" IS DISTINCT FROM NEW."employeeId"
     OR OLD."tokenHash" IS DISTINCT FROM NEW."tokenHash"
     OR OLD."purpose" IS DISTINCT FROM NEW."purpose"
     OR OLD."expectedAuthUserId" IS DISTINCT FROM NEW."expectedAuthUserId"
     OR OLD."issuedById" IS DISTINCT FROM NEW."issuedById"
     OR OLD."boundEmail" IS DISTINCT FROM NEW."boundEmail"
     OR OLD."expiresAt" IS DISTINCT FROM NEW."expiresAt"
     OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt" THEN
    RAISE EXCEPTION 'Account link token binding fields are immutable' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid='public."AccountLinkToken"'::regclass AND tgname='AccountLinkToken_immutable_guard' AND NOT tgisinternal) THEN
    EXECUTE 'CREATE TRIGGER "AccountLinkToken_immutable_guard" BEFORE UPDATE ON public."AccountLinkToken" FOR EACH ROW EXECUTE FUNCTION public.awfishub_account_link_token_immutable_guard()';
  END IF;
END $$;

-- A deferred check makes an invitation and its LINK_TOKEN_ISSUE audit row indivisible at commit.
CREATE OR REPLACE FUNCTION public.awfishub_hr_invite_audit_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW."purpose"='INVITE' AND NOT EXISTS (
    SELECT 1 FROM public."AuditLog" a
    WHERE a."userId"=NEW."issuedById" AND a."action"='LINK_TOKEN_ISSUE'
      AND a."entity"='Employee' AND a."entityId"=NEW."employeeId"::text
      AND coalesce(a."details"::jsonb->>'tokenId','')=NEW."id"::text
      AND NOT (a."details"::jsonb ?| ARRAY['token','tokenHash','boundEmail','email'])
  ) THEN
    RAISE EXCEPTION 'HR invitation audit guard: matching transactional audit row is required' USING ERRCODE='check_violation';
  END IF;
  RETURN NULL;
END $$;

-- PUBLIC revocations are unconditional. Supabase and runtime roles are optional in local PostgreSQL,
-- so revoke from each only when that role exists (same pattern as earlier schema migrations).
REVOKE ALL ON FUNCTION public.awfishub_hr_invite_issue_guard(),
  public.awfishub_account_link_token_immutable_guard(),
  public.awfishub_hr_invite_audit_guard() FROM PUBLIC;
DO $$
DECLARE grantee text;
BEGIN
  FOREACH grantee IN ARRAY ARRAY['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = grantee);
    EXECUTE pg_catalog.format(
      'REVOKE ALL ON FUNCTION public.awfishub_hr_invite_issue_guard(), public.awfishub_account_link_token_immutable_guard(), public.awfishub_hr_invite_audit_guard() FROM %I',
      grantee);
  END LOOP;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid='public."AccountLinkToken"'::regclass AND tgname='AccountLinkToken_hr_invite_audit' AND NOT tgisinternal) THEN
    EXECUTE 'CREATE CONSTRAINT TRIGGER "AccountLinkToken_hr_invite_audit" AFTER INSERT ON public."AccountLinkToken" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.awfishub_hr_invite_audit_guard()';
  END IF;
END $$;

DO $$
DECLARE admin_id uuid; hr_id uuid; founder_id uuid; actual text[];
BEGIN
  SELECT "id" INTO STRICT admin_id FROM public."Role" WHERE "code"='ADMIN';
  SELECT "id" INTO STRICT hr_id FROM public."Role" WHERE "code"='HR';
  SELECT "id" INTO STRICT founder_id FROM public."Role" WHERE "code"='FOUNDER';
  SELECT array_agg(p."code"||':'||rp."scope" ORDER BY p."code" COLLATE "C") INTO actual
    FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE rp."roleId"=admin_id;
  IF actual IS DISTINCT FROM ARRAY['departments.catalogue.view:ORG','employees.view:ORG','rbac.department_grants.manage:ORG','rbac.roles.assign:ORG','rbac.view:ORG']::text[] THEN
    RAISE EXCEPTION 'HR invitation self-check: ADMIN catalogue changed';
  END IF;
  IF (SELECT count(*) FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE rp."roleId"=hr_id AND p."code"='employees.invite' AND rp."scope"='ORG') <> 1
     OR EXISTS (SELECT 1 FROM public."RolePermission" rp JOIN public."Permission" p ON p."id"=rp."permissionId" WHERE rp."roleId"=hr_id AND p."code" IN ('accounts.link.manage','rbac.roles.assign','rbac.grants.manage')) THEN
    RAISE EXCEPTION 'HR invitation self-check: HR must hold only employees.invite:ORG for account invitations';
  END IF;
  IF NOT (SELECT "isSensitive" FROM public."Permission" WHERE "id"=(SELECT "id" FROM public."Permission" WHERE "code"='employees.invite'))
     OR NOT EXISTS (SELECT 1 FROM public."RolePermission" rp WHERE rp."roleId"=founder_id AND rp."permissionId"=(SELECT "id" FROM public."Permission" WHERE "code"='employees.invite') AND rp."scope"='ORG') THEN
    RAISE EXCEPTION 'HR invitation self-check: sensitive Founder coverage missing';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."RolePermission" a JOIN public."Permission" p ON p."id"=a."permissionId" AND p."isSensitive"
    WHERE a."roleId"=admin_id AND NOT EXISTS (
      SELECT 1 FROM public."RolePermission" f WHERE f."roleId"=founder_id AND f."permissionId"=p."id" AND f."scope"='ORG')
  ) THEN RAISE EXCEPTION 'HR invitation self-check: existing sensitive ADMIN coverage changed'; END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles r
    WHERE r.rolname IN ('anon', 'authenticated')
      AND pg_catalog.has_table_privilege(r.oid, 'public."AccountLinkToken"'::regclass, 'INSERT')
  ) THEN
    RAISE EXCEPTION 'HR invitation self-check: public database insertion must remain revoked';
  END IF;
END $$;

COMMIT;
