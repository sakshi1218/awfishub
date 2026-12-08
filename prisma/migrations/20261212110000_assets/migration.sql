-- Wave A, A1: asset register and custody history.
--
-- Tables: AssetCategory, Asset (current state), AssetAssignment and AssetMaintenance (append-only history).
-- Authorization is in the service layer (src/lib/ops/assets.ts): assets.manage (ORG: Admin, Founder) manages everything;
-- assets.view_own (OWN: every staff role via EMPLOYEE/ADMIN) sees only assets currently assigned to oneself. The triggers
-- below re-check the acting employee id the application supplies (application-bug protection; they cannot prove who the
-- runtime login acts for: docs/database/RBAC.md, Wave A threat model).
--
-- Privileges follow "revoke everything, then grant exactly": no DELETE or TRUNCATE for the runtime anywhere; the history
-- tables get SELECT and INSERT only and refuse UPDATE, DELETE and TRUNCATE for every session (the owner included).
-- RLS is enabled (not forced) with per-command policies for awfishub_app only. Any failed check rolls the migration back.
--
-- Rollback (manual, owner, one transaction): DROP TABLE "AssetMaintenance", "AssetAssignment", "Asset", "AssetCategory";
-- DROP FUNCTION awfishub_asset_history_guard(). Only before any asset data is entered, through the reviewed process.

-- ===== 1. Preconditions =====
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app' AND NOT rolcanlogin) THEN
    RAISE EXCEPTION 'assets: the NOLOGIN group role awfishub_app must exist (H1)';
  END IF;
  IF pg_catalog.to_regclass('public."RoleAdministrationLog"') IS NULL THEN
    RAISE EXCEPTION 'assets: apply 20261212100000_role_system_assign_only first';
  END IF;
  IF pg_catalog.to_regclass('public."Asset"') IS NOT NULL OR pg_catalog.to_regclass('public."AssetCategory"') IS NOT NULL THEN
    RAISE EXCEPTION 'assets: already applied';
  END IF;
END $$;

-- ===== 2. Tables =====
CREATE TABLE public."AssetCategory" (
  "id"          uuid         NOT NULL,
  "name"        text         NOT NULL,
  "description" text,
  "isActive"    boolean      NOT NULL DEFAULT true,
  "createdAt"   timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   timestamptz(3) NOT NULL,
  CONSTRAINT "AssetCategory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AssetCategory_name_check" CHECK (length(btrim("name")) BETWEEN 1 AND 120)
);
CREATE UNIQUE INDEX "AssetCategory_name_key" ON public."AssetCategory" ("name");

CREATE TABLE public."Asset" (
  "id"           uuid         NOT NULL,
  "assetTag"     text         NOT NULL,
  "name"         text         NOT NULL,
  "categoryId"   uuid         NOT NULL,
  "serialNumber" text,
  "status"       text         NOT NULL DEFAULT 'AVAILABLE',
  "assignedToId" uuid,
  "purchaseDate" date,
  "notes"        text,
  "createdAt"    timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"    timestamptz(3) NOT NULL,
  CONSTRAINT "Asset_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Asset_status_check" CHECK ("status" IN ('AVAILABLE', 'ASSIGNED', 'IN_REPAIR', 'RETIRED', 'LOST')),
  CONSTRAINT "Asset_holder_check" CHECK (("status" = 'ASSIGNED') = ("assignedToId" IS NOT NULL)),
  CONSTRAINT "Asset_text_check" CHECK (length(btrim("assetTag")) BETWEEN 1 AND 64 AND length(btrim("name")) BETWEEN 1 AND 200)
);
CREATE UNIQUE INDEX "Asset_assetTag_key" ON public."Asset" ("assetTag");
CREATE INDEX "Asset_categoryId_idx" ON public."Asset" ("categoryId");
CREATE INDEX "Asset_assignedToId_idx" ON public."Asset" ("assignedToId");
CREATE INDEX "Asset_status_idx" ON public."Asset" ("status");
ALTER TABLE public."Asset" ADD CONSTRAINT "Asset_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES public."AssetCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."Asset" ADD CONSTRAINT "Asset_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE public."AssetAssignment" (
  "id"             uuid         NOT NULL,
  "assetId"        uuid         NOT NULL,
  "action"         text         NOT NULL,
  "fromEmployeeId" uuid,
  "toEmployeeId"   uuid,
  "actorId"        uuid         NOT NULL,
  "note"           text,
  "createdAt"      timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssetAssignment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AssetAssignment_action_check" CHECK (
       ("action" = 'ASSIGN'   AND "fromEmployeeId" IS NULL     AND "toEmployeeId" IS NOT NULL)
    OR ("action" = 'RETURN'   AND "fromEmployeeId" IS NOT NULL AND "toEmployeeId" IS NULL)
    OR ("action" = 'TRANSFER' AND "fromEmployeeId" IS NOT NULL AND "toEmployeeId" IS NOT NULL AND "fromEmployeeId" <> "toEmployeeId"))
);
CREATE INDEX "AssetAssignment_assetId_createdAt_idx" ON public."AssetAssignment" ("assetId", "createdAt");
CREATE INDEX "AssetAssignment_fromEmployeeId_idx" ON public."AssetAssignment" ("fromEmployeeId");
CREATE INDEX "AssetAssignment_toEmployeeId_idx" ON public."AssetAssignment" ("toEmployeeId");
CREATE INDEX "AssetAssignment_actorId_idx" ON public."AssetAssignment" ("actorId");
ALTER TABLE public."AssetAssignment" ADD CONSTRAINT "AssetAssignment_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES public."Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."AssetAssignment" ADD CONSTRAINT "AssetAssignment_fromEmployeeId_fkey" FOREIGN KEY ("fromEmployeeId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."AssetAssignment" ADD CONSTRAINT "AssetAssignment_toEmployeeId_fkey" FOREIGN KEY ("toEmployeeId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."AssetAssignment" ADD CONSTRAINT "AssetAssignment_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE public."AssetMaintenance" (
  "id"         uuid         NOT NULL,
  "assetId"    uuid         NOT NULL,
  "fromStatus" text         NOT NULL,
  "toStatus"   text         NOT NULL,
  "actorId"    uuid         NOT NULL,
  "note"       text         NOT NULL,
  "createdAt"  timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssetMaintenance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AssetMaintenance_status_check" CHECK (
    "fromStatus" IN ('AVAILABLE', 'ASSIGNED', 'IN_REPAIR', 'RETIRED', 'LOST')
    AND "toStatus" IN ('AVAILABLE', 'IN_REPAIR', 'RETIRED', 'LOST') AND "fromStatus" <> "toStatus"),
  CONSTRAINT "AssetMaintenance_note_check" CHECK (length(btrim("note")) BETWEEN 3 AND 2000)
);
CREATE INDEX "AssetMaintenance_assetId_createdAt_idx" ON public."AssetMaintenance" ("assetId", "createdAt");
CREATE INDEX "AssetMaintenance_actorId_idx" ON public."AssetMaintenance" ("actorId");
ALTER TABLE public."AssetMaintenance" ADD CONSTRAINT "AssetMaintenance_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES public."Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."AssetMaintenance" ADD CONSTRAINT "AssetMaintenance_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ===== 3. History guard: the acting employee holds assets.manage; a new holder is an active, non-demo employee =====
CREATE FUNCTION public.awfishub_asset_history_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  holder record;
BEGIN
  PERFORM public.rbac_assert_eligible(NEW."actorId", 'asset actor');
  IF NOT public.rbac_holds_code(NEW."actorId", 'assets.manage') THEN
    PERFORM public.rbac_fail('asset actor lacks assets.manage');
  END IF;
  IF TG_TABLE_NAME = 'AssetAssignment' AND NEW."toEmployeeId" IS NOT NULL THEN
    SELECT e."status", e."isDemo" INTO holder FROM public."Employee" e WHERE e."id" = NEW."toEmployeeId" FOR SHARE;
    IF NOT FOUND OR holder."status" = 'INACTIVE' OR holder."isDemo" THEN
      PERFORM public.rbac_fail('assets are assigned only to active, non-demo employees');
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "AssetAssignment_guard" BEFORE INSERT ON public."AssetAssignment" FOR EACH ROW EXECUTE FUNCTION public.awfishub_asset_history_guard();
CREATE TRIGGER "AssetMaintenance_guard" BEFORE INSERT ON public."AssetMaintenance" FOR EACH ROW EXECUTE FUNCTION public.awfishub_asset_history_guard();
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['AssetAssignment', 'AssetMaintenance'] LOOP
    EXECUTE pg_catalog.format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.rbac_append_only_update()', t || '_no_update', t);
    EXECUTE pg_catalog.format('CREATE TRIGGER %I BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.rbac_refuse_delete()', t || '_no_delete', t);
    EXECUTE pg_catalog.format('CREATE TRIGGER %I BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.rbac_refuse_delete()', t || '_no_truncate', t);
  END LOOP;
END $$;

-- ===== 4. Privileges: revoke everything, then grant exactly =====
REVOKE ALL ON FUNCTION public.awfishub_asset_history_guard() FROM PUBLIC;
DO $$
DECLARE
  t text;
  g text;
BEGIN
  FOREACH t IN ARRAY ARRAY['AssetCategory', 'Asset', 'AssetAssignment', 'AssetMaintenance'] LOOP
    EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    FOREACH g IN ARRAY ARRAY['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = g);
      EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public.%I FROM %I', t, g);
    END LOOP;
  END LOOP;
  FOREACH g IN ARRAY ARRAY['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = g);
    EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION public.awfishub_asset_history_guard() FROM %I', g);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON TABLE public."AssetCategory", public."Asset" TO awfishub_app;
GRANT SELECT, INSERT ON TABLE public."AssetAssignment", public."AssetMaintenance" TO awfishub_app;

-- ===== 5. Row level security: enabled (not forced), per-command policies for awfishub_app =====
ALTER TABLE public."AssetCategory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Asset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AssetAssignment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AssetMaintenance" ENABLE ROW LEVEL SECURITY;
CREATE POLICY awfishub_app_select ON public."AssetCategory" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."AssetCategory" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_update ON public."AssetCategory" AS PERMISSIVE FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."Asset" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."Asset" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_update ON public."Asset" AS PERMISSIVE FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."AssetAssignment" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."AssetAssignment" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."AssetMaintenance" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."AssetMaintenance" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);

-- ===== 6. Self-check =====
DO $$
DECLARE
  spec record;
  p text;
  g text;
  privs text[] := ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
  app_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app');
  owner_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user);
BEGIN
  IF pg_catalog.current_setting('server_version_num')::integer >= 170000 THEN privs := pg_catalog.array_append(privs, 'MAINTAIN'); END IF;
  FOR spec IN SELECT * FROM (VALUES
      ('AssetCategory',    ARRAY['SELECT', 'INSERT', 'UPDATE'], ARRAY['awfishub_app_insert:a', 'awfishub_app_select:r', 'awfishub_app_update:w']),
      ('Asset',            ARRAY['SELECT', 'INSERT', 'UPDATE'], ARRAY['awfishub_app_insert:a', 'awfishub_app_select:r', 'awfishub_app_update:w']),
      ('AssetAssignment',  ARRAY['SELECT', 'INSERT'],           ARRAY['awfishub_app_insert:a', 'awfishub_app_select:r']),
      ('AssetMaintenance', ARRAY['SELECT', 'INSERT'],           ARRAY['awfishub_app_insert:a', 'awfishub_app_select:r'])) AS v(tbl, want, pols) LOOP
    FOREACH p IN ARRAY privs LOOP
      IF pg_catalog.has_table_privilege(app_oid, pg_catalog.format('public.%I', spec.tbl)::regclass, p) IS DISTINCT FROM (p = ANY (spec.want)) THEN
        RAISE EXCEPTION 'assets self-check: awfishub_app % on % must be %', p, spec.tbl, (p = ANY (spec.want));
      END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c, LATERAL pg_catalog.aclexplode(c.relacl) a
               WHERE c.oid = pg_catalog.format('public.%I', spec.tbl)::regclass AND a.grantee NOT IN (owner_oid, app_oid)) THEN
      RAISE EXCEPTION 'assets self-check: % has a privilege for a role other than the owner and awfishub_app', spec.tbl;
    END IF;
    FOREACH g IN ARRAY ARRAY['awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = g);
      IF pg_catalog.has_table_privilege(g, pg_catalog.format('public.%I', spec.tbl), 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        RAISE EXCEPTION 'assets self-check: % holds a privilege on %', g, spec.tbl;
      END IF;
    END LOOP;
    IF NOT (SELECT c.relrowsecurity AND NOT c.relforcerowsecurity FROM pg_catalog.pg_class c WHERE c.oid = pg_catalog.format('public.%I', spec.tbl)::regclass) THEN
      RAISE EXCEPTION 'assets self-check: RLS must be enabled and not forced on %', spec.tbl;
    END IF;
    IF (SELECT pg_catalog.array_agg(p.polname || ':' || p.polcmd::text ORDER BY p.polname) FROM pg_catalog.pg_policy p
        WHERE p.polrelid = pg_catalog.format('public.%I', spec.tbl)::regclass AND p.polpermissive AND p.polroles = ARRAY[app_oid])
       IS DISTINCT FROM spec.pols
       OR (SELECT count(*) FROM pg_catalog.pg_policy p WHERE p.polrelid = pg_catalog.format('public.%I', spec.tbl)::regclass) <> pg_catalog.cardinality(spec.pols) THEN
      RAISE EXCEPTION 'assets self-check: policies on % differ from the approved set', spec.tbl;
    END IF;
  END LOOP;
  IF (SELECT p.proacl IS NULL OR p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp']
      FROM pg_catalog.pg_proc p WHERE p.oid = 'public.awfishub_asset_history_guard()'::regprocedure)
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p, LATERAL pg_catalog.aclexplode(p.proacl) a
                WHERE p.oid = 'public.awfishub_asset_history_guard()'::regprocedure AND a.grantee <> owner_oid) THEN
    RAISE EXCEPTION 'assets self-check: guard function security differs';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'rbac\_%') <> 19 THEN
    RAISE EXCEPTION 'assets self-check: the rbac_* function set changed';
  END IF;
END $$;
