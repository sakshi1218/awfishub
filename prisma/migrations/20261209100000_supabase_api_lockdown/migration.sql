-- Phase 8.3 G3-A: Supabase Data API lockdown (service_role included).
--
-- Earlier migrations revoke only from anon and authenticated, and the H1 self-check does not cover
-- service_role, which has BYPASSRLS on Supabase: any privilege it holds is full access through the
-- Data API. This migration revokes every privilege of anon, authenticated and service_role on all
-- relations and functions in schema public owned by the migration owner (the 40 application tables,
-- _prisma_migrations, and the rbac_* and h3_* functions), removes the owner's default privileges for
-- those roles, and then verifies EFFECTIVE privileges (has_*_privilege: PUBLIC and role memberships
-- included), not only ACL entries.
--
-- A role that does not exist (local PostgreSQL) is skipped. Nothing is granted to anyone. RLS,
-- policies, triggers, the runtime grants of H1/H3 and application-level RBAC are unchanged; the
-- final check proves the runtime matrix is intact. Any failed check rolls the migration back.
-- Not here: schema USAGE (public is owned by pg_database_owner on Supabase, not by this owner).

-- ===== 1. Preconditions =====
DO $$
DECLARE
  owner_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user);
  n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app' AND NOT rolcanlogin) THEN
    RAISE EXCEPTION 'lockdown: the NOLOGIN group role awfishub_app must exist (H1)';
  END IF;
  IF pg_catalog.to_regprocedure('public.h3_refuse_employee_delete()') IS NULL THEN
    RAISE EXCEPTION 'lockdown: H3 must be applied first';
  END IF;
  SELECT count(*) INTO n FROM pg_catalog.pg_class c
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relowner = owner_oid
    AND c.relname <> '_prisma_migrations';
  IF n <> 40 THEN
    RAISE EXCEPTION 'lockdown: the migration owner must own the 40 application tables (found %)', n;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c
             WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
               AND c.relowner <> owner_oid) THEN
    RAISE EXCEPTION 'lockdown: schema public holds a relation not owned by the migration owner';
  END IF;
END $$;

-- ===== 2. Revoke (each existing Data API role independently) =====
DO $$
DECLARE
  owner_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user);
  api text;
  rel record;
  fn record;
BEGIN
  FOREACH api IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = api);
    FOR rel IN SELECT c.relname FROM pg_catalog.pg_class c
               WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
                 AND c.relowner = owner_oid LOOP
      EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public.%I FROM %I', rel.relname, api);
    END LOOP;
    FOR fn IN SELECT p.oid::regprocedure AS sig FROM pg_catalog.pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND p.proowner = owner_oid LOOP
      EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION %s FROM %I', fn.sig, api);
    END LOOP;
    -- Future objects of this owner: global and in schema public.
    EXECUTE pg_catalog.format('ALTER DEFAULT PRIVILEGES REVOKE ALL ON TABLES FROM %I', api);
    EXECUTE pg_catalog.format('ALTER DEFAULT PRIVILEGES REVOKE ALL ON SEQUENCES FROM %I', api);
    EXECUTE pg_catalog.format('ALTER DEFAULT PRIVILEGES REVOKE ALL ON FUNCTIONS FROM %I', api);
    EXECUTE pg_catalog.format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', api);
    EXECUTE pg_catalog.format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', api);
    EXECUTE pg_catalog.format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', api);
  END LOOP;
END $$;

-- ===== 3. Self-check: effective privileges =====
DO $$
DECLARE
  owner_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user);
  app_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app');
  privs text[] := ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
  api record;
  rel record;
  p text;
  bad text;
BEGIN
  IF pg_catalog.current_setting('server_version_num')::integer >= 170000 THEN
    privs := pg_catalog.array_append(privs, 'MAINTAIN');
  END IF;

  FOR api IN SELECT oid, rolname FROM pg_catalog.pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
    -- (a) no privilege of any kind on any public relation, table or column level, however obtained
    FOR rel IN SELECT c.oid, c.relname, c.relkind FROM pg_catalog.pg_class c
               WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f') LOOP
      FOREACH p IN ARRAY privs LOOP
        IF pg_catalog.has_table_privilege(api.oid, rel.oid, p) THEN
          RAISE EXCEPTION 'lockdown self-check: % still has % on public.%', api.rolname, p, rel.relname;
        END IF;
      END LOOP;
      IF pg_catalog.has_any_column_privilege(api.oid, rel.oid, 'SELECT')
         OR pg_catalog.has_any_column_privilege(api.oid, rel.oid, 'INSERT')
         OR pg_catalog.has_any_column_privilege(api.oid, rel.oid, 'UPDATE') THEN
        RAISE EXCEPTION 'lockdown self-check: % has a column privilege on public.%', api.rolname, rel.relname;
      END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c
               WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S'
                 AND (pg_catalog.has_sequence_privilege(api.oid, c.oid, 'USAGE')
                      OR pg_catalog.has_sequence_privilege(api.oid, c.oid, 'SELECT')
                      OR pg_catalog.has_sequence_privilege(api.oid, c.oid, 'UPDATE'))) THEN
      RAISE EXCEPTION 'lockdown self-check: % has a sequence privilege in public', api.rolname;
    END IF;
    -- (b) no EXECUTE on any function of the owner in public
    SELECT string_agg(p2.proname, ', ') INTO bad FROM pg_catalog.pg_proc p2
    WHERE p2.pronamespace = 'public'::regnamespace AND p2.proowner = owner_oid
      AND pg_catalog.has_function_privilege(api.oid, p2.oid, 'EXECUTE');
    IF bad IS NOT NULL THEN
      RAISE EXCEPTION 'lockdown self-check: % may execute %', api.rolname, bad;
    END IF;
    -- (c) no default privilege of the owner names this role
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_default_acl d, LATERAL pg_catalog.aclexplode(d.defaclacl) a
               WHERE d.defaclrole = owner_oid AND a.grantee = api.oid) THEN
      RAISE EXCEPTION 'lockdown self-check: a default privilege of the owner grants to %', api.rolname;
    END IF;
  END LOOP;

  -- (d) no PUBLIC ACL entry on any public relation or owner function
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c, LATERAL pg_catalog.aclexplode(c.relacl) a
             WHERE c.relnamespace = 'public'::regnamespace AND a.grantee = 0)
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p2, LATERAL pg_catalog.aclexplode(p2.proacl) a
                WHERE p2.pronamespace = 'public'::regnamespace AND p2.proowner = owner_oid AND a.grantee = 0) THEN
    RAISE EXCEPTION 'lockdown self-check: PUBLIC holds a privilege in schema public';
  END IF;

  -- (e) the runtime matrix is intact (representative H1/H3 rows)
  IF NOT (pg_catalog.has_table_privilege(app_oid, 'public."Employee"', 'SELECT')
          AND pg_catalog.has_table_privilege(app_oid, 'public."Employee"', 'UPDATE')
          AND NOT pg_catalog.has_table_privilege(app_oid, 'public."Employee"', 'DELETE')
          AND pg_catalog.has_table_privilege(app_oid, 'public."AuditLog"', 'INSERT')
          AND NOT pg_catalog.has_table_privilege(app_oid, 'public."AuditLog"', 'UPDATE')
          AND pg_catalog.has_table_privilege(app_oid, 'public."EmployeeRole"', 'INSERT')
          AND NOT pg_catalog.has_table_privilege(app_oid, 'public."Role"', 'INSERT')
          AND pg_catalog.has_function_privilege(app_oid, 'public.rbac_is_founder(uuid)', 'EXECUTE')) THEN
    RAISE EXCEPTION 'lockdown self-check: the awfishub_app privileges differ from H1/H3';
  END IF;
  IF pg_catalog.to_regclass('public._prisma_migrations') IS NOT NULL
     AND pg_catalog.has_table_privilege(app_oid, 'public._prisma_migrations', 'SELECT') THEN
    RAISE EXCEPTION 'lockdown self-check: awfishub_app must not read _prisma_migrations';
  END IF;
END $$;
