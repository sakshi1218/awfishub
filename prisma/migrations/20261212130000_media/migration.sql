-- Wave A, A3: internal media (MediaItem) and podcasts (Podcast) with a guarded publication step.
--
-- Rules enforced here for EVERY session (application bugs and direct SQL alike):
--   - the author (MediaItem.authorId) and host (Podcast.hostId) are immutable after creation, so the "publisher is not the
--     author/host" rule cannot be side-stepped by changing the author;
--   - a row is created only as DRAFT (MediaItem) or SCHEDULED (Podcast): never directly as PUBLISHED;
--   - PUBLISHED is reachable only from SUBMITTED; publishedById and publishedAt are set together in that same update and
--     never change afterwards (one-way); before publication both are NULL;
--   - the publisher is an eligible holder of media.publish and is not the author/host;
--   - title and content are frozen once published.
-- Remaining limit (documented threat model): the database cannot prove WHICH employee the runtime login acts for; a
-- compromised runtime credential could name another real holder of media.publish as publisher. The service layer always
-- sets publishedById to the verified actor and refuses publishedById/authorId/hostId/status in request bodies.
--
-- Privileges: revoke everything, then SELECT, INSERT, UPDATE for awfishub_app (no DELETE, no TRUNCATE). RLS enabled (not
-- forced), per-command policies for awfishub_app. Any failed check rolls the migration back.
--
-- Rollback (manual, owner, one transaction): DROP TABLE "Podcast", "MediaItem"; DROP FUNCTION awfishub_media_guard().
-- Only before media data exists.

-- ===== 1. Preconditions =====
DO $$
BEGIN
  IF pg_catalog.to_regclass('public."Project"') IS NULL THEN
    RAISE EXCEPTION 'media: apply 20261212120000_projects first';
  END IF;
  IF pg_catalog.to_regclass('public."MediaItem"') IS NOT NULL OR pg_catalog.to_regclass('public."Podcast"') IS NOT NULL THEN
    RAISE EXCEPTION 'media: already applied';
  END IF;
END $$;

-- ===== 2. Tables =====
CREATE TABLE public."MediaItem" (
  "id"            uuid         NOT NULL,
  "title"         text         NOT NULL,
  "type"          text         NOT NULL,
  "summary"       text,
  "body"          text         NOT NULL,
  "url"           text,
  "authorId"      uuid         NOT NULL,
  "status"        text         NOT NULL DEFAULT 'DRAFT',
  "submittedAt"   timestamptz(3),
  "publishedAt"   timestamptz(3),
  "publishedById" uuid,
  "archivedAt"    timestamptz(3),
  "createdAt"     timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     timestamptz(3) NOT NULL,
  CONSTRAINT "MediaItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MediaItem_type_check" CHECK ("type" IN ('ARTICLE', 'VIDEO', 'IMAGE', 'ANNOUNCEMENT', 'OTHER')),
  CONSTRAINT "MediaItem_status_check" CHECK ("status" IN ('DRAFT', 'SUBMITTED', 'PUBLISHED', 'ARCHIVED')),
  CONSTRAINT "MediaItem_publication_check" CHECK (
    ("status" IN ('PUBLISHED', 'ARCHIVED')) = ("publishedAt" IS NOT NULL)
    AND ("publishedAt" IS NULL) = ("publishedById" IS NULL)
    AND ("publishedById" IS NULL OR "publishedById" <> "authorId")),
  CONSTRAINT "MediaItem_text_check" CHECK (length(btrim("title")) BETWEEN 3 AND 200 AND length("body") BETWEEN 1 AND 50000)
);
CREATE INDEX "MediaItem_authorId_idx" ON public."MediaItem" ("authorId");
CREATE INDEX "MediaItem_status_publishedAt_idx" ON public."MediaItem" ("status", "publishedAt");
CREATE INDEX "MediaItem_publishedById_idx" ON public."MediaItem" ("publishedById");
ALTER TABLE public."MediaItem" ADD CONSTRAINT "MediaItem_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."MediaItem" ADD CONSTRAINT "MediaItem_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE public."Podcast" (
  "id"            uuid         NOT NULL,
  "title"         text         NOT NULL,
  "description"   text,
  "hostId"        uuid         NOT NULL,
  "status"        text         NOT NULL DEFAULT 'SCHEDULED',
  "scheduledAt"   timestamptz(3),
  "recordingUrl"  text,
  "recordedAt"    timestamptz(3),
  "submittedAt"   timestamptz(3),
  "publishedAt"   timestamptz(3),
  "publishedById" uuid,
  "cancelledAt"   timestamptz(3),
  "createdAt"     timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     timestamptz(3) NOT NULL,
  CONSTRAINT "Podcast_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Podcast_status_check" CHECK ("status" IN ('SCHEDULED', 'RECORDED', 'SUBMITTED', 'PUBLISHED', 'CANCELLED')),
  CONSTRAINT "Podcast_publication_check" CHECK (
    ("status" = 'PUBLISHED') = ("publishedAt" IS NOT NULL)
    AND ("publishedAt" IS NULL) = ("publishedById" IS NULL)
    AND ("publishedById" IS NULL OR "publishedById" <> "hostId")),
  CONSTRAINT "Podcast_text_check" CHECK (length(btrim("title")) BETWEEN 3 AND 200)
);
CREATE INDEX "Podcast_hostId_idx" ON public."Podcast" ("hostId");
CREATE INDEX "Podcast_status_publishedAt_idx" ON public."Podcast" ("status", "publishedAt");
CREATE INDEX "Podcast_publishedById_idx" ON public."Podcast" ("publishedById");
ALTER TABLE public."Podcast" ADD CONSTRAINT "Podcast_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."Podcast" ADD CONSTRAINT "Podcast_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ===== 3. Publication guard (both tables) =====
CREATE FUNCTION public.awfishub_media_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  is_item boolean := TG_TABLE_NAME = 'MediaItem';
  creator_col text := CASE WHEN TG_TABLE_NAME = 'MediaItem' THEN 'authorId' ELSE 'hostId' END;
  n jsonb := to_jsonb(NEW);
  o jsonb;
  frozen text[] := CASE WHEN TG_TABLE_NAME = 'MediaItem' THEN ARRAY['title', 'type', 'summary', 'body', 'url']
                        ELSE ARRAY['title', 'description', 'recordingUrl'] END;
  k text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> (CASE WHEN is_item THEN 'DRAFT' ELSE 'SCHEDULED' END) THEN
      PERFORM public.rbac_fail(pg_catalog.format('a %s is created as %s', TG_TABLE_NAME, CASE WHEN is_item THEN 'DRAFT' ELSE 'SCHEDULED' END));
    END IF;
    IF NEW."publishedAt" IS NOT NULL OR NEW."publishedById" IS NOT NULL THEN
      PERFORM public.rbac_fail('publication fields are set only by the publication step');
    END IF;
    PERFORM public.rbac_assert_eligible((n->>creator_col)::uuid, CASE WHEN is_item THEN 'author' ELSE 'host' END);
    RETURN NEW;
  END IF;

  o := to_jsonb(OLD);
  IF n->>creator_col IS DISTINCT FROM o->>creator_col OR NEW."id" IS DISTINCT FROM OLD."id" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    PERFORM public.rbac_fail(pg_catalog.format('the %s, id and creation time are immutable', CASE WHEN is_item THEN 'author' ELSE 'host' END));
  END IF;

  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
       (is_item AND (OLD."status", NEW."status") IN (
          ('DRAFT', 'SUBMITTED'), ('SUBMITTED', 'DRAFT'), ('SUBMITTED', 'PUBLISHED'), ('PUBLISHED', 'ARCHIVED')))
    OR (NOT is_item AND (OLD."status", NEW."status") IN (
          ('SCHEDULED', 'RECORDED'), ('SCHEDULED', 'CANCELLED'), ('RECORDED', 'SUBMITTED'), ('RECORDED', 'CANCELLED'),
          ('SUBMITTED', 'RECORDED'), ('SUBMITTED', 'PUBLISHED')))) THEN
    PERFORM public.rbac_fail(pg_catalog.format('%s status cannot change from %s to %s', TG_TABLE_NAME, OLD."status", NEW."status"));
  END IF;

  IF OLD."publishedAt" IS NOT NULL THEN
    -- One-way: once published, the publication fields and the content never change.
    IF NEW."publishedAt" IS DISTINCT FROM OLD."publishedAt" OR NEW."publishedById" IS DISTINCT FROM OLD."publishedById" THEN
      PERFORM public.rbac_fail('publication fields are immutable once set');
    END IF;
    FOREACH k IN ARRAY frozen LOOP
      IF n->k IS DISTINCT FROM o->k THEN
        PERFORM public.rbac_fail('published content is immutable');
      END IF;
    END LOOP;
  ELSIF NEW."status" = 'PUBLISHED' THEN
    -- The publication step itself: SUBMITTED -> PUBLISHED (the transition list above admits no other way in).
    IF NEW."publishedAt" IS NULL OR NEW."publishedById" IS NULL THEN
      PERFORM public.rbac_fail('publishing sets publishedAt and publishedById together');
    END IF;
    IF NEW."publishedById"::text = n->>creator_col THEN
      PERFORM public.rbac_fail(pg_catalog.format('the %s cannot publish their own work', CASE WHEN is_item THEN 'author' ELSE 'host' END));
    END IF;
    PERFORM public.rbac_assert_eligible(NEW."publishedById", 'publisher');
    IF NOT public.rbac_holds_code(NEW."publishedById", 'media.publish') THEN
      PERFORM public.rbac_fail('publisher lacks media.publish');
    END IF;
  ELSIF NEW."publishedAt" IS NOT NULL OR NEW."publishedById" IS NOT NULL THEN
    PERFORM public.rbac_fail('publication fields are set only by the publication step');
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "MediaItem_guard" BEFORE INSERT OR UPDATE ON public."MediaItem" FOR EACH ROW EXECUTE FUNCTION public.awfishub_media_guard();
CREATE TRIGGER "Podcast_guard" BEFORE INSERT OR UPDATE ON public."Podcast" FOR EACH ROW EXECUTE FUNCTION public.awfishub_media_guard();
CREATE TRIGGER "MediaItem_no_delete" BEFORE DELETE ON public."MediaItem" FOR EACH ROW EXECUTE FUNCTION public.rbac_refuse_delete();
CREATE TRIGGER "MediaItem_no_truncate" BEFORE TRUNCATE ON public."MediaItem" FOR EACH STATEMENT EXECUTE FUNCTION public.rbac_refuse_delete();
CREATE TRIGGER "Podcast_no_delete" BEFORE DELETE ON public."Podcast" FOR EACH ROW EXECUTE FUNCTION public.rbac_refuse_delete();
CREATE TRIGGER "Podcast_no_truncate" BEFORE TRUNCATE ON public."Podcast" FOR EACH STATEMENT EXECUTE FUNCTION public.rbac_refuse_delete();

-- ===== 4. Privileges: revoke everything, then grant exactly =====
REVOKE ALL ON FUNCTION public.awfishub_media_guard() FROM PUBLIC;
DO $$
DECLARE
  t text;
  g text;
BEGIN
  FOREACH t IN ARRAY ARRAY['MediaItem', 'Podcast'] LOOP
    EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    FOREACH g IN ARRAY ARRAY['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = g);
      EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public.%I FROM %I', t, g);
    END LOOP;
  END LOOP;
  FOREACH g IN ARRAY ARRAY['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = g);
    EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION public.awfishub_media_guard() FROM %I', g);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON TABLE public."MediaItem", public."Podcast" TO awfishub_app;

-- ===== 5. Row level security =====
ALTER TABLE public."MediaItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Podcast" ENABLE ROW LEVEL SECURITY;
CREATE POLICY awfishub_app_select ON public."MediaItem" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."MediaItem" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_update ON public."MediaItem" AS PERMISSIVE FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."Podcast" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."Podcast" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_update ON public."Podcast" AS PERMISSIVE FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);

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
      ('MediaItem', ARRAY['SELECT', 'INSERT', 'UPDATE'], ARRAY['awfishub_app_insert:a', 'awfishub_app_select:r', 'awfishub_app_update:w']),
      ('Podcast',   ARRAY['SELECT', 'INSERT', 'UPDATE'], ARRAY['awfishub_app_insert:a', 'awfishub_app_select:r', 'awfishub_app_update:w'])) AS v(tbl, want, pols) LOOP
    FOREACH p IN ARRAY privs LOOP
      IF pg_catalog.has_table_privilege(app_oid, pg_catalog.format('public.%I', spec.tbl)::regclass, p) IS DISTINCT FROM (p = ANY (spec.want)) THEN
        RAISE EXCEPTION 'media self-check: awfishub_app % on % must be %', p, spec.tbl, (p = ANY (spec.want));
      END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c, LATERAL pg_catalog.aclexplode(c.relacl) a
               WHERE c.oid = pg_catalog.format('public.%I', spec.tbl)::regclass AND a.grantee NOT IN (owner_oid, app_oid)) THEN
      RAISE EXCEPTION 'media self-check: % has a privilege for a role other than the owner and awfishub_app', spec.tbl;
    END IF;
    FOREACH g IN ARRAY ARRAY['awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = g);
      IF pg_catalog.has_table_privilege(g, pg_catalog.format('public.%I', spec.tbl), 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        RAISE EXCEPTION 'media self-check: % holds a privilege on %', g, spec.tbl;
      END IF;
    END LOOP;
    IF NOT (SELECT c.relrowsecurity AND NOT c.relforcerowsecurity FROM pg_catalog.pg_class c WHERE c.oid = pg_catalog.format('public.%I', spec.tbl)::regclass) THEN
      RAISE EXCEPTION 'media self-check: RLS must be enabled and not forced on %', spec.tbl;
    END IF;
    IF (SELECT pg_catalog.array_agg(p.polname || ':' || p.polcmd::text ORDER BY p.polname) FROM pg_catalog.pg_policy p
        WHERE p.polrelid = pg_catalog.format('public.%I', spec.tbl)::regclass AND p.polpermissive AND p.polroles = ARRAY[app_oid])
       IS DISTINCT FROM spec.pols
       OR (SELECT count(*) FROM pg_catalog.pg_policy p WHERE p.polrelid = pg_catalog.format('public.%I', spec.tbl)::regclass) <> pg_catalog.cardinality(spec.pols) THEN
      RAISE EXCEPTION 'media self-check: policies on % differ from the approved set', spec.tbl;
    END IF;
  END LOOP;
  IF (SELECT p.proacl IS NULL OR p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp']
      FROM pg_catalog.pg_proc p WHERE p.oid = 'public.awfishub_media_guard()'::regprocedure)
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p, LATERAL pg_catalog.aclexplode(p.proacl) a
                WHERE p.oid = 'public.awfishub_media_guard()'::regprocedure AND a.grantee <> owner_oid) THEN
    RAISE EXCEPTION 'media self-check: guard function security differs';
  END IF;
END $$;
