-- Milestone 7B-H0 (tightened in H0-R1): removes ONLY the two test logins created by
-- rbac-test-roles.sql (awfishub_t_app, awfishub_t_operator).
--
-- The NOLOGIN roles (awfishub_app, awfishub_rbac_system, awfishub_operator) are never touched:
-- migrations grant to them, and dropping them would fail while any database still holds those grants.
-- Must run before any hardening migration is applied to a shared (non-temporary) database on the
-- same cluster, so a test login can never inherit real privileges there (see docs/database/RBAC.md §11).
--
-- Sequence:
--   1. Report every pg_shdepend entry (ownership/privileges, all databases) for the two logins.
--   2. Refuse if anyone is a member of a test login.
--   3. Disable login for the existing test logins (committed on its own, so no new session can
--      start; it stays disabled even if a later step refuses).
--   4. Refuse while either login has an active session. Sessions are never terminated: close them
--      and run the script again.
--   5. Refuse while pg_shdepend has any entry for either login.
--   6. In one transaction: re-check 4 and 5, then drop the two logins.
--
--   psql -h localhost -p 5432 -U postgres -d postgres -X -v ON_ERROR_STOP=1 -f scripts/db/rbac-test-roles-drop.sql

\set ON_ERROR_STOP on

SELECT current_database() = 'postgres' AS in_maintenance_db,
       coalesce((SELECT rolsuper OR rolcreaterole FROM pg_roles WHERE rolname = current_user), false) AS can_drop_roles,
       EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'awfishub_t_app') AS t_app_exists,
       EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'awfishub_t_operator') AS t_operator_exists,
       EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('awfishub_t_app', 'awfishub_t_operator')) AS any_exists
\gset

\if :in_maintenance_db
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles-drop: refusing, connect to the postgres maintenance database'; END $$;
\endif
\if :can_drop_roles
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles-drop: the current role cannot drop roles'; END $$;
\endif
\if :any_exists
\else
  \echo 'rbac-test-roles-drop: neither test login exists; nothing to do'
  \quit
\endif

-- ---------- 1. Report shared dependencies (all databases) ----------
\echo 'pg_shdepend entries for the test logins (o = owner, a = privilege, r = policy, i = initial privilege):'
SELECT r.rolname AS role, d.deptype AS type, coalesce(db.datname, '(shared)') AS database,
       d.classid::regclass AS catalog, count(*) AS entries
FROM pg_shdepend d
JOIN pg_roles r ON d.refclassid = 'pg_authid'::regclass AND r.oid = d.refobjid
LEFT JOIN pg_database db ON db.oid = d.dbid
WHERE r.rolname IN ('awfishub_t_app', 'awfishub_t_operator')
GROUP BY 1, 2, 3, 4
ORDER BY 1, 2, 3, 4;

-- ---------- 2. Nobody may be a member of a test login ----------
SELECT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid
               WHERE r.rolname IN ('awfishub_t_app', 'awfishub_t_operator')) AS has_members
\gset
\if :has_members
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles-drop: refusing, another role is a member of a test login; review it first'; END $$;
\endif

-- ---------- 3. Disable login (committed on its own) ----------
\if :t_app_exists
  ALTER ROLE awfishub_t_app NOLOGIN;
\endif
\if :t_operator_exists
  ALTER ROLE awfishub_t_operator NOLOGIN;
\endif

-- ---------- 4 and 5. Sessions and dependencies ----------
\echo 'active sessions of the test logins (never terminated by this script):'
SELECT usename AS role, coalesce(datname, '(none)') AS database, count(*) AS sessions
FROM pg_stat_activity
WHERE usename IN ('awfishub_t_app', 'awfishub_t_operator')
GROUP BY 1, 2
ORDER BY 1, 2;

SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE usename IN ('awfishub_t_app', 'awfishub_t_operator')) AS has_sessions,
       EXISTS (SELECT 1 FROM pg_shdepend d JOIN pg_roles r ON d.refclassid = 'pg_authid'::regclass AND r.oid = d.refobjid
               WHERE r.rolname IN ('awfishub_t_app', 'awfishub_t_operator')) AS has_dependencies
\gset
\if :has_sessions
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles-drop: refusing, a test login still has active sessions (login is now disabled; close them and re-run)'; END $$;
\endif
\if :has_dependencies
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles-drop: refusing, a test login still owns objects or holds privileges (see the pg_shdepend report above)'; END $$;
\endif

-- ---------- 6. Re-check and drop in one transaction ----------
BEGIN;
SELECT NOT EXISTS (SELECT 1 FROM pg_stat_activity WHERE usename IN ('awfishub_t_app', 'awfishub_t_operator'))
   AND NOT EXISTS (SELECT 1 FROM pg_shdepend d JOIN pg_roles r ON d.refclassid = 'pg_authid'::regclass AND r.oid = d.refobjid
                   WHERE r.rolname IN ('awfishub_t_app', 'awfishub_t_operator'))
   AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('awfishub_t_app', 'awfishub_t_operator') AND rolcanlogin)
   AS still_safe
\gset
\if :still_safe
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles-drop: state changed during the checks; nothing was dropped'; END $$;
\endif
DROP ROLE IF EXISTS awfishub_t_app;
DROP ROLE IF EXISTS awfishub_t_operator;
COMMIT;

\echo 'rbac-test-roles-drop: test logins removed; the NOLOGIN roles were not changed'
