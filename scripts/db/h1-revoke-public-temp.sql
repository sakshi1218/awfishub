-- Milestone 7B-H1 (decision D6): revoke TEMPORARY on the current database from PUBLIC.
--
-- Separate from the Prisma migration because it is database-wide and environment-specific (Prisma's
-- shadow database and Supabase are not touched by it). It removes the temporary-table route for
-- shadowing table names; the RBAC functions are also pinned to search_path pg_catalog, public, pg_temp.
--
-- EXECUTION REQUIRES SEPARATE AUTHORIZATION. Run by a local administrator, never automatically.
-- Run as the database OWNER (locally awfishub_dev; not a superuser), connected to the target database:
--   psql -h localhost -p 5432 -U awfishub_dev -d <database> -X -v ON_ERROR_STOP=1 \
--        -v target_db=<database> -f scripts/db/h1-revoke-public-temp.sql
-- target_db must repeat the connected database name (an explicit confirmation).
--
-- Changes exactly one thing: PUBLIC loses TEMPORARY on this database. CONNECT stays with PUBLIC
-- (decision D5). No privilege is granted to anyone: in particular no database-level grant to any
-- awfishub_* role (that would create a cluster-wide pg_shdepend entry, which the test-login scripts
-- and the dependency tests refuse). The owner keeps TEMPORARY through ownership.
-- No passwords, connection strings or server configuration are read or changed.
--
-- Reverse (only if this step must be undone, same connection rules):
--   GRANT TEMPORARY ON DATABASE <database> TO PUBLIC;

\set ON_ERROR_STOP on

\if :{?target_db}
\else
  \echo 'refusing: pass -v target_db=<the database you are connected to>'
  DO $$ BEGIN RAISE EXCEPTION 'h1-revoke-public-temp: target_db not given'; END $$;
\endif

SELECT current_database() = :'target_db' AS right_db,
       current_database() NOT IN ('postgres', 'template0', 'template1') AS not_system_db,
       (SELECT d.datdba = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user)
        FROM pg_catalog.pg_database d WHERE d.datname = current_database()) AS is_db_owner,
       NOT coalesce((SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = current_user), true) AS not_superuser,
       NOT EXISTS (SELECT 1 FROM pg_catalog.pg_database d, LATERAL pg_catalog.aclexplode(d.datacl) a
                   WHERE d.datname = current_database()
                     AND a.grantee IN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname ~ '^awfishub_')
                     AND a.grantee <> d.datdba) AS no_awfishub_db_grants
\gset

\if :right_db
\else
  DO $$ BEGIN RAISE EXCEPTION 'h1-revoke-public-temp: target_db does not match the connected database'; END $$;
\endif
\if :not_system_db
\else
  DO $$ BEGIN RAISE EXCEPTION 'h1-revoke-public-temp: refusing to run in postgres or a template database'; END $$;
\endif
\if :is_db_owner
\else
  DO $$ BEGIN RAISE EXCEPTION 'h1-revoke-public-temp: run as the owner of the connected database'; END $$;
\endif
\if :not_superuser
\else
  DO $$ BEGIN RAISE EXCEPTION 'h1-revoke-public-temp: run as the database owner, not as a superuser'; END $$;
\endif
\if :no_awfishub_db_grants
\else
  DO $$ BEGIN RAISE EXCEPTION 'h1-revoke-public-temp: an awfishub_* role already holds a database-level privilege; review it first'; END $$;
\endif

\echo 'database privileges before (grantee 0 is shown as PUBLIC):'
SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee)::text END AS grantee, a.privilege_type
FROM pg_catalog.pg_database d, LATERAL pg_catalog.aclexplode(coalesce(d.datacl, pg_catalog.acldefault('d', d.datdba))) a
WHERE d.datname = current_database()
ORDER BY 1, 2;

BEGIN;
DO $$
BEGIN
  EXECUTE pg_catalog.format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END $$;

SELECT NOT EXISTS (SELECT 1 FROM pg_catalog.pg_database d, LATERAL pg_catalog.aclexplode(coalesce(d.datacl, pg_catalog.acldefault('d', d.datdba))) a
                   WHERE d.datname = current_database() AND a.grantee = 0 AND a.privilege_type = 'TEMPORARY') AS public_temp_gone,
       EXISTS (SELECT 1 FROM pg_catalog.pg_database d, LATERAL pg_catalog.aclexplode(coalesce(d.datacl, pg_catalog.acldefault('d', d.datdba))) a
               WHERE d.datname = current_database() AND a.grantee = 0 AND a.privilege_type = 'CONNECT') AS public_connect_kept,
       NOT EXISTS (SELECT 1 FROM pg_catalog.pg_database d, LATERAL pg_catalog.aclexplode(d.datacl) a
                   WHERE d.datname = current_database()
                     AND a.grantee IN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname ~ '^awfishub_')
                     AND a.grantee <> d.datdba) AS still_no_awfishub_db_grants,
       NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r
                   WHERE r.rolname IN ('awfishub_app', 'awfishub_operator', 'awfishub_rbac_system')
                     AND pg_catalog.has_database_privilege(r.oid, current_database(), 'TEMPORARY')) AS groups_without_temp
\gset

\if :public_temp_gone
\else
  DO $$ BEGIN RAISE EXCEPTION 'h1-revoke-public-temp: PUBLIC still holds TEMPORARY; nothing was committed'; END $$;
\endif
\if :public_connect_kept
\else
  DO $$ BEGIN RAISE EXCEPTION 'h1-revoke-public-temp: PUBLIC lost CONNECT; nothing was committed'; END $$;
\endif
\if :still_no_awfishub_db_grants
\else
  DO $$ BEGIN RAISE EXCEPTION 'h1-revoke-public-temp: unexpected database-level grant to an awfishub_* role; nothing was committed'; END $$;
\endif
\if :groups_without_temp
\else
  DO $$ BEGIN RAISE EXCEPTION 'h1-revoke-public-temp: an awfishub_* group can still create temporary tables; nothing was committed'; END $$;
\endif
COMMIT;

\echo 'database privileges after:'
SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee)::text END AS grantee, a.privilege_type
FROM pg_catalog.pg_database d, LATERAL pg_catalog.aclexplode(d.datacl) a
WHERE d.datname = current_database()
ORDER BY 1, 2;

\echo 'h1-revoke-public-temp: PUBLIC no longer holds TEMPORARY on this database; CONNECT unchanged'
