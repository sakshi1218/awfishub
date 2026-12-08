-- Protect Prisma's migration history table from the Supabase Data API.
--
-- _prisma_migrations lives in the public schema and is created by `prisma migrate deploy`
-- before any migration runs, so it is not covered by the app-table revokes or by the
-- ALTER DEFAULT PRIVILEGES in 20261204124327_enable_rls. On Supabase it would otherwise be
-- reachable by the anon / authenticated roles.
--
-- Guarded: in Prisma's shadow database (`migrate dev`, `migrate diff --from-migrations`) the
-- table does not exist, so this migration is a no-op there. ENABLE only (never FORCE): the
-- table owner (the migration role) bypasses RLS, so Prisma keeps working. No policies and no
-- grants are created; the 28 application tables are not touched.
DO $$
DECLARE
  api_role text;
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public."_prisma_migrations" ENABLE ROW LEVEL SECURITY';

    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', '_prisma_migrations', api_role);
      END IF;
    END LOOP;
  END IF;
END $$;
