-- Milestone 7B-H0-DB (approved decision 2b): re-creates ONLY the two test logins
-- awfishub_t_app and awfishub_t_operator, for a later hardening stage that needs them, after
-- scripts/db/rbac-test-roles-drop.sql removed them. The original bootstrap
-- (scripts/db/rbac-test-roles.sql) is unchanged and still refuses when any of its five names exists.
--
-- PRECONDITIONS (any failure refuses; nothing is created):
--   - the three NOLOGIN roles exist exactly as the bootstrap left them (no dangerous attributes,
--     no members except the owner in awfishub_rbac_system with SET only, members of nothing,
--     no ADMIN option anywhere);
--   - neither test login exists;
--   - cluster-wide pg_shdepend: the three roles have NO entry in any database other than the
--     disposable awfishub_migration_check (so a re-created login can never inherit privileges in
--     awfishub_dev or anywhere else), awfishub_app / awfishub_operator own nothing, and the two
--     login names have no entries at all.
-- Creates, grants and verifies in one transaction; any failed check rolls everything back.
-- No password is set; use \password afterwards. Requires PostgreSQL 16+.
--
--   psql -h localhost -p 5432 -U postgres -d postgres -X -v ON_ERROR_STOP=1 \
--        -v owner_role=awfishub_dev -v test_login_expiry=YYYY-MM-DD \
--        -f scripts/db/rbac-test-logins-recreate.sql

\set ON_ERROR_STOP on

-- ---------- 1. Inputs present ----------
\if :{?owner_role}
\else
  \echo 'refusing: pass -v owner_role=<the login that owns the schema and runs migrations>'
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: owner_role not given'; END $$;
\endif
\if :{?test_login_expiry}
\else
  \echo 'refusing: pass -v test_login_expiry=YYYY-MM-DD (after today, at most 90 days ahead)'
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: test_login_expiry not given'; END $$;
\endif

-- ---------- 2. Environment, caller and owner ----------
SELECT current_database() = 'postgres' AS in_maintenance_db,
       current_setting('server_version_num')::int >= 160000 AS pg16,
       coalesce((SELECT rolsuper OR rolcreaterole FROM pg_roles WHERE rolname = current_user), false) AS can_create_roles,
       :'owner_role' ~ '^[a-z_][a-z0-9_]{0,62}$' AS owner_ident_ok,
       EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'owner_role' AND rolcanlogin) AS owner_ok,
       coalesce((SELECT rolsuper FROM pg_roles WHERE rolname = :'owner_role'), false) AS owner_is_super,
       :'owner_role' IN ('postgres', 'awfishub_app', 'awfishub_rbac_system', 'awfishub_operator',
                         'awfishub_t_app', 'awfishub_t_operator') AS owner_is_reserved,
       :'test_login_expiry' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AS expiry_format_ok
\gset

\if :in_maintenance_db
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: refusing, connect to the postgres maintenance database'; END $$;
\endif
\if :pg16
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: PostgreSQL 16 or later is required'; END $$;
\endif
\if :can_create_roles
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: the current role cannot create roles'; END $$;
\endif
\if :owner_ident_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: owner_role must be a plain lower-case identifier'; END $$;
\endif
\if :owner_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: owner_role must be an existing login role'; END $$;
\endif
\if :owner_is_super
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: owner_role must not be a superuser'; END $$;
\endif
\if :owner_is_reserved
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: owner_role must not be postgres or an RBAC role'; END $$;
\endif
\if :expiry_format_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: test_login_expiry must be written as YYYY-MM-DD'; END $$;
\endif

-- ---------- 3. Expiry ----------
SELECT pg_input_is_valid(:'test_login_expiry', 'date') AS expiry_is_date
\gset
\if :expiry_is_date
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: test_login_expiry is not a valid calendar date'; END $$;
\endif
SELECT (:'test_login_expiry')::date > current_date AS expiry_in_future,
       (:'test_login_expiry')::date <= current_date + 90 AS expiry_within_90_days
\gset
\if :expiry_in_future
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: test_login_expiry must be after today'; END $$;
\endif
\if :expiry_within_90_days
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: test_login_expiry must be at most 90 days ahead'; END $$;
\endif

-- ---------- 4. Existing state: groups as left by the bootstrap, logins absent, no stray dependencies ----------
-- The pg_shdepend checks below compare against this database's OID; without it they would have
-- nothing valid to compare to, so its existence is required explicitly.
SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'awfishub_migration_check' AND NOT datistemplate) AS test_db_exists
\gset
\if :test_db_exists
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: refusing, the disposable database awfishub_migration_check does not exist'; END $$;
\endif

SELECT
  (SELECT count(*) FROM pg_roles WHERE rolname IN ('awfishub_app', 'awfishub_rbac_system', 'awfishub_operator')
     AND NOT rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) = 3 AS groups_ok,
  NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('awfishub_t_app', 'awfishub_t_operator')) AS logins_absent
\gset
\if :groups_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: the three NOLOGIN roles must exist unchanged (run the bootstrap first)'; END $$;
\endif
\if :logins_absent
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: refusing, a test login already exists (existing roles are never adopted)'; END $$;
\endif

SELECT
  NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid IN ('awfishub_app'::regrole, 'awfishub_operator'::regrole))
  AND (SELECT array_agg(m.member::regrole::text ORDER BY 1) FROM pg_auth_members m WHERE m.roleid = 'awfishub_rbac_system'::regrole)
      = ARRAY[(:'owner_role')::regrole::text]
  AND EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'awfishub_rbac_system'::regrole
              AND m.member = (:'owner_role')::regrole AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option)
  AND NOT EXISTS (SELECT 1 FROM pg_auth_members m
                  WHERE m.member IN ('awfishub_app'::regrole, 'awfishub_rbac_system'::regrole, 'awfishub_operator'::regrole))
  AS memberships_ok,
  -- cluster-wide: the groups may hold privileges (and the system role may own the H2 procedure)
  -- only inside the disposable test database; nothing anywhere else, nothing shared
  NOT EXISTS (SELECT 1 FROM pg_shdepend d
              JOIN pg_roles r ON d.refclassid = 'pg_authid'::regclass AND r.oid = d.refobjid
              WHERE r.rolname IN ('awfishub_app', 'awfishub_rbac_system', 'awfishub_operator')
                AND d.dbid IS DISTINCT FROM (SELECT oid FROM pg_database WHERE datname = 'awfishub_migration_check'))
  AND NOT EXISTS (SELECT 1 FROM pg_shdepend d
                  JOIN pg_roles r ON d.refclassid = 'pg_authid'::regclass AND r.oid = d.refobjid
                  WHERE r.rolname IN ('awfishub_app', 'awfishub_operator') AND d.deptype = 'o')
  AND NOT EXISTS (SELECT 1 FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba
                  WHERE r.rolname IN ('awfishub_app', 'awfishub_rbac_system', 'awfishub_operator'))
  AND NOT EXISTS (SELECT 1 FROM pg_tablespace t JOIN pg_roles r ON r.oid = t.spcowner
                  WHERE r.rolname IN ('awfishub_app', 'awfishub_rbac_system', 'awfishub_operator'))
  AS dependencies_ok
\gset
\if :memberships_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: refusing, group memberships differ from the reviewed layout'; END $$;
\endif
\if :dependencies_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: refusing, a group role has privileges or objects outside awfishub_migration_check (or app/operator own objects)'; END $$;
\endif

-- ---------- 5. Create, grant and verify in one transaction ----------
BEGIN;

CREATE ROLE awfishub_t_app       LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT
                                 CONNECTION LIMIT 10 VALID UNTIL :'test_login_expiry';
CREATE ROLE awfishub_t_operator  LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT
                                 CONNECTION LIMIT 5 VALID UNTIL :'test_login_expiry';

GRANT awfishub_app      TO awfishub_t_app      WITH INHERIT TRUE, SET FALSE;
GRANT awfishub_operator TO awfishub_t_operator WITH INHERIT TRUE, SET FALSE;

-- The disposable database must still exist (re-checked inside the transaction, before COMMIT).
SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'awfishub_migration_check' AND NOT datistemplate) AS test_db_still_exists
\gset
\if :test_db_still_exists
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: refusing, the disposable database awfishub_migration_check no longer exists; nothing was changed'; END $$;
\endif

-- Full re-check before COMMIT: every precondition from steps 2 and 4 is repeated here, against the
-- state inside this transaction, together with the checks on the new logins.
SELECT
  -- owner restrictions (step 2, repeated)
  EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'owner_role' AND rolcanlogin AND NOT rolsuper)
  -- the three NOLOGIN roles: exist, NOLOGIN, no dangerous attributes (step 4, repeated)
  AND (SELECT count(*) FROM pg_roles WHERE rolname IN ('awfishub_app', 'awfishub_rbac_system', 'awfishub_operator')
         AND NOT rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) = 3
  -- the new logins: attributes and expiry
  AND (SELECT count(*) FROM pg_roles WHERE rolname IN ('awfishub_t_app', 'awfishub_t_operator')
     AND rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
     AND rolvaliduntil = (:'test_login_expiry')::date::timestamptz) = 2
  -- membership topology: the groups are members of nothing (step 4, repeated)
  AND NOT EXISTS (SELECT 1 FROM pg_auth_members m
                  WHERE m.member IN ('awfishub_app'::regrole, 'awfishub_rbac_system'::regrole, 'awfishub_operator'::regrole))
  AND (SELECT array_agg(m.member::regrole::text ORDER BY 1) FROM pg_auth_members m WHERE m.roleid = 'awfishub_app'::regrole)
      = ARRAY['awfishub_t_app']
  AND (SELECT array_agg(m.member::regrole::text ORDER BY 1) FROM pg_auth_members m WHERE m.roleid = 'awfishub_operator'::regrole)
      = ARRAY['awfishub_t_operator']
  AND (SELECT array_agg(m.member::regrole::text ORDER BY 1) FROM pg_auth_members m WHERE m.roleid = 'awfishub_rbac_system'::regrole)
      = ARRAY[(:'owner_role')::regrole::text]
  AND EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'awfishub_app'::regrole AND m.member = 'awfishub_t_app'::regrole
              AND m.inherit_option AND NOT m.set_option AND NOT m.admin_option)
  AND EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'awfishub_operator'::regrole AND m.member = 'awfishub_t_operator'::regrole
              AND m.inherit_option AND NOT m.set_option AND NOT m.admin_option)
  AND (SELECT count(*) FROM pg_auth_members m WHERE m.member = 'awfishub_t_app'::regrole) = 1
  AND (SELECT count(*) FROM pg_auth_members m WHERE m.member = 'awfishub_t_operator'::regrole) = 1
  AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid IN ('awfishub_t_app'::regrole, 'awfishub_t_operator'::regrole))
  AND NOT EXISTS (SELECT 1 FROM pg_auth_members m
                  WHERE m.admin_option AND m.roleid IN ('awfishub_app'::regrole, 'awfishub_rbac_system'::regrole, 'awfishub_operator'::regrole,
                                                        'awfishub_t_app'::regrole, 'awfishub_t_operator'::regrole))
  AND EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'awfishub_rbac_system'::regrole
              AND m.member = (:'owner_role')::regrole AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option)
  AND NOT pg_has_role(:'owner_role', 'awfishub_app', 'MEMBER')
  AND NOT pg_has_role(:'owner_role', 'awfishub_operator', 'MEMBER')
  -- cluster-wide pg_shdepend (step 4, repeated): the groups have no entry in any database other than
  -- the disposable test database, nor any shared (cluster-wide) entry
  AND NOT EXISTS (SELECT 1 FROM pg_shdepend d WHERE d.refclassid = 'pg_authid'::regclass
                  AND d.refobjid IN ('awfishub_app'::regrole, 'awfishub_rbac_system'::regrole, 'awfishub_operator'::regrole)
                  AND d.dbid IS DISTINCT FROM (SELECT oid FROM pg_database WHERE datname = 'awfishub_migration_check'))
  -- ownership: awfishub_app and awfishub_operator own nothing in any database (pg_shdepend type o
  -- is the cluster-wide ownership record), and none of the five roles owns a database or tablespace
  AND NOT EXISTS (SELECT 1 FROM pg_shdepend d WHERE d.refclassid = 'pg_authid'::regclass AND d.deptype = 'o'
                  AND d.refobjid IN ('awfishub_app'::regrole, 'awfishub_operator'::regrole))
  AND NOT EXISTS (SELECT 1 FROM pg_database
                  WHERE datdba IN ('awfishub_app'::regrole, 'awfishub_rbac_system'::regrole, 'awfishub_operator'::regrole,
                                   'awfishub_t_app'::regrole, 'awfishub_t_operator'::regrole))
  AND NOT EXISTS (SELECT 1 FROM pg_tablespace
                  WHERE spcowner IN ('awfishub_app'::regrole, 'awfishub_rbac_system'::regrole, 'awfishub_operator'::regrole,
                                     'awfishub_t_app'::regrole, 'awfishub_t_operator'::regrole))
  -- the new logins have no dependency of any kind, anywhere
  AND NOT EXISTS (SELECT 1 FROM pg_shdepend d WHERE d.refclassid = 'pg_authid'::regclass
                  AND d.refobjid IN ('awfishub_t_app'::regrole, 'awfishub_t_operator'::regrole))
  AS topology_ok
\gset

\if :topology_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-logins-recreate: role topology check failed; nothing was changed'; END $$;
\endif

COMMIT;

SELECT r.rolname, r.rolcanlogin AS login, r.rolvaliduntil AS valid_until,
       coalesce(string_agg(g.rolname || CASE WHEN m.set_option THEN ' (set)' ELSE '' END
                                     || CASE WHEN m.inherit_option THEN ' (inherit)' ELSE '' END, ', '), '') AS member_of
FROM pg_roles r
LEFT JOIN pg_auth_members m ON m.member = r.oid
LEFT JOIN pg_roles g ON g.oid = m.roleid AND g.rolname LIKE 'awfishub\_%'
WHERE r.rolname LIKE 'awfishub\_%'
GROUP BY r.rolname, r.rolcanlogin, r.rolvaliduntil
ORDER BY r.rolname;
