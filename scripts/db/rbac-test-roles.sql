-- Milestone 7B-H0 (tightened in H0-R1): role bootstrap for the RBAC hardening tests (H1-H3).
--
-- WHAT IT CREATES (cluster-wide PostgreSQL roles; no database objects, no grants on any object):
--   awfishub_app          NOLOGIN group: the runtime's privileges (H1 grants table access to it)
--   awfishub_rbac_system  NOLOGIN: will own the H2 SECURITY DEFINER procedure; no one logs in as it
--   awfishub_operator     NOLOGIN group: may EXECUTE the H2 procedure (human operator only)
--   awfishub_t_app        LOGIN, test-only runtime login, expires; member of awfishub_app (INHERIT, no SET)
--   awfishub_t_operator   LOGIN, test-only operator login, expires; member of awfishub_operator (INHERIT, no SET)
-- and grants awfishub_rbac_system to the migration owner WITH INHERIT FALSE, SET TRUE (H2 needs the
-- owner to be able to ALTER FUNCTION ... OWNER TO awfishub_rbac_system; the owner gains nothing
-- implicitly).
--
-- REFUSES if any of the five role names already exists: existing roles are never adopted or
-- modified. To start again, an administrator must first remove the leftover roles deliberately
-- (scripts/db/rbac-test-roles-drop.sql removes only the two test logins; the three NOLOGIN roles
-- are removed by hand after every database holding grants to them has been dropped).
--
-- No password is set or stored here. New test logins have no password, so they cannot log in until
-- an operator sets one interactively (psql \password prompts and sends only a hash):
--   \password awfishub_t_app
--   \password awfishub_t_operator
--
-- HOW TO RUN (local test cluster only, by a role with SUPERUSER or CREATEROLE, connected to the
-- `postgres` maintenance database; the script refuses any other database):
--   psql -h localhost -p 5432 -U postgres -d postgres -X -v ON_ERROR_STOP=1 \
--        -v owner_role=awfishub_dev -v test_login_expiry=YYYY-MM-DD \
--        -f scripts/db/rbac-test-roles.sql
-- test_login_expiry: a calendar date after today and at most 90 days ahead. Both test logins stop
-- accepting logins at the start of that date (server time zone).
--
-- All role changes run in one transaction that commits only after every check passes; any failed
-- check rolls everything back. Requires PostgreSQL 16+ (GRANT ... WITH INHERIT/SET,
-- pg_input_is_valid).

\set ON_ERROR_STOP on

-- ---------- 1. Inputs present ----------
\if :{?owner_role}
\else
  \echo 'refusing: pass -v owner_role=<the login that owns the schema and runs migrations>'
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: owner_role not given'; END $$;
\endif
\if :{?test_login_expiry}
\else
  \echo 'refusing: pass -v test_login_expiry=YYYY-MM-DD (after today, at most 90 days ahead)'
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: test_login_expiry not given'; END $$;
\endif

-- ---------- 2. Environment, caller, owner and name checks (nothing changes yet) ----------
SELECT current_database() = 'postgres' AS in_maintenance_db,
       current_setting('server_version_num')::int >= 160000 AS pg16,
       coalesce((SELECT rolsuper OR rolcreaterole FROM pg_roles WHERE rolname = current_user), false) AS can_create_roles,
       :'owner_role' ~ '^[a-z_][a-z0-9_]{0,62}$' AS owner_ident_ok,
       EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'owner_role' AND rolcanlogin) AS owner_ok,
       coalesce((SELECT rolsuper FROM pg_roles WHERE rolname = :'owner_role'), false) AS owner_is_super,
       :'owner_role' IN ('postgres', 'awfishub_app', 'awfishub_rbac_system', 'awfishub_operator',
                         'awfishub_t_app', 'awfishub_t_operator') AS owner_is_reserved,
       EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('awfishub_app', 'awfishub_rbac_system', 'awfishub_operator',
                                                        'awfishub_t_app', 'awfishub_t_operator')) AS any_role_exists,
       -- pg_shdepend is cluster-wide: any ownership or privilege anywhere that refers to one of the names.
       EXISTS (SELECT 1 FROM pg_shdepend d JOIN pg_roles r ON d.refclassid = 'pg_authid'::regclass AND r.oid = d.refobjid
               WHERE r.rolname IN ('awfishub_app', 'awfishub_rbac_system', 'awfishub_operator',
                                   'awfishub_t_app', 'awfishub_t_operator')) AS any_shared_dependency,
       :'test_login_expiry' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AS expiry_format_ok
\gset

\if :in_maintenance_db
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: refusing, connect to the postgres maintenance database'; END $$;
\endif
\if :pg16
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: PostgreSQL 16 or later is required'; END $$;
\endif
\if :can_create_roles
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: the current role cannot create roles'; END $$;
\endif
\if :owner_ident_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: owner_role must be a plain lower-case identifier'; END $$;
\endif
\if :owner_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: owner_role must be an existing login role'; END $$;
\endif
\if :owner_is_super
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: owner_role must not be a superuser'; END $$;
\endif
\if :owner_is_reserved
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: owner_role must not be postgres or one of the roles created here'; END $$;
\endif
\if :any_role_exists
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: refusing, one or more of the five role names already exists (existing roles are never adopted)'; END $$;
\endif
\if :any_shared_dependency
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: refusing, pg_shdepend already has entries for one of the role names'; END $$;
\endif
\if :expiry_format_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: test_login_expiry must be written as YYYY-MM-DD'; END $$;
\endif

-- ---------- 3. Expiry: a real calendar date, after today, at most 90 days ahead ----------
SELECT pg_input_is_valid(:'test_login_expiry', 'date') AS expiry_is_date
\gset
\if :expiry_is_date
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: test_login_expiry is not a valid calendar date'; END $$;
\endif
SELECT (:'test_login_expiry')::date > current_date AS expiry_in_future,
       (:'test_login_expiry')::date <= current_date + 90 AS expiry_within_90_days
\gset
\if :expiry_in_future
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: test_login_expiry must be after today'; END $$;
\endif
\if :expiry_within_90_days
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: test_login_expiry must be at most 90 days ahead'; END $$;
\endif

-- ---------- 4. Create, grant and verify in one transaction ----------
BEGIN;

CREATE ROLE awfishub_app         NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE awfishub_rbac_system NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE awfishub_operator    NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE awfishub_t_app       LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT
                                 CONNECTION LIMIT 10 VALID UNTIL :'test_login_expiry';
CREATE ROLE awfishub_t_operator  LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT
                                 CONNECTION LIMIT 5 VALID UNTIL :'test_login_expiry';

GRANT awfishub_app         TO awfishub_t_app      WITH INHERIT TRUE,  SET FALSE;
GRANT awfishub_operator    TO awfishub_t_operator WITH INHERIT TRUE,  SET FALSE;
GRANT awfishub_rbac_system TO :"owner_role"       WITH INHERIT FALSE, SET TRUE;

-- Any deviation aborts and rolls back.
SELECT
  -- no role created here has dangerous attributes
  NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('awfishub_app', 'awfishub_rbac_system', 'awfishub_operator',
                                                        'awfishub_t_app', 'awfishub_t_operator')
              AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
  -- only the two test logins can log in, and both expire on the given date
  AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('awfishub_app', 'awfishub_rbac_system', 'awfishub_operator') AND rolcanlogin)
  AND (SELECT count(*) FROM pg_roles WHERE rolname IN ('awfishub_t_app', 'awfishub_t_operator')
       AND rolcanlogin AND rolvaliduntil = (:'test_login_expiry')::date::timestamptz) = 2
  -- exact members of each group (nobody else, no ADMIN option anywhere)
  AND (SELECT array_agg(m.member::regrole::text ORDER BY 1) FROM pg_auth_members m WHERE m.roleid = 'awfishub_app'::regrole)
      = ARRAY['awfishub_t_app']
  AND (SELECT array_agg(m.member::regrole::text ORDER BY 1) FROM pg_auth_members m WHERE m.roleid = 'awfishub_operator'::regrole)
      = ARRAY['awfishub_t_operator']
  AND (SELECT array_agg(m.member::regrole::text ORDER BY 1) FROM pg_auth_members m WHERE m.roleid = 'awfishub_rbac_system'::regrole)
      = ARRAY[(:'owner_role')::regrole::text]
  AND NOT EXISTS (SELECT 1 FROM pg_auth_members m
                  WHERE m.admin_option AND (m.roleid IN ('awfishub_app'::regrole, 'awfishub_rbac_system'::regrole, 'awfishub_operator'::regrole,
                                                         'awfishub_t_app'::regrole, 'awfishub_t_operator'::regrole)))
  -- membership options
  AND EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'awfishub_app'::regrole AND m.member = 'awfishub_t_app'::regrole
              AND m.inherit_option AND NOT m.set_option)
  AND EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'awfishub_operator'::regrole AND m.member = 'awfishub_t_operator'::regrole
              AND m.inherit_option AND NOT m.set_option)
  AND EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'awfishub_rbac_system'::regrole
              AND m.member = (:'owner_role')::regrole AND m.set_option AND NOT m.inherit_option)
  -- the test logins belong only to their own group; the groups belong to nothing; nobody is a
  -- member of a test login
  AND (SELECT count(*) FROM pg_auth_members m WHERE m.member = 'awfishub_t_app'::regrole) = 1
  AND (SELECT count(*) FROM pg_auth_members m WHERE m.member = 'awfishub_t_operator'::regrole) = 1
  AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member IN ('awfishub_app'::regrole, 'awfishub_rbac_system'::regrole, 'awfishub_operator'::regrole))
  AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid IN ('awfishub_t_app'::regrole, 'awfishub_t_operator'::regrole))
  -- the owner can reach neither the runtime nor the operator group (keeps the H1/H2 tests meaningful)
  AND NOT pg_has_role(:'owner_role', 'awfishub_app', 'MEMBER')
  AND NOT pg_has_role(:'owner_role', 'awfishub_operator', 'MEMBER')
  -- cluster-wide: the new roles own nothing and hold no privilege in any database
  AND NOT EXISTS (SELECT 1 FROM pg_shdepend d
                  WHERE d.refclassid = 'pg_authid'::regclass
                    AND d.refobjid IN ('awfishub_app'::regrole, 'awfishub_rbac_system'::regrole, 'awfishub_operator'::regrole,
                                       'awfishub_t_app'::regrole, 'awfishub_t_operator'::regrole))
  AS topology_ok
\gset

\if :topology_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'rbac-test-roles: role topology check failed; nothing was changed'; END $$;
\endif

COMMIT;

-- Non-secret summary (pg_roles never exposes passwords).
SELECT r.rolname, r.rolcanlogin AS login, r.rolsuper AS super, r.rolbypassrls AS bypassrls, r.rolvaliduntil AS valid_until,
       coalesce(string_agg(g.rolname || CASE WHEN m.set_option THEN ' (set)' ELSE '' END
                                     || CASE WHEN m.inherit_option THEN ' (inherit)' ELSE '' END, ', '), '') AS member_of
FROM pg_roles r
LEFT JOIN pg_auth_members m ON m.member = r.oid
LEFT JOIN pg_roles g ON g.oid = m.roleid AND g.rolname LIKE 'awfishub\_%'
WHERE r.rolname LIKE 'awfishub\_%'
GROUP BY r.rolname, r.rolcanlogin, r.rolsuper, r.rolbypassrls, r.rolvaliduntil
ORDER BY r.rolname;
