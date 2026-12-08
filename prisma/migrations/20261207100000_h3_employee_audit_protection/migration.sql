-- Milestone 7B-H3: Employee, AuditLog and account-link protection (docs/database/RBAC.md section 14).
--
-- Four controls, all additive (no table, column, index, data row or existing trigger changes):
--   H3-A  Employee rows can never be deleted: DELETE is revoked from the runtime group role awfishub_app
--         AND a BEFORE DELETE / BEFORE TRUNCATE trigger refuses for every session, the table owner included.
--         Deactivation (status = 'INACTIVE') stays the only way to retire an employee.
--   H3-B  Employee.id, Employee.employeeId and Employee.createdAt are immutable (BEFORE UPDATE trigger).
--   H3-C  AuditLog is append-only: a trigger refuses UPDATE, DELETE and TRUNCATE for every session, the table
--         owner included. The runtime role already holds only SELECT and INSERT (H1); nothing changes there.
--   H3-D  AccountLinkToken_employeeId_fkey changes from ON DELETE CASCADE to ON DELETE RESTRICT, so removing
--         an employee can never silently erase link-token records.
--
-- Protection levels (see RBAC.md section 14):
--   * Runtime (awfishub_app): privileges plus triggers. Refused with 42501 (no privilege) where the privilege is missing.
--   * Table owner (the migration owner): privileges cannot stop the owner, so triggers do. Refused with 23514.
--   * PostgreSQL superusers and any role able to run ALTER TABLE ... DISABLE TRIGGER, DROP TRIGGER or to replace
--     the functions are NOT stopped. Triggers are an accident guard, not protection against a privileged administrator.
--
-- Deliberately NOT here (separate, unapproved decision D3): TdsStatusHistory, TdsAssignmentHistory and
-- ReportingHistory keep their current privileges, foreign keys and behaviour.
--
-- Function names deliberately do not start with rbac_: the H1/H2 tests assert exactly 19 rbac_* functions.
--
-- Rollback (manual; Prisma has no down migrations): DROP TRIGGER "Employee_h3_no_delete", "Employee_h3_no_truncate",
-- "Employee_h3_identity_immutable" ON "Employee" and "AuditLog_h3_append_only", "AuditLog_h3_no_truncate" ON "AuditLog";
-- DROP FUNCTION public.h3_refuse_employee_delete(), public.h3_employee_identity_guard(), public.h3_refuse_audit_change();
-- GRANT DELETE ON TABLE public."Employee" TO awfishub_app; recreate AccountLinkToken_employeeId_fkey with ON DELETE CASCADE.
-- The final self-check raises on any mismatch, so this whole migration (one transaction) rolls back.

-- ===== 1. Preconditions =====
DO $$
DECLARE
  owner_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user);
  t text;
  n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app' AND NOT rolcanlogin) THEN
    RAISE EXCEPTION 'h3: the NOLOGIN group role awfishub_app must exist (H1 bootstrap)';
  END IF;
  FOREACH t IN ARRAY ARRAY['Employee', 'AuditLog', 'AccountLinkToken'] LOOP
    IF pg_catalog.to_regclass(format('public.%I', t)) IS NULL THEN
      RAISE EXCEPTION 'h3: table public.% does not exist', t;
    END IF;
    IF (SELECT relowner FROM pg_catalog.pg_class WHERE oid = pg_catalog.to_regclass(format('public.%I', t))) <> owner_oid THEN
      RAISE EXCEPTION 'h3: table public.% must be owned by the migration owner', t;
    END IF;
  END LOOP;
  -- The H1 state this migration builds on.
  IF NOT pg_catalog.has_table_privilege('awfishub_app', 'public."Employee"', 'DELETE') THEN
    RAISE EXCEPTION 'h3: expected awfishub_app to hold DELETE on Employee (H1 state); refusing to continue';
  END IF;
  IF pg_catalog.has_table_privilege('awfishub_app', 'public."AuditLog"', 'UPDATE')
     OR pg_catalog.has_table_privilege('awfishub_app', 'public."AuditLog"', 'DELETE') THEN
    RAISE EXCEPTION 'h3: awfishub_app must not hold UPDATE or DELETE on AuditLog (H1 state)';
  END IF;
  -- Nothing of H3 exists yet.
  SELECT count(*) INTO n FROM pg_catalog.pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'h3\_%';
  IF n <> 0 THEN RAISE EXCEPTION 'h3: h3_* functions already exist'; END IF;
  SELECT count(*) INTO n FROM pg_catalog.pg_trigger
    WHERE tgrelid IN ('public."Employee"'::regclass, 'public."AuditLog"'::regclass) AND NOT tgisinternal AND tgname LIKE '%\_h3\_%';
  IF n <> 0 THEN RAISE EXCEPTION 'h3: H3 triggers already exist'; END IF;
  -- Employee must not already carry a delete or truncate guard, and AuditLog no trigger at all.
  SELECT count(*) INTO n FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public."Employee"'::regclass AND NOT tgisinternal AND (tgtype & (8 | 32)) <> 0;
  IF n <> 0 THEN RAISE EXCEPTION 'h3: Employee already has a DELETE or TRUNCATE trigger'; END IF;
  SELECT count(*) INTO n FROM pg_catalog.pg_trigger WHERE tgrelid = 'public."AuditLog"'::regclass AND NOT tgisinternal;
  IF n <> 0 THEN RAISE EXCEPTION 'h3: AuditLog already has triggers'; END IF;
  -- The foreign key being changed.
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'AccountLinkToken_employeeId_fkey' AND conrelid = 'public."AccountLinkToken"'::regclass
      AND contype = 'f' AND confrelid = 'public."Employee"'::regclass AND confdeltype = 'c' AND confupdtype = 'c'
  ) THEN
    RAISE EXCEPTION 'h3: AccountLinkToken_employeeId_fkey must exist with ON DELETE CASCADE ON UPDATE CASCADE';
  END IF;
END $$;

-- ===== 2. H3-A: the runtime role loses DELETE on Employee =====
REVOKE DELETE ON TABLE public."Employee" FROM awfishub_app;

-- ===== 3. Trigger functions (SECURITY INVOKER, pinned search_path, no PUBLIC EXECUTE) =====
-- Trigger functions need no EXECUTE privilege to fire (H1 decision D9). SQLSTATE 23514 (check_violation)
-- matches the existing RBAC refusals.
CREATE FUNCTION public.h3_refuse_employee_delete() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'h3: Employee rows cannot be deleted (% refused); set status to INACTIVE instead', TG_OP
    USING ERRCODE = 'check_violation';
  RETURN NULL;
END $$;

CREATE FUNCTION public.h3_employee_identity_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id" THEN
    RAISE EXCEPTION 'h3: Employee.id is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."employeeId" IS DISTINCT FROM OLD."employeeId" THEN
    RAISE EXCEPTION 'h3: Employee.employeeId is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'h3: Employee.createdAt is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.h3_refuse_audit_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'h3: AuditLog is append-only (% refused)', TG_OP USING ERRCODE = 'check_violation';
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.h3_refuse_employee_delete(), public.h3_employee_identity_guard(), public.h3_refuse_audit_change() FROM PUBLIC;

-- ===== 4. Triggers =====
CREATE TRIGGER "Employee_h3_no_delete" BEFORE DELETE ON public."Employee"
  FOR EACH ROW EXECUTE FUNCTION public.h3_refuse_employee_delete();
CREATE TRIGGER "Employee_h3_no_truncate" BEFORE TRUNCATE ON public."Employee"
  FOR EACH STATEMENT EXECUTE FUNCTION public.h3_refuse_employee_delete();
-- WHEN: fires only when one of the three protected columns would change, so ordinary profile updates are untouched.
CREATE TRIGGER "Employee_h3_identity_immutable" BEFORE UPDATE ON public."Employee"
  FOR EACH ROW
  WHEN (OLD."id" IS DISTINCT FROM NEW."id" OR OLD."employeeId" IS DISTINCT FROM NEW."employeeId" OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt")
  EXECUTE FUNCTION public.h3_employee_identity_guard();
CREATE TRIGGER "AuditLog_h3_append_only" BEFORE UPDATE OR DELETE ON public."AuditLog"
  FOR EACH ROW EXECUTE FUNCTION public.h3_refuse_audit_change();
CREATE TRIGGER "AuditLog_h3_no_truncate" BEFORE TRUNCATE ON public."AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION public.h3_refuse_audit_change();

-- ===== 5. H3-D: link tokens block employee removal instead of vanishing with it =====
ALTER TABLE "AccountLinkToken" DROP CONSTRAINT "AccountLinkToken_employeeId_fkey";
ALTER TABLE "AccountLinkToken" ADD CONSTRAINT "AccountLinkToken_employeeId_fkey"
  FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ===== 6. Self-check (raises on any mismatch; the whole migration rolls back) =====
DO $$
DECLARE
  owner_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user);
  t text;
  p record;
  d text[] := ARRAY['TdsStatusHistory', 'TdsAssignmentHistory', 'ReportingHistory'];
BEGIN
  -- Privileges: Employee = SELECT, INSERT, UPDATE only; nobody else (PUBLIC) holds anything on the three tables.
  IF pg_catalog.has_table_privilege('awfishub_app', 'public."Employee"', 'DELETE')
     OR NOT (pg_catalog.has_table_privilege('awfishub_app', 'public."Employee"', 'SELECT')
             AND pg_catalog.has_table_privilege('awfishub_app', 'public."Employee"', 'INSERT')
             AND pg_catalog.has_table_privilege('awfishub_app', 'public."Employee"', 'UPDATE')) THEN
    RAISE EXCEPTION 'h3 self-check: awfishub_app must hold exactly SELECT, INSERT, UPDATE on Employee';
  END IF;
  IF pg_catalog.has_table_privilege('awfishub_app', 'public."Employee"', 'TRUNCATE') THEN
    RAISE EXCEPTION 'h3 self-check: awfishub_app must not hold TRUNCATE on Employee';
  END IF;
  IF pg_catalog.has_table_privilege('awfishub_app', 'public."AuditLog"', 'UPDATE')
     OR pg_catalog.has_table_privilege('awfishub_app', 'public."AuditLog"', 'DELETE')
     OR pg_catalog.has_table_privilege('awfishub_app', 'public."AuditLog"', 'TRUNCATE')
     OR NOT (pg_catalog.has_table_privilege('awfishub_app', 'public."AuditLog"', 'SELECT')
             AND pg_catalog.has_table_privilege('awfishub_app', 'public."AuditLog"', 'INSERT')) THEN
    RAISE EXCEPTION 'h3 self-check: awfishub_app must hold exactly SELECT and INSERT on AuditLog';
  END IF;
  -- D3 tables untouched: the runtime keeps SELECT, INSERT, UPDATE and DELETE.
  FOREACH t IN ARRAY d LOOP
    IF NOT (pg_catalog.has_table_privilege('awfishub_app', format('public.%I', t), 'DELETE')
            AND pg_catalog.has_table_privilege('awfishub_app', format('public.%I', t), 'UPDATE')) THEN
      RAISE EXCEPTION 'h3 self-check: the D3 table % must keep its privileges (D3 is not part of H3)', t;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid = pg_catalog.to_regclass(format('public.%I', t)) AND NOT tgisinternal) THEN
      RAISE EXCEPTION 'h3 self-check: the D3 table % must have no trigger', t;
    END IF;
  END LOOP;

  -- Functions: exactly the three, owner-owned, SECURITY INVOKER, plpgsql, pinned search_path, no PUBLIC EXECUTE.
  IF (SELECT count(*) FROM pg_catalog.pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'h3\_%') <> 3 THEN
    RAISE EXCEPTION 'h3 self-check: expected exactly 3 h3_* functions';
  END IF;
  FOR p IN
    SELECT pr.proname, pr.proowner, pr.prosecdef, l.lanname, pr.proconfig, pr.prorettype,
           pg_catalog.has_function_privilege('public', pr.oid, 'EXECUTE') AS public_exec
    FROM pg_catalog.pg_proc pr JOIN pg_catalog.pg_language l ON l.oid = pr.prolang
    WHERE pr.pronamespace = 'public'::regnamespace AND pr.proname LIKE 'h3\_%'
  LOOP
    IF p.proowner <> owner_oid OR p.prosecdef OR p.lanname <> 'plpgsql' OR p.prorettype <> 'trigger'::regtype
       OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp'] OR p.public_exec THEN
      RAISE EXCEPTION 'h3 self-check: function % has unexpected attributes', p.proname;
    END IF;
  END LOOP;

  -- Triggers: name, table, function, type bits (1 row, 2 before, 8 delete, 16 update, 32 truncate), enabled, WHEN clause.
  FOR p IN
    SELECT * FROM (VALUES
      ('Employee_h3_no_delete',         'public."Employee"',  'public.h3_refuse_employee_delete()',  11, false),
      ('Employee_h3_no_truncate',       'public."Employee"',  'public.h3_refuse_employee_delete()',  34, false),
      ('Employee_h3_identity_immutable','public."Employee"',  'public.h3_employee_identity_guard()', 19, true),
      ('AuditLog_h3_append_only',       'public."AuditLog"',  'public.h3_refuse_audit_change()',     27, false),
      ('AuditLog_h3_no_truncate',       'public."AuditLog"',  'public.h3_refuse_audit_change()',     34, false)
    ) AS v(name, tbl, fn, bits, has_when)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger g
      WHERE g.tgname = p.name AND g.tgrelid = p.tbl::regclass AND g.tgfoid = p.fn::regprocedure
        AND NOT g.tgisinternal AND g.tgenabled = 'O' AND g.tgtype = p.bits AND (g.tgqual IS NOT NULL) = p.has_when
    ) THEN
      RAISE EXCEPTION 'h3 self-check: trigger % is missing or differs from the approved definition', p.name;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_catalog.pg_trigger WHERE tgrelid = 'public."AuditLog"'::regclass AND NOT tgisinternal) <> 2 THEN
    RAISE EXCEPTION 'h3 self-check: AuditLog must carry exactly the two H3 triggers';
  END IF;
  -- The pre-existing Employee guard is still there.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid = 'public."Employee"'::regclass AND tgname = 'Employee_rbac_guard' AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'h3 self-check: Employee_rbac_guard must still exist and be enabled';
  END IF;

  -- Foreign key: RESTRICT on delete, CASCADE on update (Prisma onDelete: Restrict); validated.
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'AccountLinkToken_employeeId_fkey' AND conrelid = 'public."AccountLinkToken"'::regclass AND contype = 'f'
      AND confrelid = 'public."Employee"'::regclass AND confdeltype = 'r' AND confupdtype = 'c' AND convalidated
  ) THEN
    RAISE EXCEPTION 'h3 self-check: AccountLinkToken_employeeId_fkey must be ON DELETE RESTRICT ON UPDATE CASCADE and validated';
  END IF;
  -- The sibling foreign key is unchanged.
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'AccountLinkToken_issuedById_fkey' AND confdeltype = 'n' AND confupdtype = 'c'
  ) THEN
    RAISE EXCEPTION 'h3 self-check: AccountLinkToken_issuedById_fkey must be unchanged (SET NULL)';
  END IF;
END $$;
