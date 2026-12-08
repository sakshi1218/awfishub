-- Wave A, A2: projects, current membership, append-only activity and review history.
--
-- "My projects" (projects.view at OWN) = the employee OWNS the project OR is a CURRENT member. ProjectMember holds current
-- membership only (a removal deletes the row); every addition and removal is recorded in ProjectActivity (MEMBER_ADD /
-- MEMBER_REMOVE), which, like ProjectReview, is append-only for every session. Authorization is in the service layer
-- (src/lib/ops/projects.ts); the triggers re-check application-supplied ids (application-bug protection only).
--
-- Database rules: ownerId is immutable; a project is created PROPOSED; status follows the approved graph
--   PROPOSED -> UNDER_REVIEW; UNDER_REVIEW -> APPROVED | REJECTED | PROPOSED (changes requested); APPROVED -> IN_PROGRESS;
--   IN_PROGRESS -> ON_HOLD | COMPLETED; ON_HOLD -> IN_PROGRESS; REJECTED and COMPLETED are final.
-- A review is written only while the project is UNDER_REVIEW, by an eligible holder of projects.manage who is not the owner.
--
-- Privileges: revoke everything, then grant exactly (Project: SELECT, INSERT, UPDATE; ProjectMember: SELECT, INSERT, DELETE;
-- ProjectActivity and ProjectReview: SELECT, INSERT). RLS enabled (not forced), per-command policies for awfishub_app.
--
-- Rollback (manual, owner, one transaction): DROP TABLE "ProjectReview", "ProjectActivity", "ProjectMember", "Project";
-- DROP FUNCTION awfishub_project_guard(), awfishub_project_review_guard(). Only before project data exists.

-- ===== 1. Preconditions =====
DO $$
BEGIN
  IF pg_catalog.to_regclass('public."Asset"') IS NULL THEN
    RAISE EXCEPTION 'projects: apply 20261212110000_assets first';
  END IF;
  IF pg_catalog.to_regclass('public."Project"') IS NOT NULL THEN
    RAISE EXCEPTION 'projects: already applied';
  END IF;
END $$;

-- ===== 2. Tables =====
CREATE TABLE public."Project" (
  "id"           uuid         NOT NULL,
  "title"        text         NOT NULL,
  "description"  text         NOT NULL,
  "ownerId"      uuid         NOT NULL,
  "departmentId" uuid,
  "status"       text         NOT NULL DEFAULT 'PROPOSED',
  "startDate"    date,
  "endDate"      date,
  "createdAt"    timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"    timestamptz(3) NOT NULL,
  CONSTRAINT "Project_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Project_status_check" CHECK ("status" IN ('PROPOSED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED')),
  CONSTRAINT "Project_text_check" CHECK (length(btrim("title")) BETWEEN 3 AND 200 AND length(btrim("description")) BETWEEN 1 AND 10000),
  CONSTRAINT "Project_dates_check" CHECK ("startDate" IS NULL OR "endDate" IS NULL OR "endDate" >= "startDate")
);
CREATE INDEX "Project_ownerId_idx" ON public."Project" ("ownerId");
CREATE INDEX "Project_departmentId_idx" ON public."Project" ("departmentId");
CREATE INDEX "Project_status_idx" ON public."Project" ("status");
ALTER TABLE public."Project" ADD CONSTRAINT "Project_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."Project" ADD CONSTRAINT "Project_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES public."Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE public."ProjectMember" (
  "id"         uuid         NOT NULL,
  "projectId"  uuid         NOT NULL,
  "employeeId" uuid         NOT NULL,
  "addedById"  uuid         NOT NULL,
  "createdAt"  timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProjectMember_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProjectMember_projectId_employeeId_key" ON public."ProjectMember" ("projectId", "employeeId");
CREATE INDEX "ProjectMember_employeeId_idx" ON public."ProjectMember" ("employeeId");
CREATE INDEX "ProjectMember_addedById_idx" ON public."ProjectMember" ("addedById");
ALTER TABLE public."ProjectMember" ADD CONSTRAINT "ProjectMember_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES public."Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."ProjectMember" ADD CONSTRAINT "ProjectMember_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."ProjectMember" ADD CONSTRAINT "ProjectMember_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE public."ProjectActivity" (
  "id"                uuid         NOT NULL,
  "projectId"         uuid         NOT NULL,
  "actorId"           uuid         NOT NULL,
  "action"            text         NOT NULL,
  "subjectEmployeeId" uuid,
  "fromStatus"        text,
  "toStatus"          text,
  "note"              text,
  "createdAt"         timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProjectActivity_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProjectActivity_action_check" CHECK ("action" IN ('CREATE', 'UPDATE', 'STATUS', 'MEMBER_ADD', 'MEMBER_REMOVE', 'REVIEW')),
  CONSTRAINT "ProjectActivity_member_check" CHECK (("action" IN ('MEMBER_ADD', 'MEMBER_REMOVE')) = ("subjectEmployeeId" IS NOT NULL)),
  CONSTRAINT "ProjectActivity_status_check" CHECK ("action" <> 'STATUS' OR ("fromStatus" IS NOT NULL AND "toStatus" IS NOT NULL AND "fromStatus" <> "toStatus"))
);
CREATE INDEX "ProjectActivity_projectId_createdAt_idx" ON public."ProjectActivity" ("projectId", "createdAt");
CREATE INDEX "ProjectActivity_actorId_idx" ON public."ProjectActivity" ("actorId");
CREATE INDEX "ProjectActivity_subjectEmployeeId_idx" ON public."ProjectActivity" ("subjectEmployeeId");
ALTER TABLE public."ProjectActivity" ADD CONSTRAINT "ProjectActivity_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES public."Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."ProjectActivity" ADD CONSTRAINT "ProjectActivity_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."ProjectActivity" ADD CONSTRAINT "ProjectActivity_subjectEmployeeId_fkey" FOREIGN KEY ("subjectEmployeeId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE public."ProjectReview" (
  "id"         uuid         NOT NULL,
  "projectId"  uuid         NOT NULL,
  "reviewerId" uuid         NOT NULL,
  "decision"   text         NOT NULL,
  "comment"    text,
  "createdAt"  timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProjectReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProjectReview_decision_check" CHECK ("decision" IN ('APPROVED', 'CHANGES_REQUESTED', 'REJECTED')),
  CONSTRAINT "ProjectReview_comment_check" CHECK ("decision" = 'APPROVED' OR length(btrim(coalesce("comment", ''))) >= 3)
);
CREATE INDEX "ProjectReview_projectId_createdAt_idx" ON public."ProjectReview" ("projectId", "createdAt");
CREATE INDEX "ProjectReview_reviewerId_idx" ON public."ProjectReview" ("reviewerId");
ALTER TABLE public."ProjectReview" ADD CONSTRAINT "ProjectReview_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES public."Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public."ProjectReview" ADD CONSTRAINT "ProjectReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ===== 3. Guards =====
CREATE FUNCTION public.awfishub_project_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'PROPOSED' THEN
      PERFORM public.rbac_fail('a project is created PROPOSED');
    END IF;
    PERFORM public.rbac_assert_eligible(NEW."ownerId", 'project owner');
    RETURN NEW;
  END IF;
  IF NEW."ownerId" IS DISTINCT FROM OLD."ownerId" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" OR NEW."id" IS DISTINCT FROM OLD."id" THEN
    PERFORM public.rbac_fail('the project owner, id and creation time are immutable');
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT ((OLD."status", NEW."status") IN (
       ('PROPOSED', 'UNDER_REVIEW'), ('UNDER_REVIEW', 'APPROVED'), ('UNDER_REVIEW', 'REJECTED'), ('UNDER_REVIEW', 'PROPOSED'),
       ('APPROVED', 'IN_PROGRESS'), ('IN_PROGRESS', 'ON_HOLD'), ('IN_PROGRESS', 'COMPLETED'), ('ON_HOLD', 'IN_PROGRESS'))) THEN
    PERFORM public.rbac_fail(pg_catalog.format('project status cannot change from %s to %s', OLD."status", NEW."status"));
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.awfishub_project_review_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  p record;
BEGIN
  SELECT pr."ownerId", pr."status" INTO p FROM public."Project" pr WHERE pr."id" = NEW."projectId" FOR SHARE;
  IF NOT FOUND THEN
    PERFORM public.rbac_fail('project does not exist');
  END IF;
  IF p."status" <> 'UNDER_REVIEW' THEN
    PERFORM public.rbac_fail('a project is reviewed only while UNDER_REVIEW');
  END IF;
  IF NEW."reviewerId" = p."ownerId" THEN
    PERFORM public.rbac_fail('a project owner cannot review their own project');
  END IF;
  PERFORM public.rbac_assert_eligible(NEW."reviewerId", 'reviewer');
  IF NOT public.rbac_holds_code(NEW."reviewerId", 'projects.manage') THEN
    PERFORM public.rbac_fail('reviewer lacks projects.manage');
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "Project_guard" BEFORE INSERT OR UPDATE ON public."Project" FOR EACH ROW EXECUTE FUNCTION public.awfishub_project_guard();
CREATE TRIGGER "Project_no_delete" BEFORE DELETE ON public."Project" FOR EACH ROW EXECUTE FUNCTION public.rbac_refuse_delete();
CREATE TRIGGER "Project_no_truncate" BEFORE TRUNCATE ON public."Project" FOR EACH STATEMENT EXECUTE FUNCTION public.rbac_refuse_delete();
CREATE TRIGGER "ProjectReview_guard" BEFORE INSERT ON public."ProjectReview" FOR EACH ROW EXECUTE FUNCTION public.awfishub_project_review_guard();
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ProjectActivity', 'ProjectReview'] LOOP
    EXECUTE pg_catalog.format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.rbac_append_only_update()', t || '_no_update', t);
    EXECUTE pg_catalog.format('CREATE TRIGGER %I BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.rbac_refuse_delete()', t || '_no_delete', t);
    EXECUTE pg_catalog.format('CREATE TRIGGER %I BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.rbac_refuse_delete()', t || '_no_truncate', t);
  END LOOP;
END $$;

-- ===== 4. Privileges: revoke everything, then grant exactly =====
REVOKE ALL ON FUNCTION public.awfishub_project_guard(), public.awfishub_project_review_guard() FROM PUBLIC;
DO $$
DECLARE
  t text;
  g text;
BEGIN
  FOREACH t IN ARRAY ARRAY['Project', 'ProjectMember', 'ProjectActivity', 'ProjectReview'] LOOP
    EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);
    FOREACH g IN ARRAY ARRAY['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = g);
      EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public.%I FROM %I', t, g);
    END LOOP;
  END LOOP;
  FOREACH g IN ARRAY ARRAY['awfishub_app', 'awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = g);
    EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION public.awfishub_project_guard(), public.awfishub_project_review_guard() FROM %I', g);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON TABLE public."Project" TO awfishub_app;
GRANT SELECT, INSERT, DELETE ON TABLE public."ProjectMember" TO awfishub_app;
GRANT SELECT, INSERT ON TABLE public."ProjectActivity", public."ProjectReview" TO awfishub_app;

-- ===== 5. Row level security =====
ALTER TABLE public."Project" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ProjectMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ProjectActivity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ProjectReview" ENABLE ROW LEVEL SECURITY;
CREATE POLICY awfishub_app_select ON public."Project" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."Project" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_update ON public."Project" AS PERMISSIVE FOR UPDATE TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."ProjectMember" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."ProjectMember" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_delete ON public."ProjectMember" AS PERMISSIVE FOR DELETE TO awfishub_app USING (true);
CREATE POLICY awfishub_app_select ON public."ProjectActivity" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."ProjectActivity" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."ProjectReview" AS PERMISSIVE FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."ProjectReview" AS PERMISSIVE FOR INSERT TO awfishub_app WITH CHECK (true);

-- ===== 6. Self-check =====
DO $$
DECLARE
  spec record;
  p text;
  g text;
  f regprocedure;
  privs text[] := ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
  app_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'awfishub_app');
  owner_oid oid := (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = current_user);
BEGIN
  IF pg_catalog.current_setting('server_version_num')::integer >= 170000 THEN privs := pg_catalog.array_append(privs, 'MAINTAIN'); END IF;
  FOR spec IN SELECT * FROM (VALUES
      ('Project',         ARRAY['SELECT', 'INSERT', 'UPDATE'], ARRAY['awfishub_app_insert:a', 'awfishub_app_select:r', 'awfishub_app_update:w']),
      ('ProjectMember',   ARRAY['SELECT', 'INSERT', 'DELETE'], ARRAY['awfishub_app_delete:d', 'awfishub_app_insert:a', 'awfishub_app_select:r']),
      ('ProjectActivity', ARRAY['SELECT', 'INSERT'],           ARRAY['awfishub_app_insert:a', 'awfishub_app_select:r']),
      ('ProjectReview',   ARRAY['SELECT', 'INSERT'],           ARRAY['awfishub_app_insert:a', 'awfishub_app_select:r'])) AS v(tbl, want, pols) LOOP
    FOREACH p IN ARRAY privs LOOP
      IF pg_catalog.has_table_privilege(app_oid, pg_catalog.format('public.%I', spec.tbl)::regclass, p) IS DISTINCT FROM (p = ANY (spec.want)) THEN
        RAISE EXCEPTION 'projects self-check: awfishub_app % on % must be %', p, spec.tbl, (p = ANY (spec.want));
      END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c, LATERAL pg_catalog.aclexplode(c.relacl) a
               WHERE c.oid = pg_catalog.format('public.%I', spec.tbl)::regclass AND a.grantee NOT IN (owner_oid, app_oid)) THEN
      RAISE EXCEPTION 'projects self-check: % has a privilege for a role other than the owner and awfishub_app', spec.tbl;
    END IF;
    FOREACH g IN ARRAY ARRAY['awfishub_operator', 'awfishub_rbac_system', 'anon', 'authenticated', 'service_role'] LOOP
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = g);
      IF pg_catalog.has_table_privilege(g, pg_catalog.format('public.%I', spec.tbl), 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        RAISE EXCEPTION 'projects self-check: % holds a privilege on %', g, spec.tbl;
      END IF;
    END LOOP;
    IF NOT (SELECT c.relrowsecurity AND NOT c.relforcerowsecurity FROM pg_catalog.pg_class c WHERE c.oid = pg_catalog.format('public.%I', spec.tbl)::regclass) THEN
      RAISE EXCEPTION 'projects self-check: RLS must be enabled and not forced on %', spec.tbl;
    END IF;
    IF (SELECT pg_catalog.array_agg(p.polname || ':' || p.polcmd::text ORDER BY p.polname) FROM pg_catalog.pg_policy p
        WHERE p.polrelid = pg_catalog.format('public.%I', spec.tbl)::regclass AND p.polpermissive AND p.polroles = ARRAY[app_oid])
       IS DISTINCT FROM spec.pols
       OR (SELECT count(*) FROM pg_catalog.pg_policy p WHERE p.polrelid = pg_catalog.format('public.%I', spec.tbl)::regclass) <> pg_catalog.cardinality(spec.pols) THEN
      RAISE EXCEPTION 'projects self-check: policies on % differ from the approved set', spec.tbl;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['public.awfishub_project_guard()'::regprocedure, 'public.awfishub_project_review_guard()'::regprocedure] LOOP
    IF (SELECT p.proacl IS NULL OR p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp'] FROM pg_catalog.pg_proc p WHERE p.oid = f)
       OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p, LATERAL pg_catalog.aclexplode(p.proacl) a WHERE p.oid = f AND a.grantee <> owner_oid) THEN
      RAISE EXCEPTION 'projects self-check: % security differs', f;
    END IF;
  END LOOP;
END $$;
