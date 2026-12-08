-- Milestone 7B-H2: RBAC validity at millisecond precision (approved Option A; docs/database/RBAC.md section 13).
--
-- validFrom / validTo are TIMESTAMPTZ(3): PostgreSQL rounds a stored value to the nearest millisecond,
-- so a row stamped with this transaction's now() can be up to 0.5 ms later than now(), which stays fixed
-- for the whole transaction. rbac_is_active compared against the unrounded now(), so an assignment made
-- in a transaction was "not yet valid" for the rest of that transaction about half the time.
--
-- Fix: rbac_is_active compares against now()::timestamptz(3), the same precision and rounding as the
-- stored columns. Approved consequence: a row becomes active up to 0.5 ms before its stored validFrom
-- and expires up to 0.5 ms after its stored validTo.
--
-- Only this one function changes. CREATE OR REPLACE keeps the function's owner and privileges; it
-- resets SET clauses, so the pinned search_path is part of the definition. No table, column, data,
-- role or grant is changed; schema.prisma is unaffected. The final self-check raises on any mismatch,
-- so the whole migration (one transaction) rolls back.

-- ===== 1. Preconditions; record the current privileges =====
DO $$
DECLARE
  f oid := pg_catalog.to_regprocedure('public.rbac_is_active(timestamp with time zone,timestamp with time zone,timestamp with time zone)');
  p record;
BEGIN
  IF f IS NULL THEN
    RAISE EXCEPTION 'h2: function public.rbac_is_active(timestamptz, timestamptz, timestamptz) does not exist';
  END IF;
  SELECT pr.proowner, pr.prosecdef, pr.provolatile, l.lanname, pr.proconfig, pr.proacl, pr.prorettype
    INTO p FROM pg_catalog.pg_proc pr JOIN pg_catalog.pg_language l ON l.oid = pr.prolang WHERE pr.oid = f;
  IF p.proowner <> (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'h2: rbac_is_active must be owned by the migration owner';
  END IF;
  IF p.prosecdef OR p.provolatile <> 's' OR p.lanname <> 'sql' OR p.prorettype <> 'boolean'::regtype THEN
    RAISE EXCEPTION 'h2: rbac_is_active must be a SECURITY INVOKER, STABLE, LANGUAGE sql function returning boolean';
  END IF;
  IF p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp'] THEN
    RAISE EXCEPTION 'h2: rbac_is_active must have the pinned search_path from H1';
  END IF;
  IF p.proacl IS NULL OR NOT pg_catalog.has_function_privilege('awfishub_app', f, 'EXECUTE') THEN
    RAISE EXCEPTION 'h2: the H1 privileges must be in place (awfishub_app EXECUTE on rbac_is_active)';
  END IF;
  -- Remember the exact ACL (transaction-local) to prove below that CREATE OR REPLACE kept it.
  PERFORM pg_catalog.set_config('awfishub.h2_prev_acl', p.proacl::text, true);
END $$;

-- ===== 2. The approved definition (Option A) =====
CREATE OR REPLACE FUNCTION public.rbac_is_active(revoked timestamptz, valid_from timestamptz, valid_to timestamptz)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT revoked IS NULL
     AND valid_from <= now()::timestamptz(3)
     AND (valid_to IS NULL OR valid_to > now()::timestamptz(3))
$$;

-- ===== 3. Self-check =====
DO $$
DECLARE
  f oid := pg_catalog.to_regprocedure('public.rbac_is_active(timestamp with time zone,timestamp with time zone,timestamp with time zone)');
  p record;
BEGIN
  SELECT pr.proowner, pr.prosecdef, pr.provolatile, l.lanname, pr.proconfig, pr.proacl, pr.prosrc
    INTO p FROM pg_catalog.pg_proc pr JOIN pg_catalog.pg_language l ON l.oid = pr.prolang WHERE pr.oid = f;
  IF p.proowner <> (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user)
     OR p.prosecdef OR p.provolatile <> 's' OR p.lanname <> 'sql'
     OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp'] THEN
    RAISE EXCEPTION 'h2 self-check: rbac_is_active attributes changed (owner, invoker, STABLE, sql, search_path)';
  END IF;
  IF p.proacl::text IS DISTINCT FROM pg_catalog.current_setting('awfishub.h2_prev_acl', true) THEN
    RAISE EXCEPTION 'h2 self-check: the privileges of rbac_is_active changed';
  END IF;
  IF p.prosrc !~ 'now\(\)::timestamptz\(3\)' THEN
    RAISE EXCEPTION 'h2 self-check: rbac_is_active does not compare against now()::timestamptz(3)';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'rbac\_%') <> 19 THEN
    RAISE EXCEPTION 'h2 self-check: expected exactly 19 rbac_* functions';
  END IF;
  -- Behaviour, deterministic inside this transaction (now() is fixed):
  IF NOT public.rbac_is_active(NULL, now()::timestamptz(3), NULL) THEN
    RAISE EXCEPTION 'h2 self-check: a row stamped with this transaction''s time must be active';
  END IF;
  IF public.rbac_is_active(NULL, now() - interval '1 day', now()::timestamptz(3)) THEN
    RAISE EXCEPTION 'h2 self-check: a row whose validTo is this transaction''s time must be inactive';
  END IF;
  IF public.rbac_is_active(NULL, now() + interval '1 day', NULL) THEN
    RAISE EXCEPTION 'h2 self-check: a future-dated row must be inactive';
  END IF;
  IF public.rbac_is_active(now(), now() - interval '1 day', NULL) THEN
    RAISE EXCEPTION 'h2 self-check: a revoked row must be inactive';
  END IF;
END $$;
