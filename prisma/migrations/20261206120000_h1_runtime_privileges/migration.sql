-- Milestone 7B-H1: runtime privilege hardening (approved decisions D1-D15; docs/database/RBAC.md section 12).
--
-- Separates the migration owner (the role running this file; it owns every table and function) from
-- the runtime group role awfishub_app (privileges only, owns nothing). Additive: no table, column,
-- index, constraint or trigger is changed, and schema.prisma is unaffected (grants, policies and
-- function settings are invisible to `prisma migrate diff`).
--
-- Fail-closed: the roles awfishub_app, awfishub_rbac_system and awfishub_operator must already exist
-- (reviewed bootstrap, scripts/db/rbac-test-roles.sql); this migration never creates or alters a role.
-- The final self-check re-reads the catalogues and raises on any mismatch, so the whole migration
-- (one transaction) rolls back.
--
-- Not here (database-wide, environment-specific): REVOKE TEMPORARY ON DATABASE ... FROM PUBLIC is in
-- scripts/db/h1-revoke-public-temp.sql (D6). No database-level grant to any awfishub_* role (D5).
--
-- Every later migration that creates a table or function must grant awfishub_app explicitly and
-- create the matching policies: no default privilege grants anything to awfishub_app (D10).

-- ===== 1. Preconditions =====
DO $$
DECLARE
  owner_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user);
  g text;
  r record;
  n integer;
  app_tables text[] := ARRAY[
    'Department', 'Employee', 'TdsCredential', 'TdsSession', 'TdsAccess', 'TdsFiling', 'TdsStatusHistory',
    'TdsAssignmentHistory', 'ReportingHistory', 'Task', 'TaskAttachment', 'TaskComment', 'DailyReport', 'Meeting',
    'MeetingParticipant', 'MeetingActionItem', 'College', 'CollegeContact', 'CollegeVisit', 'FDPSession',
    'CollegeAgreement', 'SalesLead', 'SalesFollowup', 'SalesTarget', 'Attendance', 'LeaveRequest', 'Notification',
    'AccountLinkToken',
    'Role', 'Permission', 'RolePermission', 'PermissionBundle', 'BundlePermission',
    'EmployeeRole', 'EmployeePermissionGrant', 'EmployeeBundleGrant', 'DepartmentAccessGrant', 'LeaveApproval',
    'AttendanceCorrectionRequest',
    'AuditLog'];
  rbac_functions text[] := ARRAY[
    'public.rbac_fail(text)',
    'public.rbac_is_active(timestamp with time zone,timestamp with time zone,timestamp with time zone)',
    'public.rbac_holds(uuid,uuid)',
    'public.rbac_holds_code(uuid,text)',
    'public.rbac_is_founder(uuid)',
    'public.rbac_assert_eligible(uuid,text)',
    'public.rbac_assert_founder_target(uuid,uuid)',
    'public.rbac_revoke_only(jsonb,jsonb)',
    'public.rbac_catalog_guard()',
    'public.rbac_refuse_delete()',
    'public.rbac_employee_role_guard()',
    'public.rbac_permission_grant_guard()',
    'public.rbac_bundle_grant_guard()',
    'public.rbac_department_grant_guard()',
    'public.rbac_employee_guard()',
    'public.rbac_leave_approval_guard()',
    'public.rbac_append_only_update()',
    'public.rbac_leave_request_guard()',
    'public.rbac_attendance_correction_guard()'];
BEGIN
  -- Group roles: present, NOLOGIN, no dangerous attribute. Never created or altered here.
  FOREACH g IN ARRAY ARRAY['awfishub_app', 'awfishub_rbac_system', 'awfishub_operator'] LOOP
    SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
      INTO r FROM pg_catalog.pg_roles WHERE rolname = g;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'h1: required role % does not exist; provision it with the reviewed bootstrap first', g;
    END IF;
    IF r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls THEN
      RAISE EXCEPTION 'h1: role % must be NOLOGIN without SUPERUSER, CREATEDB, CREATEROLE, REPLICATION or BYPASSRLS', g;
    END IF;
  END LOOP;

  -- No path between the migration owner and the runtime or operator roles, in either direction.
  -- (A superuser passes every pg_has_role check, so this also refuses to run as a superuser.)
  IF pg_catalog.pg_has_role(current_user, 'awfishub_app', 'MEMBER')
     OR pg_catalog.pg_has_role(current_user, 'awfishub_operator', 'MEMBER')
     OR pg_catalog.pg_has_role('awfishub_app', current_user, 'MEMBER')
     OR pg_catalog.pg_has_role('awfishub_operator', current_user, 'MEMBER')
     OR pg_catalog.pg_has_role('awfishub_rbac_system', current_user, 'MEMBER')
     OR pg_catalog.pg_has_role('awfishub_app', 'awfishub_rbac_system', 'MEMBER')
     OR pg_catalog.pg_has_role('awfishub_app', 'awfishub_operator', 'MEMBER') THEN
    RAISE EXCEPTION 'h1: unexpected role membership between the migration owner, awfishub_app, awfishub_operator and awfishub_rbac_system';
  END IF;

  -- The owner owns exactly the 40 application tables; public holds no other ordinary table except
  -- Prisma's _prisma_migrations (also owned by the owner when present).
  SELECT count(*) INTO n FROM pg_catalog.pg_class c
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname = ANY (app_tables) AND c.relowner = owner_oid;
  IF n <> 40 THEN
    RAISE EXCEPTION 'h1: the migration owner must own all 40 application tables (found %)', n;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c
             WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
               AND NOT (c.relname = ANY (app_tables)) AND c.relname <> '_prisma_migrations') THEN
    RAISE EXCEPTION 'h1: unexpected relation in schema public';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c
             WHERE c.relnamespace = 'public'::regnamespace AND c.relname = '_prisma_migrations'
               AND (c.relkind <> 'r' OR c.relowner <> owner_oid)) THEN
    RAISE EXCEPTION 'h1: _prisma_migrations must be a table owned by the migration owner';
  END IF;

  -- RLS already enabled (and not forced) on every application table; no policy exists yet.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c
             WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY (app_tables)
               AND (NOT c.relrowsecurity OR c.relforcerowsecurity)) THEN
    RAISE EXCEPTION 'h1: row level security must be enabled and not forced on every application table';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid = p.polrelid
             WHERE c.relnamespace = 'public'::regnamespace) THEN
    RAISE EXCEPTION 'h1: schema public already has row level security policies';
  END IF;

  -- Exactly the 19 RBAC functions, all owned by the owner, none SECURITY DEFINER.
  FOREACH g IN ARRAY rbac_functions LOOP
    IF pg_catalog.to_regprocedure(g) IS NULL THEN
      RAISE EXCEPTION 'h1: function % does not exist', g;
    END IF;
  END LOOP;
  SELECT count(*) INTO n FROM pg_catalog.pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'rbac\_%';
  IF n <> 19 THEN
    RAISE EXCEPTION 'h1: expected exactly 19 rbac_* functions in public (found %)', n;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p
             WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'rbac\_%'
               AND (p.proowner <> owner_oid OR p.prosecdef)) THEN
    RAISE EXCEPTION 'h1: every rbac_* function must be owned by the migration owner and be SECURITY INVOKER';
  END IF;

  -- The runtime, operator and system roles own nothing in this database.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relowner IN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN ('awfishub_app', 'awfishub_operator', 'awfishub_rbac_system')))
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE proowner IN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN ('awfishub_app', 'awfishub_operator', 'awfishub_rbac_system')))
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspowner IN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN ('awfishub_app', 'awfishub_operator', 'awfishub_rbac_system')))
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_type WHERE typowner IN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN ('awfishub_app', 'awfishub_operator', 'awfishub_rbac_system')))
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_default_acl WHERE defaclrole IN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN ('awfishub_app', 'awfishub_operator', 'awfishub_rbac_system'))) THEN
    RAISE EXCEPTION 'h1: awfishub_app, awfishub_operator and awfishub_rbac_system must own nothing in this database';
  END IF;
END $$;

-- ===== 2. Catalogue guard (D8): the setting AND ownership of the table =====
-- CREATE OR REPLACE replaces every attribute, so the pinned search_path is part of this definition.
-- The owner and ACL of the function are kept. The error text is unchanged.
CREATE OR REPLACE FUNCTION public.rbac_catalog_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  table_owner oid;
BEGIN
  SELECT c.relowner INTO table_owner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID;
  IF coalesce(current_setting('awfishub.rbac_catalog_change', true), '') <> 'on'
     OR table_owner IS NULL
     OR NOT pg_catalog.pg_has_role(current_user, table_owner, 'USAGE') THEN
    PERFORM rbac_fail(format('%s is changed only by reviewed migrations', TG_TABLE_NAME));
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

-- ===== 3. Pin search_path on the other 18 functions (pg_temp last: no temporary-table shadowing) =====
ALTER FUNCTION public.rbac_fail(text) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_is_active(timestamp with time zone, timestamp with time zone, timestamp with time zone) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_holds(uuid, uuid) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_holds_code(uuid, text) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_is_founder(uuid) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_assert_eligible(uuid, text) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_assert_founder_target(uuid, uuid) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_revoke_only(jsonb, jsonb) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_refuse_delete() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_employee_role_guard() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_permission_grant_guard() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_bundle_grant_guard() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_department_grant_guard() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_employee_guard() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_leave_approval_guard() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_append_only_update() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_leave_request_guard() SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.rbac_attendance_correction_guard() SET search_path = pg_catalog, public, pg_temp;

-- ===== 4. No PUBLIC EXECUTE on any of the 19 functions (D9) =====
REVOKE ALL ON FUNCTION
  public.rbac_fail(text),
  public.rbac_is_active(timestamp with time zone, timestamp with time zone, timestamp with time zone),
  public.rbac_holds(uuid, uuid),
  public.rbac_holds_code(uuid, text),
  public.rbac_is_founder(uuid),
  public.rbac_assert_eligible(uuid, text),
  public.rbac_assert_founder_target(uuid, uuid),
  public.rbac_revoke_only(jsonb, jsonb),
  public.rbac_catalog_guard(),
  public.rbac_refuse_delete(),
  public.rbac_employee_role_guard(),
  public.rbac_permission_grant_guard(),
  public.rbac_bundle_grant_guard(),
  public.rbac_department_grant_guard(),
  public.rbac_employee_guard(),
  public.rbac_leave_approval_guard(),
  public.rbac_append_only_update(),
  public.rbac_leave_request_guard(),
  public.rbac_attendance_correction_guard()
FROM PUBLIC;

-- ===== 5. EXECUTE on the 8 helpers only (trigger functions need no EXECUTE to fire) =====
GRANT EXECUTE ON FUNCTION
  public.rbac_fail(text),
  public.rbac_is_active(timestamp with time zone, timestamp with time zone, timestamp with time zone),
  public.rbac_holds(uuid, uuid),
  public.rbac_holds_code(uuid, text),
  public.rbac_is_founder(uuid),
  public.rbac_assert_eligible(uuid, text),
  public.rbac_assert_founder_target(uuid, uuid),
  public.rbac_revoke_only(jsonb, jsonb)
TO awfishub_app;

-- ===== 6-7. Schema public: no CREATE for PUBLIC; USAGE for the runtime =====
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO awfishub_app;

-- ===== 8. Table privileges (D2, D3, D4) =====
-- Business (27): SELECT, INSERT, UPDATE, DELETE.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public."Department", public."Employee", public."TdsCredential", public."TdsSession", public."TdsAccess",
  public."TdsFiling", public."TdsStatusHistory", public."TdsAssignmentHistory", public."ReportingHistory",
  public."Task", public."TaskAttachment", public."TaskComment", public."DailyReport", public."Meeting",
  public."MeetingParticipant", public."MeetingActionItem", public."College", public."CollegeContact",
  public."CollegeVisit", public."FDPSession", public."CollegeAgreement", public."SalesLead",
  public."SalesFollowup", public."SalesTarget", public."Attendance", public."LeaveRequest", public."Notification"
TO awfishub_app;
-- Account-link tokens: no DELETE.
GRANT SELECT, INSERT, UPDATE ON TABLE public."AccountLinkToken" TO awfishub_app;
-- RBAC catalogue: read-only.
GRANT SELECT ON TABLE
  public."Role", public."Permission", public."RolePermission", public."PermissionBundle", public."BundlePermission"
TO awfishub_app;
-- History (6): no DELETE (UPDATE on LeaveApproval is still refused by its trigger).
GRANT SELECT, INSERT, UPDATE ON TABLE
  public."EmployeeRole", public."EmployeePermissionGrant", public."EmployeeBundleGrant",
  public."DepartmentAccessGrant", public."LeaveApproval", public."AttendanceCorrectionRequest"
TO awfishub_app;
-- Audit: append and read only.
GRANT SELECT, INSERT ON TABLE public."AuditLog" TO awfishub_app;

-- ===== 9. Row level security policies (D1): 55, all TO awfishub_app, per command =====
-- RLS here is a role-level boundary (which database roles can reach rows at all), not employee,
-- department or tenant isolation: row-level authorization stays in the API/RBAC layer.
-- Business (27 x FOR ALL; the grants above leave out TRUNCATE etc.)
CREATE POLICY awfishub_app_all ON public."Department" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."Employee" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."TdsCredential" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."TdsSession" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."TdsAccess" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."TdsFiling" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."TdsStatusHistory" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."TdsAssignmentHistory" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."ReportingHistory" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."Task" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."TaskAttachment" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."TaskComment" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."DailyReport" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."Meeting" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."MeetingParticipant" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."MeetingActionItem" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."College" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."CollegeContact" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."CollegeVisit" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."FDPSession" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."CollegeAgreement" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."SalesLead" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."SalesFollowup" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."SalesTarget" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."Attendance" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."LeaveRequest" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."Notification" AS PERMISSIVE FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
-- AccountLinkToken (3)
CREATE POLICY awfishub_app_select ON public."AccountLinkToken" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."AccountLinkToken" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_update ON public."AccountLinkToken" AS PERMISSIVE FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);
-- Catalogue (5)
CREATE POLICY awfishub_app_select ON public."Role" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_select ON public."Permission" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_select ON public."RolePermission" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_select ON public."PermissionBundle" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_select ON public."BundlePermission" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
-- History (6 x 3)
CREATE POLICY awfishub_app_select ON public."EmployeeRole" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."EmployeeRole" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_update ON public."EmployeeRole" AS PERMISSIVE FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."EmployeePermissionGrant" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."EmployeePermissionGrant" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_update ON public."EmployeePermissionGrant" AS PERMISSIVE FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."EmployeeBundleGrant" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."EmployeeBundleGrant" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_update ON public."EmployeeBundleGrant" AS PERMISSIVE FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."DepartmentAccessGrant" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."DepartmentAccessGrant" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_update ON public."DepartmentAccessGrant" AS PERMISSIVE FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."LeaveApproval" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."LeaveApproval" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_update ON public."LeaveApproval" AS PERMISSIVE FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."AttendanceCorrectionRequest" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."AttendanceCorrectionRequest" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_update ON public."AttendanceCorrectionRequest" AS PERMISSIVE FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);
-- AuditLog (2)
CREATE POLICY awfishub_app_select ON public."AuditLog" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."AuditLog" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);

-- ===== 10. Prisma metadata: nothing for the runtime (absent in Prisma's shadow database) =====
DO $$
BEGIN
  IF pg_catalog.to_regclass('public._prisma_migrations') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON TABLE public."_prisma_migrations" FROM PUBLIC, awfishub_app, awfishub_operator, awfishub_rbac_system';
  END IF;
END $$;

-- ===== 11. Future functions of the owner: no PUBLIC EXECUTE (D10; no default grant to anyone) =====
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- ===== 12. Self-check of the complete approved matrix (any mismatch rolls the migration back) =====
DO $$
DECLARE
  owner_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user);
  app_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app');
  -- grantees that must hold nothing on the tables and functions: PUBLIC (0), operator, system,
  -- and the Supabase Data API roles where they exist
  closed_oids oid[] := ARRAY[0::oid] || ARRAY(SELECT oid FROM pg_catalog.pg_roles
                       WHERE rolname IN ('awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated'));
  business text[] := ARRAY[
    'Department', 'Employee', 'TdsCredential', 'TdsSession', 'TdsAccess', 'TdsFiling', 'TdsStatusHistory',
    'TdsAssignmentHistory', 'ReportingHistory', 'Task', 'TaskAttachment', 'TaskComment', 'DailyReport', 'Meeting',
    'MeetingParticipant', 'MeetingActionItem', 'College', 'CollegeContact', 'CollegeVisit', 'FDPSession',
    'CollegeAgreement', 'SalesLead', 'SalesFollowup', 'SalesTarget', 'Attendance', 'LeaveRequest', 'Notification'];
  siu text[] := ARRAY['AccountLinkToken', 'EmployeeRole', 'EmployeePermissionGrant', 'EmployeeBundleGrant',
                      'DepartmentAccessGrant', 'LeaveApproval', 'AttendanceCorrectionRequest'];
  catalogue text[] := ARRAY['Role', 'Permission', 'RolePermission', 'PermissionBundle', 'BundlePermission'];
  helpers text[] := ARRAY['rbac_fail', 'rbac_is_active', 'rbac_holds', 'rbac_holds_code', 'rbac_is_founder',
                          'rbac_assert_eligible', 'rbac_assert_founder_target', 'rbac_revoke_only'];
  privs text[] := ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
  t text;
  p text;
  want text[];
  n integer;
  bad text;
BEGIN
  IF pg_catalog.current_setting('server_version_num')::integer >= 170000 THEN
    privs := pg_catalog.array_append(privs, 'MAINTAIN');
  END IF;

  -- (a) exact runtime privileges per table
  FOREACH t IN ARRAY business || siu || catalogue || ARRAY['AuditLog'] LOOP
    want := CASE
      WHEN t = ANY (business) THEN ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']
      WHEN t = ANY (siu) THEN ARRAY['SELECT', 'INSERT', 'UPDATE']
      WHEN t = ANY (catalogue) THEN ARRAY['SELECT']
      ELSE ARRAY['SELECT', 'INSERT'] END;
    FOREACH p IN ARRAY privs LOOP
      IF pg_catalog.has_table_privilege(app_oid, pg_catalog.format('public.%I', t)::regclass, p) IS DISTINCT FROM (p = ANY (want)) THEN
        RAISE EXCEPTION 'h1 self-check: awfishub_app % on % must be %', p, t, (p = ANY (want));
      END IF;
    END LOOP;
  END LOOP;
  IF pg_catalog.to_regclass('public._prisma_migrations') IS NOT NULL THEN
    FOREACH p IN ARRAY privs LOOP
      IF pg_catalog.has_table_privilege(app_oid, 'public._prisma_migrations'::regclass, p) THEN
        RAISE EXCEPTION 'h1 self-check: awfishub_app must have no privilege on _prisma_migrations';
      END IF;
    END LOOP;
  END IF;

  -- (b) no ACL entry on any public table for PUBLIC, operator, system, anon or authenticated; no column ACLs
  SELECT string_agg(c.relname, ', ') INTO bad
  FROM pg_catalog.pg_class c, LATERAL pg_catalog.aclexplode(c.relacl) a
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.grantee = ANY (closed_oids);
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'h1 self-check: unexpected table privileges for PUBLIC or a closed role on %', bad;
  END IF;
  SELECT string_agg(DISTINCT c.relname, ', ') INTO bad
  FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attacl IS NOT NULL;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'h1 self-check: column-level privileges exist on %', bad;
  END IF;

  -- (c) row level security: enabled, not forced, on every public table (40 + _prisma_migrations)
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c
             WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
               AND (NOT c.relrowsecurity OR c.relforcerowsecurity)) THEN
    RAISE EXCEPTION 'h1 self-check: every public table must have row level security enabled and not forced';
  END IF;

  -- (d) exactly the 55 approved policies
  WITH expected(tbl, pol, cmd) AS (
    SELECT b, 'awfishub_app_all'::text, '*'::text FROM unnest(business) b
    UNION ALL
    SELECT s, x.pol, x.cmd FROM unnest(siu) s
      CROSS JOIN (VALUES ('awfishub_app_select', 'r'), ('awfishub_app_insert', 'a'), ('awfishub_app_update', 'w')) x(pol, cmd)
    UNION ALL
    SELECT k, 'awfishub_app_select', 'r' FROM unnest(catalogue) k
    UNION ALL
    SELECT 'AuditLog', 'awfishub_app_select', 'r'
    UNION ALL
    SELECT 'AuditLog', 'awfishub_app_insert', 'a'
  ), actual AS (
    SELECT c.relname::text AS tbl, p.polname::text AS pol, p.polcmd::text AS cmd, p.polpermissive AS permissive,
           p.polroles AS roles, pg_catalog.pg_get_expr(p.polqual, p.polrelid) AS qual,
           pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) AS chk
    FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid = p.polrelid
    WHERE c.relnamespace = 'public'::regnamespace
  )
  SELECT (SELECT count(*) FROM actual)
       + (SELECT count(*) FROM expected)
       - 2 * (SELECT count(*) FROM expected e JOIN actual a USING (tbl, pol, cmd)
              WHERE a.permissive AND a.roles = ARRAY[app_oid]
                AND a.qual IS NOT DISTINCT FROM (CASE WHEN e.cmd = 'a' THEN NULL ELSE 'true' END)
                AND a.chk IS NOT DISTINCT FROM (CASE WHEN e.cmd = 'r' THEN NULL ELSE 'true' END))
  INTO n;
  IF n <> 0 OR (SELECT count(*) FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid = p.polrelid
                WHERE c.relnamespace = 'public'::regnamespace) <> 55 THEN
    RAISE EXCEPTION 'h1 self-check: row level security policies differ from the approved 55';
  END IF;

  -- (e) the 19 functions: owner, invoker, pinned search_path, exact EXECUTE
  SELECT string_agg(p.proname, ', ') INTO bad
  FROM pg_catalog.pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'rbac\_%'
    AND (p.proowner <> owner_oid OR p.prosecdef
         OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp']
         OR pg_catalog.has_function_privilege(app_oid, p.oid, 'EXECUTE') IS DISTINCT FROM (p.proname = ANY (helpers))
         OR EXISTS (SELECT 1 FROM pg_catalog.aclexplode(p.proacl) a WHERE a.grantee = ANY (closed_oids))
         OR p.proacl IS NULL);
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'h1 self-check: function security differs from the approved matrix: %', bad;
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'rbac\_%') <> 19 THEN
    RAISE EXCEPTION 'h1 self-check: expected exactly 19 rbac_* functions';
  END IF;

  -- (f) schema public: runtime USAGE without CREATE; PUBLIC without CREATE
  IF NOT pg_catalog.has_schema_privilege(app_oid, 'public'::regnamespace, 'USAGE')
     OR pg_catalog.has_schema_privilege(app_oid, 'public'::regnamespace, 'CREATE')
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_namespace s, LATERAL pg_catalog.aclexplode(s.nspacl) a
                WHERE s.nspname = 'public' AND a.grantee = 0 AND a.privilege_type = 'CREATE') THEN
    RAISE EXCEPTION 'h1 self-check: schema public must grant USAGE (not CREATE) to awfishub_app and no CREATE to PUBLIC';
  END IF;

  -- (g) default privileges: the owner's global function default has no PUBLIC entry; no default
  --     privilege of the owner grants anything to PUBLIC or an awfishub_* group
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_default_acl d
                 WHERE d.defaclrole = owner_oid AND d.defaclnamespace = 0 AND d.defaclobjtype = 'f'
                   AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(d.defaclacl) a WHERE a.grantee = 0)) THEN
    RAISE EXCEPTION 'h1 self-check: the owner default privileges must revoke EXECUTE on functions from PUBLIC';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_default_acl d, LATERAL pg_catalog.aclexplode(d.defaclacl) a
             WHERE d.defaclrole = owner_oid AND (a.grantee = ANY (closed_oids) OR a.grantee = app_oid)) THEN
    RAISE EXCEPTION 'h1 self-check: a default privilege of the owner grants to PUBLIC or an awfishub_* group';
  END IF;

  -- (h) no database-level privilege for any awfishub_* group (D5)
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_database d, LATERAL pg_catalog.aclexplode(d.datacl) a
             WHERE d.datname = current_database()
               AND a.grantee IN (SELECT oid FROM pg_catalog.pg_roles
                                 WHERE rolname IN ('awfishub_app', 'awfishub_operator', 'awfishub_rbac_system'))) THEN
    RAISE EXCEPTION 'h1 self-check: no database-level privilege may be granted to an awfishub_* group';
  END IF;

  -- (i) memberships and ownership unchanged
  IF pg_catalog.pg_has_role(current_user, 'awfishub_app', 'MEMBER')
     OR pg_catalog.pg_has_role('awfishub_app', current_user, 'MEMBER')
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relowner = app_oid)
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE proowner = app_oid) THEN
    RAISE EXCEPTION 'h1 self-check: awfishub_app must own nothing and share no membership with the owner';
  END IF;
END $$;
