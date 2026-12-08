-- Phase 8.3 G5: database environment marker and demo-identity guard.
--
-- Demo identities (employee code DEMO-* AND email *@awfishub.test, always together) may exist, be
-- linked, and receive roles, grants or link tokens ONLY while the database itself is marked as a
-- development environment. They never receive TDS access or TDS credentials, anywhere.
--
-- The marker is one row in public."DeploymentEnvironment" (id is always 1, so at most one row). This
-- migration creates the table EMPTY: an absent, non-development or malformed marker means "not
-- development" (fail closed). Only the migration owner can write it (a separately approved operator
-- step); the runtime group awfishub_app may only read it. It is never derived from NODE_ENV or any
-- environment variable.
--
-- Additive only. rbac_assert_eligible, the isDemo rules, identity verification, the protected
-- FOUNDER rules, the H3 protections and the append-only audit are unchanged: the new triggers add
-- refusals and never allow anything that was refused before. New functions are named awfishub_* so
-- the rbac_* set stays exactly 19. All SECURITY INVOKER with a pinned search_path; no PUBLIC EXECUTE.
-- Every check failure rolls the whole migration back.

-- ===== 1. Preconditions =====
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app' AND NOT rolcanlogin) THEN
    RAISE EXCEPTION 'g5: the NOLOGIN group role awfishub_app must exist';
  END IF;
  IF pg_catalog.to_regprocedure('public.h3_employee_identity_guard()') IS NULL
     OR pg_catalog.to_regprocedure('public.rbac_fail(text)') IS NULL THEN
    RAISE EXCEPTION 'g5: H1-H3 must be applied first';
  END IF;
  IF pg_catalog.to_regclass('public."DeploymentEnvironment"') IS NOT NULL THEN
    RAISE EXCEPTION 'g5: DeploymentEnvironment already exists';
  END IF;
  -- No demo identity may exist yet: the marker starts absent, so it would already be out of place.
  IF EXISTS (SELECT 1 FROM public."Employee" e
             WHERE pg_catalog.upper(e."employeeId") LIKE 'DEMO-%' OR pg_catalog.lower(e."email") LIKE '%@awfishub.test') THEN
    RAISE EXCEPTION 'g5: an employee already carries a demo identity marker; refusing';
  END IF;
END $$;

-- ===== 2. Marker table (matches the DeploymentEnvironment model in schema.prisma) =====
CREATE TABLE "DeploymentEnvironment" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "environment" TEXT NOT NULL,
    "projectRef" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeploymentEnvironment_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "DeploymentEnvironment" ADD CONSTRAINT "DeploymentEnvironment_single_row_check" CHECK ("id" = 1);
ALTER TABLE "DeploymentEnvironment" ADD CONSTRAINT "DeploymentEnvironment_environment_check"
  CHECK ("environment" IN ('development', 'production'));
-- A Supabase project ref (20 lower-case letters/digits) or an explicit local name (local-...).
ALTER TABLE "DeploymentEnvironment" ADD CONSTRAINT "DeploymentEnvironment_project_ref_check"
  CHECK ("projectRef" ~ '^([a-z0-9]{20}|local-[a-z0-9-]{1,40})$');

ALTER TABLE public."DeploymentEnvironment" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."DeploymentEnvironment" FROM PUBLIC;
GRANT SELECT ON TABLE public."DeploymentEnvironment" TO awfishub_app;
CREATE POLICY awfishub_app_select ON public."DeploymentEnvironment" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);

-- ===== 3. Functions =====
-- TRUE only for exactly one well-formed row marked development. Anything else (no row, production) is FALSE.
CREATE FUNCTION public.awfishub_is_development() RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce((SELECT count(*) = 1
                          AND bool_and(d."environment" = 'development'
                                       AND d."projectRef" ~ '^([a-z0-9]{20}|local-[a-z0-9-]{1,40})$')
                   FROM public."DeploymentEnvironment" d), false)
$$;

-- TRUE when either demo marker is present (a consistent demo identity, or a malformed mixed one).
CREATE FUNCTION public.awfishub_is_demo_employee(p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public."Employee" e
                 WHERE e."id" = p_employee
                   AND (upper(e."employeeId") LIKE 'DEMO-%' OR lower(e."email") LIKE '%@awfishub.test'))
$$;

-- Employee: both markers together; demo rows are created, re-marked, linked, activated or verified only in development.
-- Deactivating or unlinking a demo row is always allowed (so it can be retired anywhere).
CREATE FUNCTION public.awfishub_demo_identity_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  has_code boolean := upper(NEW."employeeId") LIKE 'DEMO-%';
  has_mail boolean := lower(NEW."email") LIKE '%@awfishub.test';
BEGIN
  IF has_code IS DISTINCT FROM has_mail THEN
    PERFORM rbac_fail('a demo identity needs both a DEMO- employee code and an @awfishub.test email');
  END IF;
  IF has_code AND (TG_OP = 'INSERT'
                   OR NEW."employeeId" IS DISTINCT FROM OLD."employeeId"
                   OR NEW."email" IS DISTINCT FROM OLD."email"
                   OR (NEW."authUserId" IS NOT NULL AND NEW."authUserId" IS DISTINCT FROM OLD."authUserId")
                   OR (NEW."status" = 'ACTIVE' AND OLD."status" IS DISTINCT FROM 'ACTIVE')
                   OR (NEW."identityVerifiedAt" IS NOT NULL AND OLD."identityVerifiedAt" IS NULL)) THEN
    IF NOT awfishub_is_development() THEN
      PERFORM rbac_fail('demo identities exist only in the marked development environment');
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Roles, grants and link tokens: refused when the target or the acting employee (column names in TG_ARGV)
-- is a demo identity and the database is not marked development.
CREATE FUNCTION public.awfishub_demo_grant_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  rec jsonb := to_jsonb(NEW);
  col text;
  who uuid;
BEGIN
  FOREACH col IN ARRAY TG_ARGV LOOP
    who := (rec ->> col)::uuid;
    IF who IS NOT NULL AND awfishub_is_demo_employee(who) AND NOT awfishub_is_development() THEN
      PERFORM rbac_fail(format('%s: demo identities receive roles, grants and links only in the marked development environment', TG_TABLE_NAME));
    END IF;
  END LOOP;
  RETURN NEW;
END $$;

-- TDS: a demo identity never receives TDS access or a TDS credential, in any environment.
CREATE FUNCTION public.awfishub_demo_tds_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF awfishub_is_demo_employee(NEW."employeeId") THEN
    PERFORM rbac_fail(format('%s: demo identities never receive TDS access or credentials', TG_TABLE_NAME));
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.awfishub_is_development(), public.awfishub_is_demo_employee(uuid),
  public.awfishub_demo_identity_guard(), public.awfishub_demo_grant_guard(), public.awfishub_demo_tds_guard() FROM PUBLIC;
-- Helpers the runtime calls (directly, and through the triggers it fires). Trigger functions need no EXECUTE.
GRANT EXECUTE ON FUNCTION public.awfishub_is_development(), public.awfishub_is_demo_employee(uuid) TO awfishub_app;

-- ===== 4. Triggers =====
CREATE TRIGGER "Employee_demo_identity_guard"
  BEFORE INSERT OR UPDATE ON public."Employee"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_demo_identity_guard();
CREATE TRIGGER "EmployeeRole_demo_guard"
  BEFORE INSERT ON public."EmployeeRole"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_demo_grant_guard('employeeId', 'assignedById');
CREATE TRIGGER "EmployeePermissionGrant_demo_guard"
  BEFORE INSERT ON public."EmployeePermissionGrant"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_demo_grant_guard('employeeId', 'grantedById');
CREATE TRIGGER "EmployeeBundleGrant_demo_guard"
  BEFORE INSERT ON public."EmployeeBundleGrant"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_demo_grant_guard('employeeId', 'grantedById');
CREATE TRIGGER "DepartmentAccessGrant_demo_guard"
  BEFORE INSERT ON public."DepartmentAccessGrant"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_demo_grant_guard('employeeId', 'grantedById');
CREATE TRIGGER "AccountLinkToken_demo_guard"
  BEFORE INSERT ON public."AccountLinkToken"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_demo_grant_guard('employeeId', 'issuedById');
CREATE TRIGGER "TdsAccess_demo_guard"
  BEFORE INSERT OR UPDATE ON public."TdsAccess"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_demo_tds_guard();
CREATE TRIGGER "TdsCredential_demo_guard"
  BEFORE INSERT OR UPDATE ON public."TdsCredential"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_demo_tds_guard();

-- ===== 5. Supabase Data API roles: nothing on the new objects (skipped where the roles do not exist) =====
DO $$
DECLARE
  api text;
BEGIN
  FOREACH api IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = api);
    EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public."DeploymentEnvironment" FROM %I', api);
    EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION public.awfishub_is_development(), public.awfishub_is_demo_employee(uuid), '
                              'public.awfishub_demo_identity_guard(), public.awfishub_demo_grant_guard(), public.awfishub_demo_tds_guard() FROM %I', api);
  END LOOP;
END $$;

-- ===== 6. Self-check =====
DO $$
DECLARE
  owner_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user);
  app_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app');
  marker regclass := 'public."DeploymentEnvironment"'::regclass;
  p text;
  bad text;
  n integer;
BEGIN
  -- the marker starts absent: not development
  IF EXISTS (SELECT 1 FROM public."DeploymentEnvironment") OR public.awfishub_is_development() THEN
    RAISE EXCEPTION 'g5 self-check: the marker must start absent';
  END IF;
  -- runtime: read-only on the marker
  IF NOT pg_catalog.has_table_privilege(app_oid, marker, 'SELECT') THEN
    RAISE EXCEPTION 'g5 self-check: awfishub_app must read the marker';
  END IF;
  FOREACH p IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
    IF pg_catalog.has_table_privilege(app_oid, marker, p) THEN
      RAISE EXCEPTION 'g5 self-check: awfishub_app must not hold % on the marker', p;
    END IF;
  END LOOP;
  -- Data API roles and PUBLIC: nothing on the marker or the new functions
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles r
             WHERE r.rolname IN ('anon', 'authenticated', 'service_role')
               AND (pg_catalog.has_table_privilege(r.oid, marker, 'SELECT') OR pg_catalog.has_table_privilege(r.oid, marker, 'INSERT')
                    OR pg_catalog.has_table_privilege(r.oid, marker, 'UPDATE') OR pg_catalog.has_table_privilege(r.oid, marker, 'DELETE')
                    OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc f WHERE f.pronamespace = 'public'::regnamespace
                               AND f.proname LIKE 'awfishub\_%' AND pg_catalog.has_function_privilege(r.oid, f.oid, 'EXECUTE')))) THEN
    RAISE EXCEPTION 'g5 self-check: a Data API role can reach the marker or a guard function';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c, LATERAL pg_catalog.aclexplode(c.relacl) a WHERE c.oid = marker AND a.grantee = 0) THEN
    RAISE EXCEPTION 'g5 self-check: PUBLIC holds a privilege on the marker';
  END IF;
  -- functions: owner, invoker, pinned search_path, no PUBLIC EXECUTE; runtime EXECUTE exactly on the two helpers
  SELECT string_agg(f.proname, ', ') INTO bad FROM pg_catalog.pg_proc f
  WHERE f.pronamespace = 'public'::regnamespace
    AND f.proname IN ('awfishub_is_development', 'awfishub_is_demo_employee', 'awfishub_demo_identity_guard', 'awfishub_demo_grant_guard', 'awfishub_demo_tds_guard')
    AND (f.proowner <> owner_oid OR f.prosecdef OR f.proacl IS NULL
         OR f.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp']
         OR EXISTS (SELECT 1 FROM pg_catalog.aclexplode(f.proacl) a WHERE a.grantee = 0)
         OR pg_catalog.has_function_privilege(app_oid, f.oid, 'EXECUTE') IS DISTINCT FROM (f.proname IN ('awfishub_is_development', 'awfishub_is_demo_employee')));
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'g5 self-check: function security differs: %', bad;
  END IF;
  -- triggers: all eight present and enabled
  SELECT count(*) INTO n FROM pg_catalog.pg_trigger t
  WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND t.tgname IN (
    'Employee_demo_identity_guard', 'EmployeeRole_demo_guard', 'EmployeePermissionGrant_demo_guard', 'EmployeeBundleGrant_demo_guard',
    'DepartmentAccessGrant_demo_guard', 'AccountLinkToken_demo_guard', 'TdsAccess_demo_guard', 'TdsCredential_demo_guard');
  IF n <> 8 THEN
    RAISE EXCEPTION 'g5 self-check: expected 8 demo guard triggers (found %)', n;
  END IF;
  -- unchanged: the 19 rbac_* functions; the marker table is owned by the owner with RLS enabled, not forced
  IF (SELECT count(*) FROM pg_catalog.pg_proc f WHERE f.pronamespace = 'public'::regnamespace AND f.proname LIKE 'rbac\_%') <> 19 THEN
    RAISE EXCEPTION 'g5 self-check: the rbac_* function set changed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid = marker AND c.relowner = owner_oid AND c.relrowsecurity AND NOT c.relforcerowsecurity) THEN
    RAISE EXCEPTION 'g5 self-check: marker ownership or RLS differs';
  END IF;
END $$;
