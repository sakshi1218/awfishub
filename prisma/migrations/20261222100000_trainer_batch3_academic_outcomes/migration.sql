BEGIN;
SELECT set_config('awfishub.rbac_catalog_change','on',true);

INSERT INTO public."Permission" ("id","code","module","action","description","isSensitive") VALUES
 (gen_random_uuid(),'academic.progress.view','academic','progress.view','View topic progress in academic scope.',false),
 (gen_random_uuid(),'academic.progress.update','academic','progress.update','Update topic progress in academic scope.',false),
 (gen_random_uuid(),'academic.assessments.view','academic','assessments.view','View assessments in academic scope.',false),
 (gen_random_uuid(),'academic.assessments.manage','academic','assessments.manage','Manage assigned-batch assessments.',false),
 (gen_random_uuid(),'academic.results.view','academic','results.view','View assessment results in academic scope.',false),
 (gen_random_uuid(),'academic.results.grade','academic','results.grade','Grade assessment results in academic scope.',false),
 (gen_random_uuid(),'academic.results.release','academic','results.release','Release assessment results in academic scope.',false),
 (gen_random_uuid(),'academic.reports.view','academic','reports.view','View academic reports in academic scope.',false)
ON CONFLICT ("code") DO NOTHING;

CREATE TABLE public."CourseProgress" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "enrollmentId" uuid NOT NULL REFERENCES public."BatchEnrollment"("id") ON DELETE RESTRICT,
 "topicId" uuid NOT NULL REFERENCES public."CourseTopic"("id") ON DELETE RESTRICT,
 "status" text NOT NULL DEFAULT 'NOT_STARTED' CHECK("status" IN ('NOT_STARTED','IN_PROGRESS','COMPLETED')),
 "progressPercent" integer NOT NULL DEFAULT 0 CHECK("progressPercent" BETWEEN 0 AND 100),
 "remarks" text,
 "updatedById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
 "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
 CONSTRAINT "CourseProgress_enrollment_topic_key" UNIQUE("enrollmentId","topicId"),
 CONSTRAINT "CourseProgress_status_percent_check" CHECK (("status"='NOT_STARTED' AND "progressPercent"=0) OR ("status"='IN_PROGRESS' AND "progressPercent" BETWEEN 1 AND 99) OR ("status"='COMPLETED' AND "progressPercent"=100))
);
CREATE INDEX "CourseProgress_enrollment_status_idx" ON public."CourseProgress"("enrollmentId","status");
CREATE INDEX "CourseProgress_topic_status_idx" ON public."CourseProgress"("topicId","status");

CREATE TABLE public."Assessment" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "batchId" uuid NOT NULL REFERENCES public."TrainingBatch"("id") ON DELETE RESTRICT,
 "topicId" uuid REFERENCES public."CourseTopic"("id") ON DELETE RESTRICT,
 "title" text NOT NULL, "description" text, "maxMarks" numeric(10,2) NOT NULL CHECK("maxMarks">0),
 "assessmentAt" timestamptz(3) NOT NULL, "status" text NOT NULL DEFAULT 'DRAFT' CHECK("status" IN ('DRAFT','PUBLISHED','CLOSED','ARCHIVED')),
 "createdById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
 "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
 CONSTRAINT "Assessment_title_check" CHECK(length(btrim("title")) BETWEEN 1 AND 180)
);
CREATE INDEX "Assessment_batch_status_date_idx" ON public."Assessment"("batchId","status","assessmentAt");

CREATE TABLE public."AssessmentResult" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "assessmentId" uuid NOT NULL REFERENCES public."Assessment"("id") ON DELETE RESTRICT,
 "enrollmentId" uuid NOT NULL REFERENCES public."BatchEnrollment"("id") ON DELETE RESTRICT,
 "marksObtained" numeric(10,2), "feedback" text,
 "status" text NOT NULL DEFAULT 'PENDING_REVIEW' CHECK("status" IN ('PENDING_REVIEW','GRADED','RETURNED')),
 "gradedById" uuid REFERENCES public."Employee"("id") ON DELETE RESTRICT, "gradedAt" timestamptz(3),
 "releasedAt" timestamptz(3), "releasedById" uuid REFERENCES public."Employee"("id") ON DELETE RESTRICT,
 "correctedAt" timestamptz(3), "correctedById" uuid REFERENCES public."Employee"("id") ON DELETE RESTRICT, "correctionReason" text,
 "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
 CONSTRAINT "AssessmentResult_assessment_enrollment_key" UNIQUE("assessmentId","enrollmentId"),
 CONSTRAINT "AssessmentResult_marks_nonnegative_check" CHECK("marksObtained" IS NULL OR "marksObtained">=0),
 CONSTRAINT "AssessmentResult_grade_state_check" CHECK (("status"='PENDING_REVIEW' AND "marksObtained" IS NULL AND "gradedAt" IS NULL AND "gradedById" IS NULL) OR ("status" IN ('GRADED','RETURNED') AND "marksObtained" IS NOT NULL AND "gradedAt" IS NOT NULL AND "gradedById" IS NOT NULL)),
 CONSTRAINT "AssessmentResult_release_check" CHECK("releasedAt" IS NULL OR ("status"='GRADED' AND "releasedById" IS NOT NULL)),
 CONSTRAINT "AssessmentResult_correction_check" CHECK(("correctedAt" IS NULL AND "correctedById" IS NULL AND "correctionReason" IS NULL) OR ("correctedAt" IS NOT NULL AND "correctedById" IS NOT NULL AND length(btrim(coalesce("correctionReason",'')))>=5))
);
CREATE INDEX "AssessmentResult_assessment_status_idx" ON public."AssessmentResult"("assessmentId","status");
CREATE INDEX "AssessmentResult_enrollment_graded_idx" ON public."AssessmentResult"("enrollmentId","gradedAt");

CREATE FUNCTION public.academic_outcome_integrity_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE batch_course uuid; topic_course uuid; result_max numeric; result_status text;
BEGIN
 IF TG_TABLE_NAME='CourseProgress' THEN
  SELECT b."courseId" INTO batch_course FROM public."BatchEnrollment" e JOIN public."TrainingBatch" b ON b."id"=e."batchId" WHERE e."id"=NEW."enrollmentId" AND e."status"='ENROLLED';
  SELECT m."courseId" INTO topic_course FROM public."CourseTopic" t JOIN public."CourseModule" m ON m."id"=t."moduleId" WHERE t."id"=NEW."topicId";
  IF batch_course IS NULL OR topic_course IS DISTINCT FROM batch_course THEN RAISE EXCEPTION 'Progress enrollment and topic must share course version' USING ERRCODE='check_violation'; END IF;
 ELSIF TG_TABLE_NAME='Assessment' THEN
  IF NEW."topicId" IS NOT NULL THEN
   SELECT "courseId" INTO batch_course FROM public."TrainingBatch" WHERE "id"=NEW."batchId";
   SELECT m."courseId" INTO topic_course FROM public."CourseTopic" t JOIN public."CourseModule" m ON m."id"=t."moduleId" WHERE t."id"=NEW."topicId";
   IF batch_course IS NULL OR topic_course IS DISTINCT FROM batch_course THEN RAISE EXCEPTION 'Assessment topic must belong to batch course version' USING ERRCODE='check_violation'; END IF;
  END IF;
 ELSE
  SELECT a."batchId",a."maxMarks",a."status" INTO batch_course,result_max,result_status FROM public."Assessment" a WHERE a."id"=NEW."assessmentId";
  IF NOT EXISTS(SELECT 1 FROM public."BatchEnrollment" e WHERE e."id"=NEW."enrollmentId" AND e."batchId"=batch_course AND e."status"='ENROLLED') THEN RAISE EXCEPTION 'Assessment result enrollment must be enrolled in assessment batch' USING ERRCODE='check_violation'; END IF;
  IF NEW."marksObtained" IS NOT NULL AND NEW."marksObtained">result_max THEN RAISE EXCEPTION 'Assessment marks exceed maximum' USING ERRCODE='check_violation'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "CourseProgress_integrity_guard" BEFORE INSERT OR UPDATE ON public."CourseProgress" FOR EACH ROW EXECUTE FUNCTION public.academic_outcome_integrity_guard();
CREATE TRIGGER "Assessment_integrity_guard" BEFORE INSERT OR UPDATE ON public."Assessment" FOR EACH ROW EXECUTE FUNCTION public.academic_outcome_integrity_guard();
CREATE TRIGGER "AssessmentResult_integrity_guard" BEFORE INSERT OR UPDATE ON public."AssessmentResult" FOR EACH ROW EXECUTE FUNCTION public.academic_outcome_integrity_guard();

ALTER TABLE public."CourseProgress" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Assessment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AssessmentResult" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."CourseProgress",public."Assessment",public."AssessmentResult" FROM PUBLIC;
DO $$ BEGIN
 IF to_regrole('anon') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."CourseProgress",public."Assessment",public."AssessmentResult" FROM anon'; END IF;
 IF to_regrole('authenticated') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."CourseProgress",public."Assessment",public."AssessmentResult" FROM authenticated'; END IF;
 IF to_regrole('service_role') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."CourseProgress",public."Assessment",public."AssessmentResult" FROM service_role'; END IF;
END $$;
GRANT SELECT,INSERT,UPDATE ON public."CourseProgress",public."Assessment",public."AssessmentResult" TO awfishub_app;
CREATE POLICY awfishub_app_all ON public."CourseProgress" FOR ALL TO awfishub_app USING(true) WITH CHECK(true);
CREATE POLICY awfishub_app_all ON public."Assessment" FOR ALL TO awfishub_app USING(true) WITH CHECK(true);
CREATE POLICY awfishub_app_all ON public."AssessmentResult" FOR ALL TO awfishub_app USING(true) WITH CHECK(true);

CREATE OR REPLACE FUNCTION public.academic_assigned_scope_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE permission_code text; role_code text;
BEGIN
 IF NEW."scope" <> 'ASSIGNED_BATCHES' THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='RolePermission' THEN
  SELECT p."code",r."code" INTO permission_code,role_code FROM public."Permission" p JOIN public."Role" r ON r."id"=NEW."roleId" WHERE p."id"=NEW."permissionId";
  IF role_code='TRAINER' AND permission_code=ANY(ARRAY['academic.batches.view','academic.students.view','academic.sessions.view','academic.sessions.schedule','academic.attendance.view','academic.attendance.record','academic.progress.view','academic.progress.update','academic.assessments.view','academic.assessments.manage','academic.results.view','academic.results.grade','academic.results.release','academic.reports.view']) THEN RETURN NEW; END IF;
 ELSIF TG_TABLE_NAME='EmployeePermissionGrant' THEN
  SELECT "code" INTO permission_code FROM public."Permission" WHERE "id"=NEW."permissionId"; IF permission_code LIKE 'academic.%' THEN RETURN NEW; END IF;
 ELSIF TG_TABLE_NAME='BundlePermission' THEN
  SELECT "code" INTO permission_code FROM public."Permission" WHERE "id"=NEW."permissionId"; IF permission_code LIKE 'academic.%' THEN RETURN NEW; END IF;
 END IF;
 RAISE EXCEPTION 'ASSIGNED_BATCHES is limited to approved academic permissions and TRAINER' USING ERRCODE='check_violation';
END $$;

WITH cells(role_code,permission_code,scope) AS (VALUES
 ('FOUNDER','academic.progress.view','ORG'),('FOUNDER','academic.progress.update','ORG'),('FOUNDER','academic.assessments.view','ORG'),('FOUNDER','academic.assessments.manage','ORG'),('FOUNDER','academic.results.view','ORG'),('FOUNDER','academic.results.grade','ORG'),('FOUNDER','academic.results.release','ORG'),('FOUNDER','academic.reports.view','ORG'),
 ('TRAINER','academic.progress.view','ASSIGNED_BATCHES'),('TRAINER','academic.progress.update','ASSIGNED_BATCHES'),('TRAINER','academic.assessments.view','ASSIGNED_BATCHES'),('TRAINER','academic.assessments.manage','ASSIGNED_BATCHES'),('TRAINER','academic.results.view','ASSIGNED_BATCHES'),('TRAINER','academic.results.grade','ASSIGNED_BATCHES'),('TRAINER','academic.results.release','ASSIGNED_BATCHES'),('TRAINER','academic.reports.view','ASSIGNED_BATCHES')
)
INSERT INTO public."RolePermission"("roleId","permissionId","scope") SELECT r."id",p."id",cells.scope FROM cells JOIN public."Role" r ON r."code"=cells.role_code JOIN public."Permission" p ON p."code"=cells.permission_code ON CONFLICT("roleId","permissionId") DO NOTHING;
SELECT set_config('awfishub.rbac_catalog_change','off',true);
COMMIT;
