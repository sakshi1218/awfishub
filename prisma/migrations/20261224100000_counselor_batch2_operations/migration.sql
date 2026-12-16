BEGIN;

-- CNS-004 through CNS-008. Batch 1 migrations remain immutable.
SELECT pg_catalog.set_config('awfishub.rbac_catalog_change', 'on', true);

INSERT INTO public."Permission" ("id","code","module","action","description","isSensitive","createdAt") VALUES
 (gen_random_uuid(),'counselor.sessions.view','counselor.sessions','view','View counseling sessions for currently assigned inquiries.',false,now()),
 (gen_random_uuid(),'counselor.sessions.manage','counselor.sessions','manage','Schedule and record counseling sessions for currently assigned inquiries.',false,now()),
 (gen_random_uuid(),'counselor.followups.view','counselor.followups','view','View follow-ups for currently assigned inquiries.',false,now()),
 (gen_random_uuid(),'counselor.followups.manage','counselor.followups','manage','Manage follow-ups for currently assigned inquiries.',false,now()),
 (gen_random_uuid(),'counselor.admissions.view','counselor.admissions','view','View admissions for currently assigned inquiries.',false,now()),
 (gen_random_uuid(),'counselor.admissions.manage','counselor.admissions','manage','Prepare and submit admissions for currently assigned inquiries.',false,now()),
 (gen_random_uuid(),'counselor.admissions.review','counselor.admissions','review','Review admission applications as Founder.',false,now()),
 (gen_random_uuid(),'counselor.admissions.convert','counselor.admissions','convert','Convert approved admissions into academic enrollments as Founder.',false,now()),
 (gen_random_uuid(),'counselor.oversight.view','counselor.oversight','view','View organization-wide Counselor operations as Founder.',false,now())
ON CONFLICT ("code") DO NOTHING;

WITH role_permissions(role_code,permission_code,scope) AS (VALUES
 ('COUNSELOR','counselor.sessions.view','OWN'),('COUNSELOR','counselor.sessions.manage','OWN'),
 ('COUNSELOR','counselor.followups.view','OWN'),('COUNSELOR','counselor.followups.manage','OWN'),
 ('COUNSELOR','counselor.admissions.view','OWN'),('COUNSELOR','counselor.admissions.manage','OWN'),
 ('FOUNDER','counselor.sessions.view','ORG'),('FOUNDER','counselor.sessions.manage','ORG'),
 ('FOUNDER','counselor.followups.view','ORG'),('FOUNDER','counselor.followups.manage','ORG'),
 ('FOUNDER','counselor.admissions.view','ORG'),('FOUNDER','counselor.admissions.manage','ORG'),
 ('FOUNDER','counselor.admissions.review','ORG'),('FOUNDER','counselor.admissions.convert','ORG'),
 ('FOUNDER','counselor.oversight.view','ORG')
)
INSERT INTO public."RolePermission" ("roleId","permissionId","scope")
SELECT r."id",p."id",rp.scope FROM role_permissions rp
JOIN public."Role" r ON r."code"=rp.role_code
JOIN public."Permission" p ON p."code"=rp.permission_code
ON CONFLICT ("roleId","permissionId") DO NOTHING;

SELECT pg_catalog.set_config('awfishub.rbac_catalog_change', 'off', true);

CREATE TABLE public."CounselingSession" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "inquiryId" uuid NOT NULL REFERENCES public."StudentInquiry"("id") ON DELETE RESTRICT,
 "responsibleCounselorId" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
 "createdById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
 "startsAt" timestamptz(3) NOT NULL,
 "endsAt" timestamptz(3) NOT NULL,
 "interactionMethod" text NOT NULL CHECK ("interactionMethod" IN ('PHONE','IN_PERSON','ONLINE','EMAIL','WHATSAPP','OTHER')),
 "studentRequirements" text,
 "careerInterests" text,
 "recommendedCourseId" uuid REFERENCES public."Course"("id") ON DELETE RESTRICT,
 "notes" text,
 "outcome" text,
 "nextFollowUpAt" timestamptz(3),
 "status" text NOT NULL DEFAULT 'SCHEDULED' CHECK ("status" IN ('SCHEDULED','COMPLETED','CANCELLED')),
 "cancelledAt" timestamptz(3),
 "cancellationReason" text,
 "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
 "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
 CONSTRAINT "CounselingSession_time_check" CHECK ("endsAt">"startsAt"),
 CONSTRAINT "CounselingSession_notes_size_check" CHECK (("studentRequirements" IS NULL OR length("studentRequirements")<=3000) AND ("careerInterests" IS NULL OR length("careerInterests")<=3000) AND ("notes" IS NULL OR length("notes")<=5000) AND ("outcome" IS NULL OR length("outcome")<=3000)),
 CONSTRAINT "CounselingSession_cancel_check" CHECK (("status"='CANCELLED' AND "cancelledAt" IS NOT NULL AND length(btrim(coalesce("cancellationReason",'')))>=5) OR ("status"<>'CANCELLED' AND "cancelledAt" IS NULL AND "cancellationReason" IS NULL)),
 CONSTRAINT "CounselingSession_outcome_check" CHECK ("status"<>'COMPLETED' OR length(btrim(coalesce("outcome",'')))>=1)
);
CREATE INDEX "CounselingSession_inquiry_time_idx" ON public."CounselingSession"("inquiryId","startsAt" DESC);
CREATE INDEX "CounselingSession_owner_time_status_idx" ON public."CounselingSession"("responsibleCounselorId","startsAt","status");

CREATE TABLE public."CounselorFollowUp" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "inquiryId" uuid NOT NULL REFERENCES public."StudentInquiry"("id") ON DELETE RESTRICT,
 "assignedCounselorId" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
 "createdById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
 "dueAt" timestamptz(3) NOT NULL,
 "interactionMethod" text NOT NULL CHECK ("interactionMethod" IN ('PHONE','IN_PERSON','ONLINE','EMAIL','WHATSAPP','OTHER')),
 "purpose" text NOT NULL CHECK (length(btrim("purpose")) BETWEEN 1 AND 500),
 "priority" text NOT NULL DEFAULT 'NORMAL' CHECK ("priority" IN ('LOW','NORMAL','HIGH','URGENT')),
 "notes" text,
 "status" text NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','COMPLETED','CANCELLED')),
 "outcome" text,
 "nextFollowUpAt" timestamptz(3),
 "completedAt" timestamptz(3),
 "cancelledAt" timestamptz(3),
 "cancellationReason" text,
 "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
 "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
 CONSTRAINT "CounselorFollowUp_state_check" CHECK (
  ("status"='PENDING' AND "completedAt" IS NULL AND "cancelledAt" IS NULL AND "cancellationReason" IS NULL) OR
  ("status"='COMPLETED' AND "completedAt" IS NOT NULL AND length(btrim(coalesce("outcome",'')))>=1 AND "cancelledAt" IS NULL AND "cancellationReason" IS NULL) OR
  ("status"='CANCELLED' AND "cancelledAt" IS NOT NULL AND length(btrim(coalesce("cancellationReason",'')))>=5 AND "completedAt" IS NULL)
 )
);
CREATE INDEX "CounselorFollowUp_owner_status_due_idx" ON public."CounselorFollowUp"("assignedCounselorId","status","dueAt");
CREATE INDEX "CounselorFollowUp_inquiry_due_idx" ON public."CounselorFollowUp"("inquiryId","dueAt");

CREATE TABLE public."CounselorOperationHistory" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "entityType" text NOT NULL CHECK ("entityType" IN ('SESSION','FOLLOW_UP')),
 "entityId" uuid NOT NULL,
 "inquiryId" uuid NOT NULL REFERENCES public."StudentInquiry"("id") ON DELETE RESTRICT,
 "actorId" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
 "action" text NOT NULL,
 "beforeState" jsonb,
 "afterState" jsonb,
 "reason" text,
 "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "CounselorOperationHistory_inquiry_created_idx" ON public."CounselorOperationHistory"("inquiryId","createdAt" DESC);
CREATE INDEX "CounselorOperationHistory_entity_created_idx" ON public."CounselorOperationHistory"("entityType","entityId","createdAt" DESC);

CREATE TABLE public."AdmissionApplication" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "admissionReference" text NOT NULL UNIQUE CHECK ("admissionReference" ~ '^ADM-[0-9]{8}-[A-F0-9]{12}$'),
 "inquiryId" uuid NOT NULL REFERENCES public."StudentInquiry"("id") ON DELETE RESTRICT,
 "studentName" text NOT NULL CHECK (length(btrim("studentName")) BETWEEN 1 AND 200),
 "email" text NOT NULL,
 "phone" text NOT NULL,
 "selectedCourseId" uuid NOT NULL REFERENCES public."Course"("id") ON DELETE RESTRICT,
 "proposedBatchId" uuid NOT NULL REFERENCES public."TrainingBatch"("id") ON DELETE RESTRICT,
 "assignedCounselorId" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
 "createdById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
 "status" text NOT NULL DEFAULT 'DRAFT' CHECK ("status" IN ('DRAFT','SUBMITTED','UNDER_REVIEW','APPROVED','REJECTED','CANCELLED')),
 "submittedAt" timestamptz(3),
 "reviewReason" text,
 "reviewedById" uuid REFERENCES public."Employee"("id") ON DELETE RESTRICT,
 "decisionAt" timestamptz(3),
 "cancelledAt" timestamptz(3),
 "cancellationReason" text,
 "studentId" uuid REFERENCES public."Student"("id") ON DELETE RESTRICT,
 "enrollmentId" uuid UNIQUE REFERENCES public."BatchEnrollment"("id") ON DELETE RESTRICT,
 "conversionStatus" text NOT NULL DEFAULT 'NOT_STARTED' CHECK ("conversionStatus" IN ('NOT_STARTED','COMPLETED')),
 "convertedAt" timestamptz(3),
 "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
 "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
 CONSTRAINT "AdmissionApplication_email_check" CHECK ("email" ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
 CONSTRAINT "AdmissionApplication_phone_check" CHECK (length(regexp_replace("phone",'[^0-9]','','g')) BETWEEN 8 AND 15),
 CONSTRAINT "AdmissionApplication_notes_identity_check" CHECK (length("studentName")<=200),
 CONSTRAINT "AdmissionApplication_decision_check" CHECK (
  ("status" IN ('APPROVED','REJECTED') AND "reviewedById" IS NOT NULL AND "decisionAt" IS NOT NULL AND length(btrim(coalesce("reviewReason",'')))>=5) OR
  ("status" NOT IN ('APPROVED','REJECTED') AND "decisionAt" IS NULL)
 ),
 CONSTRAINT "AdmissionApplication_cancel_check" CHECK (("status"='CANCELLED' AND "cancelledAt" IS NOT NULL AND length(btrim(coalesce("cancellationReason",'')))>=5) OR ("status"<>'CANCELLED' AND "cancelledAt" IS NULL AND "cancellationReason" IS NULL)),
 CONSTRAINT "AdmissionApplication_conversion_check" CHECK (("conversionStatus"='COMPLETED' AND "status"='APPROVED' AND "studentId" IS NOT NULL AND "enrollmentId" IS NOT NULL AND "convertedAt" IS NOT NULL) OR ("conversionStatus"='NOT_STARTED' AND "studentId" IS NULL AND "enrollmentId" IS NULL AND "convertedAt" IS NULL))
);
CREATE INDEX "AdmissionApplication_owner_status_idx" ON public."AdmissionApplication"("assignedCounselorId","status","updatedAt" DESC);
CREATE INDEX "AdmissionApplication_inquiry_status_idx" ON public."AdmissionApplication"("inquiryId","status");
CREATE INDEX "AdmissionApplication_batch_status_idx" ON public."AdmissionApplication"("proposedBatchId","status");
CREATE UNIQUE INDEX "AdmissionApplication_one_active_per_inquiry" ON public."AdmissionApplication"("inquiryId") WHERE "status" IN ('DRAFT','SUBMITTED','UNDER_REVIEW','APPROVED');

CREATE TABLE public."CounselorAdmissionHistory" (
 "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 "admissionId" uuid NOT NULL REFERENCES public."AdmissionApplication"("id") ON DELETE RESTRICT,
 "actorId" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
 "action" text NOT NULL,
 "fromStatus" text,
 "toStatus" text,
 "reason" text,
 "details" jsonb NOT NULL DEFAULT '{}'::jsonb,
 "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "CounselorAdmissionHistory_admission_created_idx" ON public."CounselorAdmissionHistory"("admissionId","createdAt" DESC);

ALTER TABLE public."CounselingSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CounselorFollowUp" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CounselorOperationHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AdmissionApplication" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CounselorAdmissionHistory" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public."CounselingSession",public."CounselorFollowUp",public."CounselorOperationHistory",public."AdmissionApplication",public."CounselorAdmissionHistory" FROM PUBLIC;
DO $$ BEGIN
 IF to_regrole('anon') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."CounselingSession",public."CounselorFollowUp",public."CounselorOperationHistory",public."AdmissionApplication",public."CounselorAdmissionHistory" FROM anon'; END IF;
 IF to_regrole('authenticated') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."CounselingSession",public."CounselorFollowUp",public."CounselorOperationHistory",public."AdmissionApplication",public."CounselorAdmissionHistory" FROM authenticated'; END IF;
 IF to_regrole('service_role') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."CounselingSession",public."CounselorFollowUp",public."CounselorOperationHistory",public."AdmissionApplication",public."CounselorAdmissionHistory" FROM service_role'; END IF;
END $$;
GRANT SELECT,INSERT,UPDATE ON public."CounselingSession",public."CounselorFollowUp",public."AdmissionApplication" TO awfishub_app;
GRANT SELECT,INSERT ON public."CounselorOperationHistory",public."CounselorAdmissionHistory" TO awfishub_app;
CREATE POLICY awfishub_app_all ON public."CounselingSession" FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."CounselorFollowUp" FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."AdmissionApplication" FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."CounselorOperationHistory" FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."CounselorOperationHistory" FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."CounselorAdmissionHistory" FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."CounselorAdmissionHistory" FOR INSERT TO awfishub_app WITH CHECK (true);

-- Functions execute as the invoking restricted role. All identifiers are schema-qualified and
-- search_path is fixed. Call privileges are revoked from PUBLIC; triggers can still invoke them.
CREATE FUNCTION public.counselor_batch2_session_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; founder_actor boolean; current_assignee uuid;
BEGIN
 actor_id:=public.counselor_inquiry_assert_actor(); founder_actor:=public.rbac_is_founder(actor_id);
 SELECT "assignedCounselorId" INTO current_assignee FROM public."StudentInquiry" WHERE "id"=NEW."inquiryId" AND "archivedAt" IS NULL FOR SHARE;
 IF current_assignee IS NULL OR current_assignee<>NEW."responsibleCounselorId" OR (NOT founder_actor AND actor_id<>current_assignee) THEN
  RAISE EXCEPTION 'Counseling session access denied for current inquiry assignment' USING ERRCODE='insufficient_privilege';
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW."status"<>'SCHEDULED' OR NEW."createdById"<>actor_id THEN RAISE EXCEPTION 'New counseling sessions must be scheduled by their verified actor' USING ERRCODE='check_violation'; END IF;
 ELSE
  IF NEW."inquiryId"<>OLD."inquiryId" OR NEW."createdById"<>OLD."createdById" OR OLD."status"<>'SCHEDULED' THEN RAISE EXCEPTION 'Completed or cancelled sessions are immutable' USING ERRCODE='check_violation'; END IF;
  IF NEW."status" NOT IN ('SCHEDULED','COMPLETED','CANCELLED') THEN RAISE EXCEPTION 'Invalid counseling session state' USING ERRCODE='check_violation'; END IF;
 END IF;
 IF NEW."status"='COMPLETED' AND (NEW."outcome" IS NULL OR length(btrim(NEW."outcome"))=0 OR NEW."endsAt">now()) THEN RAISE EXCEPTION 'Completed sessions require an outcome after the session time' USING ERRCODE='check_violation'; END IF;
 IF NEW."status"='CANCELLED' AND (NEW."cancelledAt" IS NULL OR length(btrim(coalesce(NEW."cancellationReason",'')))<5) THEN RAISE EXCEPTION 'Session cancellation requires a reason' USING ERRCODE='check_violation'; END IF;
 IF NEW."status"='SCHEDULED' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW."responsibleCounselorId"::text,0));
  IF EXISTS (SELECT 1 FROM public."CounselingSession" s WHERE s."responsibleCounselorId"=NEW."responsibleCounselorId" AND s."status"='SCHEDULED'
    AND s."startsAt"<NEW."endsAt" AND s."endsAt">NEW."startsAt" AND s."id"<>NEW."id") THEN
   RAISE EXCEPTION 'Counseling sessions for this Counselor cannot overlap' USING ERRCODE='exclusion_violation';
  END IF;
 END IF;
 IF NEW."recommendedCourseId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public."Course" c WHERE c."id"=NEW."recommendedCourseId" AND c."status" IN ('PUBLISHED','ACTIVE')) THEN RAISE EXCEPTION 'Recommended course is unavailable' USING ERRCODE='check_violation'; END IF;
 NEW."updatedAt":=now(); RETURN NEW;
END $$;

CREATE FUNCTION public.counselor_batch2_followup_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; founder_actor boolean; current_assignee uuid;
BEGIN
 actor_id:=public.counselor_inquiry_assert_actor(); founder_actor:=public.rbac_is_founder(actor_id);
 SELECT "assignedCounselorId" INTO current_assignee FROM public."StudentInquiry" WHERE "id"=NEW."inquiryId" AND "archivedAt" IS NULL FOR SHARE;
 IF current_assignee IS NULL OR current_assignee<>NEW."assignedCounselorId" OR (NOT founder_actor AND actor_id<>current_assignee) THEN
  RAISE EXCEPTION 'Follow-up access denied for current inquiry assignment' USING ERRCODE='insufficient_privilege';
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW."status"<>'PENDING' OR NEW."createdById"<>actor_id THEN RAISE EXCEPTION 'New follow-ups must start pending and be created by their verified actor' USING ERRCODE='check_violation'; END IF;
 ELSE
  IF NEW."inquiryId"<>OLD."inquiryId" OR NEW."createdById"<>OLD."createdById" OR OLD."status"<>'PENDING' THEN RAISE EXCEPTION 'Completed or cancelled follow-ups are immutable' USING ERRCODE='check_violation'; END IF;
  IF NEW."status" NOT IN ('PENDING','COMPLETED','CANCELLED') THEN RAISE EXCEPTION 'Invalid follow-up state' USING ERRCODE='check_violation'; END IF;
  IF NEW."dueAt" IS DISTINCT FROM OLD."dueAt" AND length(btrim(coalesce(current_setting('awfishub.counselor_reason',true),'')))<5 THEN RAISE EXCEPTION 'Follow-up rescheduling requires a reason' USING ERRCODE='check_violation'; END IF;
 END IF;
 IF NEW."status"='COMPLETED' AND (NEW."completedAt" IS NULL OR length(btrim(coalesce(NEW."outcome",'')))=0) THEN RAISE EXCEPTION 'Follow-up completion requires an outcome' USING ERRCODE='check_violation'; END IF;
 IF NEW."status"='CANCELLED' AND (NEW."cancelledAt" IS NULL OR length(btrim(coalesce(NEW."cancellationReason",'')))<5) THEN RAISE EXCEPTION 'Follow-up cancellation requires a reason' USING ERRCODE='check_violation'; END IF;
 NEW."updatedAt":=now(); RETURN NEW;
END $$;

CREATE FUNCTION public.counselor_batch2_operation_history() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; action_text text; entity_type text; before_state jsonb;
BEGIN
 actor_id:=public.counselor_inquiry_assert_actor(); entity_type:=CASE WHEN TG_TABLE_NAME='CounselingSession' THEN 'SESSION' ELSE 'FOLLOW_UP' END;
 IF TG_OP='INSERT' THEN action_text:='CREATED';
 ELSE
  before_state:=to_jsonb(OLD);
  IF NEW."status" IS DISTINCT FROM OLD."status" THEN action_text:=NEW."status"; ELSE action_text:='UPDATED'; END IF;
 END IF;
 INSERT INTO public."CounselorOperationHistory" ("entityType","entityId","inquiryId","actorId","action","beforeState","afterState","reason")
 VALUES(entity_type,NEW."id",NEW."inquiryId",actor_id,action_text,before_state,to_jsonb(NEW),
   CASE WHEN NEW."status"='CANCELLED' THEN NEW."cancellationReason" WHEN NEW."status"='COMPLETED' AND TG_TABLE_NAME='CounselorFollowUp' THEN NEW."outcome" ELSE nullif(btrim(current_setting('awfishub.counselor_reason',true)),'') END);
 RETURN NULL;
END $$;

CREATE FUNCTION public.counselor_batch2_admission_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; founder_actor boolean; current_assignee uuid;
BEGIN
 actor_id:=public.counselor_inquiry_assert_actor(); founder_actor:=public.rbac_is_founder(actor_id);
 SELECT "assignedCounselorId" INTO current_assignee FROM public."StudentInquiry" WHERE "id"=NEW."inquiryId" AND "archivedAt" IS NULL FOR SHARE;
 IF current_assignee IS NULL OR NEW."assignedCounselorId"<>current_assignee OR (NOT founder_actor AND actor_id<>current_assignee) THEN
  RAISE EXCEPTION 'Admission access denied for current inquiry assignment' USING ERRCODE='insufficient_privilege';
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW."status"<>'DRAFT' OR NEW."createdById"<>actor_id OR (NOT founder_actor AND NEW."assignedCounselorId"<>actor_id) THEN RAISE EXCEPTION 'Admissions must start as a verified Counselor draft' USING ERRCODE='check_violation'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public."TrainingBatch" b JOIN public."Course" c ON c."id"=b."courseId" WHERE b."id"=NEW."proposedBatchId" AND b."courseId"=NEW."selectedCourseId" AND b."status" IN ('PLANNED','ACTIVE') AND c."status" IN ('PUBLISHED','ACTIVE')) THEN RAISE EXCEPTION 'Admission course and proposed academic batch are incompatible' USING ERRCODE='check_violation'; END IF;
 ELSE
  IF NEW."inquiryId"<>OLD."inquiryId" OR NEW."admissionReference"<>OLD."admissionReference" OR NEW."createdById"<>OLD."createdById" THEN RAISE EXCEPTION 'Admission identity fields are immutable' USING ERRCODE='check_violation'; END IF;
  IF NEW."assignedCounselorId" IS DISTINCT FROM OLD."assignedCounselorId" AND NEW."assignedCounselorId"<>current_assignee THEN RAISE EXCEPTION 'Admission assignment must follow the current inquiry assignment' USING ERRCODE='check_violation'; END IF;
  IF OLD."status"<>'DRAFT' AND NOT (OLD."status"='REJECTED' AND NEW."status"='SUBMITTED') AND (NEW."studentName" IS DISTINCT FROM OLD."studentName" OR NEW."email" IS DISTINCT FROM OLD."email" OR NEW."phone" IS DISTINCT FROM OLD."phone" OR NEW."selectedCourseId" IS DISTINCT FROM OLD."selectedCourseId" OR NEW."proposedBatchId" IS DISTINCT FROM OLD."proposedBatchId") THEN RAISE EXCEPTION 'Submitted admission identity and academic selection are immutable until rejection' USING ERRCODE='check_violation'; END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
    (OLD."status"='DRAFT' AND NEW."status" IN ('SUBMITTED','CANCELLED')) OR
    (OLD."status"='SUBMITTED' AND NEW."status" IN ('UNDER_REVIEW','CANCELLED')) OR
    (OLD."status"='UNDER_REVIEW' AND NEW."status" IN ('APPROVED','REJECTED')) OR
    (OLD."status"='REJECTED' AND NEW."status" IN ('SUBMITTED','CANCELLED')) OR
    (OLD."status"='APPROVED' AND NEW."status"='CANCELLED' AND OLD."conversionStatus"='NOT_STARTED')
  ) THEN RAISE EXCEPTION 'Invalid admission lifecycle transition' USING ERRCODE='check_violation'; END IF;
  IF NEW."selectedCourseId" IS DISTINCT FROM OLD."selectedCourseId" OR NEW."proposedBatchId" IS DISTINCT FROM OLD."proposedBatchId" THEN
   IF NOT EXISTS(SELECT 1 FROM public."TrainingBatch" b JOIN public."Course" c ON c."id"=b."courseId" WHERE b."id"=NEW."proposedBatchId" AND b."courseId"=NEW."selectedCourseId" AND b."status" IN ('PLANNED','ACTIVE') AND c."status" IN ('PUBLISHED','ACTIVE')) THEN RAISE EXCEPTION 'Admission course and proposed academic batch are incompatible' USING ERRCODE='check_violation'; END IF;
  END IF;
 END IF;
 IF NEW."status"='UNDER_REVIEW' AND NOT founder_actor THEN RAISE EXCEPTION 'Only Founder may begin admission review' USING ERRCODE='insufficient_privilege'; END IF;
 IF NEW."status" IN ('APPROVED','REJECTED') THEN
  IF TG_OP='INSERT' OR OLD."status" IS DISTINCT FROM NEW."status" THEN
   IF NOT founder_actor OR NEW."reviewedById"<>actor_id OR NEW."reviewedById"=NEW."createdById" OR NEW."reviewedById"=NEW."assignedCounselorId" OR length(btrim(coalesce(NEW."reviewReason",'')))<5 OR NEW."decisionAt" IS NULL THEN
    RAISE EXCEPTION 'Founder admission decisions require an independent reviewer and reason' USING ERRCODE='insufficient_privilege';
   END IF;
  ELSIF NEW."reviewedById" IS DISTINCT FROM OLD."reviewedById" OR NEW."reviewReason" IS DISTINCT FROM OLD."reviewReason" OR NEW."decisionAt" IS DISTINCT FROM OLD."decisionAt" THEN
   RAISE EXCEPTION 'Admission decision evidence is immutable' USING ERRCODE='check_violation';
  END IF;
 END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW."status"='SUBMITTED' AND OLD."status" IS DISTINCT FROM NEW."status" THEN
   IF NOT founder_actor AND actor_id<>NEW."assignedCounselorId" THEN RAISE EXCEPTION 'Only the assigned Counselor or Founder may submit an admission' USING ERRCODE='insufficient_privilege'; END IF;
   IF NEW."submittedAt" IS NULL THEN RAISE EXCEPTION 'Admission submission timestamp is required' USING ERRCODE='check_violation'; END IF;
   IF OLD."status"='REJECTED' AND (NEW."reviewedById" IS NOT NULL OR NEW."reviewReason" IS NOT NULL OR NEW."decisionAt" IS NOT NULL) THEN RAISE EXCEPTION 'Resubmission must clear the prior decision before review' USING ERRCODE='check_violation'; END IF;
  END IF;
 END IF;
 IF NEW."status"='CANCELLED' AND (NEW."cancelledAt" IS NULL OR length(btrim(coalesce(NEW."cancellationReason",'')))<5) THEN RAISE EXCEPTION 'Admission cancellation requires a reason' USING ERRCODE='check_violation'; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW."conversionStatus" IS DISTINCT FROM OLD."conversionStatus" OR NEW."studentId" IS DISTINCT FROM OLD."studentId" OR NEW."enrollmentId" IS DISTINCT FROM OLD."enrollmentId" THEN
   IF NEW."conversionStatus"<>'COMPLETED' OR NEW."status"<>'APPROVED' OR NEW."studentId" IS NULL OR NEW."enrollmentId" IS NULL OR NEW."convertedAt" IS NULL OR current_setting('awfishub.counselor_admission_conversion_id',true) IS DISTINCT FROM NEW."id"::text OR NOT founder_actor THEN
    RAISE EXCEPTION 'Admission conversion fields require the Founder conversion workflow' USING ERRCODE='insufficient_privilege';
   END IF;
   IF NOT EXISTS(SELECT 1 FROM public."TrainingBatch" b WHERE b."id"=NEW."proposedBatchId" AND b."courseId"=NEW."selectedCourseId" AND b."status" IN ('PLANNED','ACTIVE')) OR NOT EXISTS(SELECT 1 FROM public."BatchEnrollment" e WHERE e."id"=NEW."enrollmentId" AND e."studentId"=NEW."studentId" AND e."batchId"=NEW."proposedBatchId") THEN RAISE EXCEPTION 'Proposed academic batch or enrollment is inconsistent' USING ERRCODE='check_violation'; END IF;
  END IF;
 END IF;
 NEW."updatedAt":=now(); RETURN NEW;
END $$;

CREATE FUNCTION public.counselor_batch2_admission_history() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; action_text text; old_status text; old_conversion text; old_assignee uuid; old_course uuid; old_batch uuid;
BEGIN
 actor_id:=public.counselor_inquiry_assert_actor();
 IF TG_OP='INSERT' THEN action_text:='CREATED';
 ELSE
  old_status:=OLD."status"; old_conversion:=OLD."conversionStatus"; old_assignee:=OLD."assignedCounselorId"; old_course:=OLD."selectedCourseId"; old_batch:=OLD."proposedBatchId";
  IF NEW."conversionStatus"='COMPLETED' AND old_conversion IS DISTINCT FROM NEW."conversionStatus" THEN action_text:='ENROLLMENT_CONVERTED';
  ELSIF NEW."status" IS DISTINCT FROM old_status THEN action_text:=NEW."status"; ELSE action_text:='UPDATED'; END IF;
 END IF;
 INSERT INTO public."CounselorAdmissionHistory" ("admissionId","actorId","action","fromStatus","toStatus","reason","details")
 VALUES(NEW."id",actor_id,action_text,old_status,NEW."status",
  CASE WHEN NEW."status" IN ('APPROVED','REJECTED') THEN NEW."reviewReason" WHEN NEW."status"='CANCELLED' THEN NEW."cancellationReason" ELSE nullif(btrim(current_setting('awfishub.counselor_reason',true)),'') END,
  jsonb_build_object('previousStatus',old_status,'previousAssignedCounselorId',old_assignee,'assignedCounselorId',NEW."assignedCounselorId",'previousCourseId',old_course,'courseId',NEW."selectedCourseId",'previousBatchId',old_batch,'batchId',NEW."proposedBatchId",'studentId',NEW."studentId",'enrollmentId',NEW."enrollmentId",'conversionStatus',NEW."conversionStatus"));
 RETURN NULL;
END $$;

CREATE FUNCTION public.counselor_batch2_history_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN RAISE EXCEPTION 'Counselor operation history is append-only' USING ERRCODE='check_violation'; END $$;

CREATE TRIGGER "CounselingSession_guard" BEFORE INSERT OR UPDATE ON public."CounselingSession" FOR EACH ROW EXECUTE FUNCTION public.counselor_batch2_session_guard();
CREATE TRIGGER "CounselingSession_history" AFTER INSERT OR UPDATE ON public."CounselingSession" FOR EACH ROW EXECUTE FUNCTION public.counselor_batch2_operation_history();
CREATE TRIGGER "CounselorFollowUp_guard" BEFORE INSERT OR UPDATE ON public."CounselorFollowUp" FOR EACH ROW EXECUTE FUNCTION public.counselor_batch2_followup_guard();
CREATE TRIGGER "CounselorFollowUp_history" AFTER INSERT OR UPDATE ON public."CounselorFollowUp" FOR EACH ROW EXECUTE FUNCTION public.counselor_batch2_operation_history();
CREATE TRIGGER "AdmissionApplication_guard" BEFORE INSERT OR UPDATE ON public."AdmissionApplication" FOR EACH ROW EXECUTE FUNCTION public.counselor_batch2_admission_guard();
CREATE TRIGGER "AdmissionApplication_history" AFTER INSERT OR UPDATE ON public."AdmissionApplication" FOR EACH ROW EXECUTE FUNCTION public.counselor_batch2_admission_history();
CREATE TRIGGER "CounselorOperationHistory_immutable" BEFORE UPDATE OR DELETE ON public."CounselorOperationHistory" FOR EACH ROW EXECUTE FUNCTION public.counselor_batch2_history_immutable();
CREATE TRIGGER "CounselorAdmissionHistory_immutable" BEFORE UPDATE OR DELETE ON public."CounselorAdmissionHistory" FOR EACH ROW EXECUTE FUNCTION public.counselor_batch2_history_immutable();

-- Keep prior inquiry validation unchanged except allowing the controlled, Founder-only completed conversion.
CREATE OR REPLACE FUNCTION public.counselor_inquiry_integrity_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; reason_text text; founder_actor boolean; conversion_id text;
BEGIN
 actor_id:=public.counselor_inquiry_assert_actor(); reason_text:=nullif(btrim(current_setting('awfishub.counselor_reason',true)),''); founder_actor:=public.rbac_is_founder(actor_id);
 IF NEW."mobileNormalized"<>regexp_replace(NEW."mobileNumber",'[^0-9]','','g') OR NEW."emailNormalized"<>lower(btrim(NEW."email")) THEN RAISE EXCEPTION 'Counselor inquiry contact normalization is invalid' USING ERRCODE='check_violation'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW."createdById"<>actor_id OR NEW."status"<>'NEW_INQUIRY' OR NEW."archivedAt" IS NOT NULL THEN RAISE EXCEPTION 'Counselor inquiry must start as a new unarchived record for the verified actor' USING ERRCODE='check_violation'; END IF;
  IF NEW."assignedCounselorId" IS NOT NULL THEN
   IF NEW."assignedCounselorId"<>actor_id AND NOT founder_actor THEN RAISE EXCEPTION 'Only a Founder may create an inquiry for another Counselor' USING ERRCODE='insufficient_privilege'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public."Employee" e JOIN public."EmployeeRole" er ON er."employeeId"=e."id" JOIN public."Role" r ON r."id"=er."roleId" WHERE e."id"=NEW."assignedCounselorId" AND e."status"='ACTIVE' AND NOT e."isDemo" AND e."identityVerifiedAt" IS NOT NULL AND r."code"='COUNSELOR' AND r."isActive" AND er."activeSlot" IS TRUE AND er."validFrom"<=now() AND (er."validTo" IS NULL OR er."validTo">now())) THEN RAISE EXCEPTION 'Inquiry assignee must be an active verified Counselor' USING ERRCODE='check_violation'; END IF;
  END IF;
  RETURN NEW;
 END IF;
 IF OLD."archivedAt" IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Archived inquiries are immutable' USING ERRCODE='check_violation'; END IF;
 IF NEW."assignedCounselorId" IS DISTINCT FROM OLD."assignedCounselorId" THEN
  IF NOT founder_actor OR length(coalesce(reason_text,''))<5 THEN RAISE EXCEPTION 'Only a Founder may assign inquiries and an assignment reason is required' USING ERRCODE='insufficient_privilege'; END IF;
  IF NEW."assignedCounselorId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public."Employee" e JOIN public."EmployeeRole" er ON er."employeeId"=e."id" JOIN public."Role" r ON r."id"=er."roleId" WHERE e."id"=NEW."assignedCounselorId" AND e."status"='ACTIVE' AND NOT e."isDemo" AND e."identityVerifiedAt" IS NOT NULL AND r."code"='COUNSELOR' AND r."isActive" AND er."activeSlot" IS TRUE AND er."validFrom"<=now() AND (er."validTo" IS NULL OR er."validTo">now())) THEN RAISE EXCEPTION 'Inquiry assignee must be an active verified Counselor' USING ERRCODE='check_violation'; END IF;
 END IF;
 IF NEW."status" IS DISTINCT FROM OLD."status" THEN
  IF OLD."status"='ADMITTED' THEN RAISE EXCEPTION 'Admitted inquiries are immutable' USING ERRCODE='check_violation'; END IF;
  IF NEW."status"='ADMITTED' THEN
   conversion_id:=current_setting('awfishub.counselor_admission_conversion_id',true);
   IF OLD."status"<>'ADMISSION_PENDING' OR NOT founder_actor OR conversion_id IS NULL OR NOT EXISTS(SELECT 1 FROM public."AdmissionApplication" a WHERE a."id"::text=conversion_id AND a."inquiryId"=NEW."id" AND a."status"='APPROVED' AND a."conversionStatus"='COMPLETED' AND a."studentId" IS NOT NULL AND a."enrollmentId" IS NOT NULL AND public.rbac_is_founder(a."reviewedById")) THEN RAISE EXCEPTION 'Only a completed Founder-approved enrollment conversion may admit an inquiry' USING ERRCODE='insufficient_privilege'; END IF;
  ELSIF NOT ((OLD."status"='NEW_INQUIRY' AND NEW."status" IN ('CONTACTED','CLOSED')) OR (OLD."status"='CONTACTED' AND NEW."status" IN ('COUNSELING_SCHEDULED','NOT_INTERESTED','CLOSED')) OR (OLD."status"='COUNSELING_SCHEDULED' AND NEW."status" IN ('COUNSELED','NOT_INTERESTED','CLOSED')) OR (OLD."status"='COUNSELED' AND NEW."status" IN ('INTERESTED','ADMISSION_PENDING','NOT_INTERESTED','CLOSED')) OR (OLD."status"='INTERESTED' AND NEW."status" IN ('COUNSELING_SCHEDULED','ADMISSION_PENDING','NOT_INTERESTED','CLOSED')) OR (OLD."status"='ADMISSION_PENDING' AND NEW."status" IN ('INTERESTED','NOT_INTERESTED','CLOSED')) OR (OLD."status" IN ('CLOSED','NOT_INTERESTED') AND NEW."status"='NEW_INQUIRY' AND founder_actor)) THEN RAISE EXCEPTION 'Invalid Counselor inquiry lifecycle transition' USING ERRCODE='check_violation'; END IF;
  IF (NEW."status" IN ('CLOSED','NOT_INTERESTED') OR (OLD."status" IN ('CLOSED','NOT_INTERESTED') AND NEW."status"='NEW_INQUIRY')) AND length(coalesce(reason_text,''))<5 THEN RAISE EXCEPTION 'A reason is required for closing, declining, or reopening an inquiry' USING ERRCODE='check_violation'; END IF;
 END IF;
 IF OLD."archivedAt" IS NULL AND NEW."archivedAt" IS NOT NULL THEN IF NEW."archivedById" IS DISTINCT FROM actor_id OR length(coalesce(btrim(NEW."archiveReason"),''))<5 THEN RAISE EXCEPTION 'Inquiry archival requires its verified actor and a reason' USING ERRCODE='check_violation'; END IF;
 ELSIF OLD."archivedAt" IS NOT NULL AND NEW."archivedAt" IS NULL THEN RAISE EXCEPTION 'Inquiry archival cannot be reversed in Batch 1' USING ERRCODE='check_violation'; END IF;
 NEW."updatedAt":=now(); RETURN NEW;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
 FOREACH f IN ARRAY ARRAY[
  'public.counselor_batch2_session_guard()'::regprocedure,
  'public.counselor_batch2_followup_guard()'::regprocedure,
  'public.counselor_batch2_operation_history()'::regprocedure,
  'public.counselor_batch2_admission_guard()'::regprocedure,
  'public.counselor_batch2_admission_history()'::regprocedure,
  'public.counselor_batch2_history_immutable()'::regprocedure,
  'public.counselor_inquiry_integrity_guard()'::regprocedure,
  'public.counselor_inquiry_append_history()'::regprocedure
 ] LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC',f); END LOOP;
END $$;

-- Migration self-checks fail closed before commit.
DO $$
BEGIN
 IF (SELECT count(*) FROM pg_class WHERE oid IN ('public."CounselingSession"'::regclass,'public."CounselorFollowUp"'::regclass,'public."CounselorOperationHistory"'::regclass,'public."AdmissionApplication"'::regclass,'public."CounselorAdmissionHistory"'::regclass) AND relrowsecurity)<>5 THEN RAISE EXCEPTION 'Batch 2 RLS self-check failed'; END IF;
 IF EXISTS (
  SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  WHERE p.oid IN ('public.counselor_batch2_session_guard()'::regprocedure,'public.counselor_batch2_followup_guard()'::regprocedure,'public.counselor_batch2_operation_history()'::regprocedure,'public.counselor_batch2_admission_guard()'::regprocedure,'public.counselor_batch2_admission_history()'::regprocedure,'public.counselor_batch2_history_immutable()'::regprocedure,'public.counselor_inquiry_integrity_guard()'::regprocedure,'public.counselor_inquiry_append_history()'::regprocedure)
   AND a.grantee=0 AND a.privilege_type='EXECUTE'
 ) THEN RAISE EXCEPTION 'Batch 2 trigger function PUBLIC EXECUTE self-check failed'; END IF;
 IF EXISTS (
  SELECT 1 FROM pg_proc p
  WHERE p.oid IN ('public.counselor_batch2_session_guard()'::regprocedure,'public.counselor_batch2_followup_guard()'::regprocedure,'public.counselor_batch2_operation_history()'::regprocedure,'public.counselor_batch2_admission_guard()'::regprocedure,'public.counselor_batch2_admission_history()'::regprocedure,'public.counselor_batch2_history_immutable()'::regprocedure,'public.counselor_inquiry_integrity_guard()'::regprocedure,'public.counselor_inquiry_append_history()'::regprocedure)
   AND (p.prosecdef OR NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%'))
 ) THEN RAISE EXCEPTION 'Batch 2 trigger function execution-context/search_path self-check failed'; END IF;
 IF NOT has_function_privilege('awfishub_app','public.counselor_inquiry_assert_actor()','EXECUTE') OR NOT has_function_privilege('awfishub_t_app','public.counselor_inquiry_assert_actor()','EXECUTE') THEN RAISE EXCEPTION 'Actor helper EXECUTE grant missing'; END IF;
 IF NOT has_table_privilege('awfishub_t_app','public."AdmissionApplication"','SELECT') OR has_table_privilege('awfishub_t_app','public."CounselorAdmissionHistory"','UPDATE') OR has_table_privilege('awfishub_t_app','public."CounselingSession"','DELETE') THEN RAISE EXCEPTION 'Batch 2 restricted-runtime grants self-check failed'; END IF;
END $$;

COMMIT;
