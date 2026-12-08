-- Phase 8.3 G3-B: protected roles (FOUNDER) change only through the database owner.
--
-- Until now the "reviewed system procedure" for a protected role was identified only by a NULL actor
-- (assignedById / revokedById), and RBAC.md section 4 records the gap: the runtime login
-- (awfishub_app) could insert a FOUNDER assignment with assignedById NULL. This migration closes it
-- with one extra trigger on EmployeeRole: inserting or changing an assignment of a protected role
-- requires that the current database user can act as the table owner (pg_has_role ... USAGE: the
-- owner itself, or a role that inherits it). awfishub_app never can (H1 forbids that membership),
-- so the runtime is refused; the owner connection (DIRECT_URL, migrations and reviewed operator
-- steps) keeps working.
--
-- The existing rbac_employee_role_guard and every other rule are unchanged (the NULL-actor rule
-- still applies on top). The new function is named awfishub_* so the rbac_* function set checked by
-- H1/H2 stays exactly 19. SECURITY INVOKER, pinned search_path, no PUBLIC EXECUTE (trigger
-- functions need none to fire). Any failed check rolls the migration back.

-- ===== 1. Preconditions =====
DO $$
BEGIN
  IF pg_catalog.to_regprocedure('public.rbac_employee_role_guard()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgrelid = 'public."EmployeeRole"'::regclass
                    AND t.tgname = 'EmployeeRole_guard' AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'protected-role: the rbac EmployeeRole guard must exist';
  END IF;
  IF pg_catalog.to_regprocedure('public.awfishub_protected_role_guard()') IS NOT NULL THEN
    RAISE EXCEPTION 'protected-role: awfishub_protected_role_guard already exists';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Role" WHERE "code" = 'FOUNDER' AND "isProtected") THEN
    RAISE EXCEPTION 'protected-role: the FOUNDER role must exist and be protected';
  END IF;
END $$;

-- ===== 2. Guard function =====
CREATE FUNCTION public.awfishub_protected_role_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  is_protected boolean;
  table_owner oid;
BEGIN
  SELECT r."isProtected" INTO is_protected FROM public."Role" r WHERE r."id" = NEW."roleId";
  IF TG_OP = 'UPDATE' AND NOT coalesce(is_protected, false) THEN
    SELECT r."isProtected" INTO is_protected FROM public."Role" r WHERE r."id" = OLD."roleId";
  END IF;
  IF coalesce(is_protected, false) THEN
    SELECT c.relowner INTO table_owner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID;
    IF table_owner IS NULL OR NOT pg_catalog.pg_has_role(current_user, table_owner, 'USAGE') THEN
      PERFORM public.rbac_fail('protected roles are assigned and revoked only through the database owner (system procedure)');
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.awfishub_protected_role_guard() FROM PUBLIC;

CREATE TRIGGER "EmployeeRole_protected_owner_only"
  BEFORE INSERT OR UPDATE ON public."EmployeeRole"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_protected_role_guard();

-- ===== 3. Self-check =====
DO $$
DECLARE
  owner_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user);
  f oid := 'public.awfishub_protected_role_guard()'::regprocedure;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = f AND p.proowner = owner_oid AND NOT p.prosecdef
                 AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp']) THEN
    RAISE EXCEPTION 'protected-role self-check: function owner, invoker or search_path differs';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p, LATERAL pg_catalog.aclexplode(p.proacl) a WHERE p.oid = f AND a.grantee <> owner_oid)
     OR (SELECT p.proacl IS NULL FROM pg_catalog.pg_proc p WHERE p.oid = f) THEN
    RAISE EXCEPTION 'protected-role self-check: only the owner may hold EXECUTE';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgrelid = 'public."EmployeeRole"'::regclass
                 AND t.tgname = 'EmployeeRole_protected_owner_only' AND t.tgfoid = f AND t.tgenabled = 'O') THEN
    RAISE EXCEPTION 'protected-role self-check: trigger missing or disabled';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'rbac\_%') <> 19 THEN
    RAISE EXCEPTION 'protected-role self-check: the rbac_* function set changed';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app')
     AND pg_catalog.pg_has_role('awfishub_app', owner_oid, 'USAGE') THEN
    RAISE EXCEPTION 'protected-role self-check: awfishub_app can act as the owner';
  END IF;
END $$;
