BEGIN;

-- CNS Batch 1. This is a forward migration after the 41-migration Trainer baseline.
-- The role is created but is not assigned to any employee by this migration.
SELECT pg_catalog.set_config('awfishub.rbac_catalog_change', 'on', true);

INSERT INTO public."Role" ("id", "code", "name", "description", "isProtected", "systemAssignOnly", "isActive", "createdAt", "updatedAt")
VALUES (gen_random_uuid(), 'COUNSELOR', 'Counselor', 'Assigned prospective-student inquiry management.', false, false, true, now(), now())
ON CONFLICT ("code") DO NOTHING;

INSERT INTO public."Permission" ("id", "code", "module", "action", "description", "isSensitive", "createdAt")
VALUES
 (gen_random_uuid(), 'counselor.inquiries.view', 'counselor.inquiries', 'view', 'View assigned student inquiries; organization view is separately scoped.', false, now()),
 (gen_random_uuid(), 'counselor.inquiries.create', 'counselor.inquiries', 'create', 'Create a prospective-student inquiry.', false, now()),
 (gen_random_uuid(), 'counselor.inquiries.edit', 'counselor.inquiries', 'edit', 'Edit permitted fields on an assigned inquiry.', false, now()),
 (gen_random_uuid(), 'counselor.inquiries.assign', 'counselor.inquiries', 'assign', 'Assign inquiries to verified active Counselors.', false, now()),
 (gen_random_uuid(), 'counselor.inquiries.transition', 'counselor.inquiries', 'transition', 'Apply an allowed inquiry lifecycle transition.', false, now()),
 (gen_random_uuid(), 'counselor.inquiries.archive', 'counselor.inquiries', 'archive', 'Safely archive an inquiry with a reason.', false, now())
ON CONFLICT ("code") DO NOTHING;

WITH role_permissions(role_code, permission_code, scope) AS (
 VALUES
  ('COUNSELOR','counselor.inquiries.view','OWN'),
  ('COUNSELOR','counselor.inquiries.create','OWN'),
  ('COUNSELOR','counselor.inquiries.edit','OWN'),
  ('COUNSELOR','counselor.inquiries.transition','OWN'),
  ('COUNSELOR','counselor.inquiries.archive','OWN'),
  ('FOUNDER','counselor.inquiries.view','ORG'),
  ('FOUNDER','counselor.inquiries.create','ORG'),
  ('FOUNDER','counselor.inquiries.edit','ORG'),
  ('FOUNDER','counselor.inquiries.assign','ORG'),
  ('FOUNDER','counselor.inquiries.transition','ORG'),
  ('FOUNDER','counselor.inquiries.archive','ORG'),
  -- Existing Employee personal-workspace capabilities reused by the Counselor shell.
  ('COUNSELOR','employees.view','OWN'),
  ('COUNSELOR','attendance.checkin','OWN'),
  ('COUNSELOR','attendance.view','OWN'),
  ('COUNSELOR','attendance.correction.request','OWN'),
  ('COUNSELOR','leave.request','OWN'),
  ('COUNSELOR','leave.cancel_own','OWN'),
  ('COUNSELOR','leave.view','OWN'),
  ('COUNSELOR','tasks.view','OWN'),
  ('COUNSELOR','tasks.update_assigned','OWN'),
  ('COUNSELOR','dailyreports.submit','OWN'),
  ('COUNSELOR','dailyreports.view','OWN'),
  ('COUNSELOR','notifications.view_own','OWN'),
  ('COUNSELOR','holidays.view','ORG')
)
INSERT INTO public."RolePermission" ("roleId", "permissionId", "scope")
SELECT r."id", p."id", rp.scope
FROM role_permissions rp
JOIN public."Role" r ON r."code" = rp.role_code
JOIN public."Permission" p ON p."code" = rp.permission_code
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

SELECT pg_catalog.set_config('awfishub.rbac_catalog_change', 'off', true);

CREATE TABLE public."StudentInquiry" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "reference" text NOT NULL UNIQUE,
  "prospectiveStudentName" text NOT NULL,
  "mobileNumber" text NOT NULL,
  "mobileNormalized" text NOT NULL,
  "email" text NOT NULL,
  "emailNormalized" text NOT NULL,
  "educationalQualification" text NOT NULL,
  "interestedCourse" text NOT NULL,
  "inquirySource" text NOT NULL,
  "assignedCounselorId" uuid,
  "status" text NOT NULL DEFAULT 'NEW_INQUIRY',
  "notes" text,
  "createdById" uuid NOT NULL,
  "archivedAt" timestamptz(3),
  "archivedById" uuid,
  "archiveReason" text,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "StudentInquiry_reference_check" CHECK ("reference" ~ '^INQ-[0-9]{8}-[A-F0-9]{12}$'),
  CONSTRAINT "StudentInquiry_name_check" CHECK (length(btrim("prospectiveStudentName")) BETWEEN 1 AND 200),
  CONSTRAINT "StudentInquiry_mobile_check" CHECK (length(btrim("mobileNumber")) BETWEEN 6 AND 30 AND "mobileNumber" ~ '^[0-9+() -]+$'),
  CONSTRAINT "StudentInquiry_mobile_normalized_check" CHECK ("mobileNormalized" ~ '^[0-9]{8,15}$' AND "mobileNormalized" = regexp_replace("mobileNumber", '[^0-9]', '', 'g')),
  CONSTRAINT "StudentInquiry_email_check" CHECK (length(btrim("email")) BETWEEN 3 AND 254 AND "email" ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
  CONSTRAINT "StudentInquiry_email_normalized_check" CHECK ("emailNormalized" = lower(btrim("email"))),
  CONSTRAINT "StudentInquiry_qualification_check" CHECK (length(btrim("educationalQualification")) BETWEEN 1 AND 200),
  CONSTRAINT "StudentInquiry_course_check" CHECK (length(btrim("interestedCourse")) BETWEEN 1 AND 200),
  CONSTRAINT "StudentInquiry_source_check" CHECK (length(btrim("inquirySource")) BETWEEN 1 AND 60),
  CONSTRAINT "StudentInquiry_status_check" CHECK ("status" IN ('NEW_INQUIRY','CONTACTED','COUNSELING_SCHEDULED','COUNSELED','INTERESTED','ADMISSION_PENDING','ADMITTED','NOT_INTERESTED','CLOSED')),
  CONSTRAINT "StudentInquiry_notes_check" CHECK ("notes" IS NULL OR length("notes") <= 5000),
  CONSTRAINT "StudentInquiry_archive_check" CHECK (
    ("archivedAt" IS NULL AND "archivedById" IS NULL AND "archiveReason" IS NULL) OR
    ("archivedAt" IS NOT NULL AND "archivedById" IS NOT NULL AND length(btrim(coalesce("archiveReason",''))) >= 5)
  ),
  CONSTRAINT "StudentInquiry_assignee_fkey" FOREIGN KEY ("assignedCounselorId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentInquiry_creator_fkey" FOREIGN KEY ("createdById") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentInquiry_archiver_fkey" FOREIGN KEY ("archivedById") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "StudentInquiry_assignee_status_updated_idx" ON public."StudentInquiry"("assignedCounselorId","status","updatedAt" DESC);
CREATE INDEX "StudentInquiry_status_created_idx" ON public."StudentInquiry"("status","createdAt" DESC);
CREATE INDEX "StudentInquiry_mobile_normalized_idx" ON public."StudentInquiry"("mobileNormalized");
CREATE INDEX "StudentInquiry_email_normalized_idx" ON public."StudentInquiry"("emailNormalized");

CREATE TABLE public."CounselorInquiryAssignmentHistory" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "inquiryId" uuid NOT NULL,
  "previousCounselorId" uuid,
  "newCounselorId" uuid,
  "actorId" uuid NOT NULL,
  "reason" text NOT NULL CHECK (length(btrim("reason")) >= 5),
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "CounselorInquiryAssignmentHistory_assignment_fkey" FOREIGN KEY ("inquiryId") REFERENCES public."StudentInquiry"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CounselorInquiryAssignmentHistory_previous_fkey" FOREIGN KEY ("previousCounselorId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CounselorInquiryAssignmentHistory_new_fkey" FOREIGN KEY ("newCounselorId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CounselorInquiryAssignmentHistory_actor_fkey" FOREIGN KEY ("actorId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CounselorInquiryAssignmentHistory_change_check" CHECK ("previousCounselorId" IS DISTINCT FROM "newCounselorId")
);
CREATE INDEX "CounselorInquiryAssignmentHistory_inquiry_created_idx" ON public."CounselorInquiryAssignmentHistory"("inquiryId","createdAt" DESC);
CREATE INDEX "CounselorInquiryAssignmentHistory_assignee_created_idx" ON public."CounselorInquiryAssignmentHistory"("newCounselorId","createdAt" DESC);

CREATE TABLE public."CounselorInquiryStatusHistory" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "inquiryId" uuid NOT NULL,
  "previousStatus" text,
  "newStatus" text NOT NULL,
  "actorId" uuid NOT NULL,
  "reason" text,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "CounselorInquiryStatusHistory_inquiry_fkey" FOREIGN KEY ("inquiryId") REFERENCES public."StudentInquiry"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CounselorInquiryStatusHistory_actor_fkey" FOREIGN KEY ("actorId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CounselorInquiryStatusHistory_status_check" CHECK ("newStatus" IN ('NEW_INQUIRY','CONTACTED','COUNSELING_SCHEDULED','COUNSELED','INTERESTED','ADMISSION_PENDING','ADMITTED','NOT_INTERESTED','CLOSED')),
  CONSTRAINT "CounselorInquiryStatusHistory_reason_check" CHECK ("reason" IS NULL OR length(btrim("reason")) >= 5)
);
CREATE INDEX "CounselorInquiryStatusHistory_inquiry_created_idx" ON public."CounselorInquiryStatusHistory"("inquiryId","createdAt" DESC);

CREATE TABLE public."CounselorInquiryActivity" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "inquiryId" uuid NOT NULL,
  "action" text NOT NULL,
  "actorId" uuid NOT NULL,
  "details" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "CounselorInquiryActivity_inquiry_fkey" FOREIGN KEY ("inquiryId") REFERENCES public."StudentInquiry"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CounselorInquiryActivity_actor_fkey" FOREIGN KEY ("actorId") REFERENCES public."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CounselorInquiryActivity_action_check" CHECK ("action" IN ('INQUIRY_CREATED','INQUIRY_UPDATED','INQUIRY_ASSIGNED','INQUIRY_STATUS_CHANGED','INQUIRY_ARCHIVED'))
);
CREATE INDEX "CounselorInquiryActivity_inquiry_created_idx" ON public."CounselorInquiryActivity"("inquiryId","createdAt" DESC);

CREATE FUNCTION public.counselor_inquiry_assert_actor() RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_text text; actor_id uuid;
BEGIN
  actor_text := current_setting('awfishub.counselor_actor_id', true);
  IF coalesce(actor_text,'') = '' THEN
    RAISE EXCEPTION 'Counselor inquiry actor context is required' USING ERRCODE='insufficient_privilege';
  END IF;
  BEGIN actor_id := actor_text::uuid;
  EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'Counselor inquiry actor context is invalid' USING ERRCODE='insufficient_privilege'; END;
  IF NOT EXISTS (SELECT 1 FROM public."Employee" e WHERE e."id"=actor_id AND e."status"='ACTIVE' AND NOT e."isDemo" AND e."identityVerifiedAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'Counselor inquiry actor is not an eligible employee' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN actor_id;
END $$;

CREATE FUNCTION public.counselor_inquiry_integrity_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; reason_text text; founder_actor boolean;
BEGIN
  actor_id := public.counselor_inquiry_assert_actor();
  reason_text := nullif(btrim(current_setting('awfishub.counselor_reason', true)), '');
  founder_actor := public.rbac_is_founder(actor_id);
  IF NEW."mobileNormalized" <> regexp_replace(NEW."mobileNumber", '[^0-9]', '', 'g') OR NEW."emailNormalized" <> lower(btrim(NEW."email")) THEN
    RAISE EXCEPTION 'Counselor inquiry contact normalization is invalid' USING ERRCODE='check_violation';
  END IF;
  IF TG_OP='INSERT' THEN
    IF NEW."createdById" <> actor_id OR NEW."status" <> 'NEW_INQUIRY' OR NEW."archivedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'Counselor inquiry must start as a new unarchived record for the verified actor' USING ERRCODE='check_violation';
    END IF;
    IF NEW."assignedCounselorId" IS NOT NULL THEN
      IF NEW."assignedCounselorId" <> actor_id AND NOT founder_actor THEN
        RAISE EXCEPTION 'Only a Founder may create an inquiry for another Counselor' USING ERRCODE='insufficient_privilege';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public."Employee" e JOIN public."EmployeeRole" er ON er."employeeId"=e."id"
        JOIN public."Role" r ON r."id"=er."roleId"
        WHERE e."id"=NEW."assignedCounselorId" AND e."status"='ACTIVE' AND NOT e."isDemo" AND e."identityVerifiedAt" IS NOT NULL
          AND r."code"='COUNSELOR' AND r."isActive" AND er."activeSlot" IS TRUE AND er."validFrom"<=now() AND (er."validTo" IS NULL OR er."validTo">now())
      ) THEN RAISE EXCEPTION 'Inquiry assignee must be an active verified Counselor' USING ERRCODE='check_violation'; END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF OLD."archivedAt" IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'Archived inquiries are immutable' USING ERRCODE='check_violation';
  END IF;
  IF NEW."assignedCounselorId" IS DISTINCT FROM OLD."assignedCounselorId" THEN
    IF NOT founder_actor OR length(coalesce(reason_text,'')) < 5 THEN
      RAISE EXCEPTION 'Only a Founder may assign inquiries and an assignment reason is required' USING ERRCODE='insufficient_privilege';
    END IF;
    IF NEW."assignedCounselorId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public."Employee" e JOIN public."EmployeeRole" er ON er."employeeId"=e."id"
      JOIN public."Role" r ON r."id"=er."roleId"
      WHERE e."id"=NEW."assignedCounselorId" AND e."status"='ACTIVE' AND NOT e."isDemo" AND e."identityVerifiedAt" IS NOT NULL
        AND r."code"='COUNSELOR' AND r."isActive" AND er."activeSlot" IS TRUE AND er."validFrom"<=now() AND (er."validTo" IS NULL OR er."validTo">now())
    ) THEN RAISE EXCEPTION 'Inquiry assignee must be an active verified Counselor' USING ERRCODE='check_violation'; END IF;
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF NEW."status"='ADMITTED' OR OLD."status"='ADMITTED' THEN RAISE EXCEPTION 'Admission-controlled transitions are reserved for a later batch' USING ERRCODE='check_violation'; END IF;
    IF NOT (
      (OLD."status"='NEW_INQUIRY' AND NEW."status" IN ('CONTACTED','CLOSED')) OR
      (OLD."status"='CONTACTED' AND NEW."status" IN ('COUNSELING_SCHEDULED','NOT_INTERESTED','CLOSED')) OR
      (OLD."status"='COUNSELING_SCHEDULED' AND NEW."status" IN ('COUNSELED','NOT_INTERESTED','CLOSED')) OR
      (OLD."status"='COUNSELED' AND NEW."status" IN ('INTERESTED','ADMISSION_PENDING','NOT_INTERESTED','CLOSED')) OR
      (OLD."status"='INTERESTED' AND NEW."status" IN ('COUNSELING_SCHEDULED','ADMISSION_PENDING','NOT_INTERESTED','CLOSED')) OR
      (OLD."status"='ADMISSION_PENDING' AND NEW."status" IN ('INTERESTED','NOT_INTERESTED','CLOSED')) OR
      (OLD."status" IN ('CLOSED','NOT_INTERESTED') AND NEW."status"='NEW_INQUIRY' AND founder_actor)
    ) THEN RAISE EXCEPTION 'Invalid Counselor inquiry lifecycle transition' USING ERRCODE='check_violation'; END IF;
    IF (NEW."status" IN ('CLOSED','NOT_INTERESTED') OR (OLD."status" IN ('CLOSED','NOT_INTERESTED') AND NEW."status"='NEW_INQUIRY')) AND length(coalesce(reason_text,'')) < 5 THEN
      RAISE EXCEPTION 'A reason is required for closing, declining, or reopening an inquiry' USING ERRCODE='check_violation';
    END IF;
  END IF;
  IF OLD."archivedAt" IS NULL AND NEW."archivedAt" IS NOT NULL THEN
    IF NEW."archivedById" IS DISTINCT FROM actor_id OR length(coalesce(btrim(NEW."archiveReason"),'')) < 5 THEN
      RAISE EXCEPTION 'Inquiry archival requires its verified actor and a reason' USING ERRCODE='check_violation';
    END IF;
  ELSIF OLD."archivedAt" IS NOT NULL AND NEW."archivedAt" IS NULL THEN
    RAISE EXCEPTION 'Inquiry archival cannot be reversed in Batch 1' USING ERRCODE='check_violation';
  END IF;
  NEW."updatedAt" := now();
  RETURN NEW;
END $$;

CREATE FUNCTION public.counselor_inquiry_append_history() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; reason_text text; changed_fields text[];
BEGIN
  actor_id := public.counselor_inquiry_assert_actor();
  reason_text := nullif(btrim(current_setting('awfishub.counselor_reason', true)), '');
  IF TG_OP='INSERT' THEN
    INSERT INTO public."CounselorInquiryStatusHistory" ("inquiryId","previousStatus","newStatus","actorId") VALUES (NEW."id",NULL,NEW."status",actor_id);
    INSERT INTO public."CounselorInquiryActivity" ("inquiryId","action","actorId","details") VALUES (NEW."id",'INQUIRY_CREATED',actor_id,'{}'::jsonb);
    IF NEW."assignedCounselorId" IS NOT NULL THEN
      INSERT INTO public."CounselorInquiryAssignmentHistory" ("inquiryId","previousCounselorId","newCounselorId","actorId","reason")
      VALUES (NEW."id",NULL,NEW."assignedCounselorId",actor_id,'Initial inquiry assignment');
      INSERT INTO public."CounselorInquiryActivity" ("inquiryId","action","actorId","details") VALUES (NEW."id",'INQUIRY_ASSIGNED',actor_id,jsonb_build_object('previousCounselorId',NULL,'newCounselorId',NEW."assignedCounselorId"));
    END IF;
    RETURN NULL;
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    INSERT INTO public."CounselorInquiryStatusHistory" ("inquiryId","previousStatus","newStatus","actorId","reason") VALUES (NEW."id",OLD."status",NEW."status",actor_id,reason_text);
    INSERT INTO public."CounselorInquiryActivity" ("inquiryId","action","actorId","details") VALUES (NEW."id",'INQUIRY_STATUS_CHANGED',actor_id,jsonb_build_object('previousStatus',OLD."status",'newStatus',NEW."status"));
  END IF;
  IF NEW."assignedCounselorId" IS DISTINCT FROM OLD."assignedCounselorId" THEN
    INSERT INTO public."CounselorInquiryAssignmentHistory" ("inquiryId","previousCounselorId","newCounselorId","actorId","reason")
    VALUES (NEW."id",OLD."assignedCounselorId",NEW."assignedCounselorId",actor_id,reason_text);
    INSERT INTO public."CounselorInquiryActivity" ("inquiryId","action","actorId","details") VALUES (NEW."id",'INQUIRY_ASSIGNED',actor_id,jsonb_build_object('previousCounselorId',OLD."assignedCounselorId",'newCounselorId',NEW."assignedCounselorId"));
  END IF;
  IF NEW."archivedAt" IS DISTINCT FROM OLD."archivedAt" THEN
    INSERT INTO public."CounselorInquiryActivity" ("inquiryId","action","actorId","details") VALUES (NEW."id",'INQUIRY_ARCHIVED',actor_id,jsonb_build_object('reasonRecorded',true));
  END IF;
  changed_fields := array_remove(ARRAY[
    CASE WHEN NEW."prospectiveStudentName" IS DISTINCT FROM OLD."prospectiveStudentName" THEN 'prospectiveStudentName' END,
    CASE WHEN NEW."mobileNumber" IS DISTINCT FROM OLD."mobileNumber" THEN 'mobileNumber' END,
    CASE WHEN NEW."email" IS DISTINCT FROM OLD."email" THEN 'email' END,
    CASE WHEN NEW."educationalQualification" IS DISTINCT FROM OLD."educationalQualification" THEN 'educationalQualification' END,
    CASE WHEN NEW."interestedCourse" IS DISTINCT FROM OLD."interestedCourse" THEN 'interestedCourse' END,
    CASE WHEN NEW."inquirySource" IS DISTINCT FROM OLD."inquirySource" THEN 'inquirySource' END,
    CASE WHEN NEW."notes" IS DISTINCT FROM OLD."notes" THEN 'notes' END
  ],NULL);
  IF cardinality(changed_fields)>0 THEN
    INSERT INTO public."CounselorInquiryActivity" ("inquiryId","action","actorId","details") VALUES (NEW."id",'INQUIRY_UPDATED',actor_id,jsonb_build_object('fields',to_jsonb(changed_fields)));
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION public.counselor_inquiry_history_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'Counselor inquiry history is append-only' USING ERRCODE='check_violation';
END $$;

CREATE TRIGGER "StudentInquiry_integrity_guard" BEFORE INSERT OR UPDATE ON public."StudentInquiry" FOR EACH ROW EXECUTE FUNCTION public.counselor_inquiry_integrity_guard();
CREATE TRIGGER "StudentInquiry_append_history" AFTER INSERT OR UPDATE ON public."StudentInquiry" FOR EACH ROW EXECUTE FUNCTION public.counselor_inquiry_append_history();
CREATE TRIGGER "CounselorInquiryAssignmentHistory_immutable" BEFORE UPDATE OR DELETE ON public."CounselorInquiryAssignmentHistory" FOR EACH ROW EXECUTE FUNCTION public.counselor_inquiry_history_immutable();
CREATE TRIGGER "CounselorInquiryStatusHistory_immutable" BEFORE UPDATE OR DELETE ON public."CounselorInquiryStatusHistory" FOR EACH ROW EXECUTE FUNCTION public.counselor_inquiry_history_immutable();
CREATE TRIGGER "CounselorInquiryActivity_immutable" BEFORE UPDATE OR DELETE ON public."CounselorInquiryActivity" FOR EACH ROW EXECUTE FUNCTION public.counselor_inquiry_history_immutable();

ALTER TABLE public."StudentInquiry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CounselorInquiryAssignmentHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CounselorInquiryStatusHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CounselorInquiryActivity" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public."StudentInquiry",public."CounselorInquiryAssignmentHistory",public."CounselorInquiryStatusHistory",public."CounselorInquiryActivity" FROM PUBLIC;
DO $$ BEGIN
  IF to_regrole('anon') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."StudentInquiry",public."CounselorInquiryAssignmentHistory",public."CounselorInquiryStatusHistory",public."CounselorInquiryActivity" FROM anon'; END IF;
  IF to_regrole('authenticated') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."StudentInquiry",public."CounselorInquiryAssignmentHistory",public."CounselorInquiryStatusHistory",public."CounselorInquiryActivity" FROM authenticated'; END IF;
  IF to_regrole('service_role') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON public."StudentInquiry",public."CounselorInquiryAssignmentHistory",public."CounselorInquiryStatusHistory",public."CounselorInquiryActivity" FROM service_role'; END IF;
END $$;
GRANT SELECT,INSERT,UPDATE ON public."StudentInquiry" TO awfishub_app;
GRANT SELECT,INSERT ON public."CounselorInquiryAssignmentHistory",public."CounselorInquiryStatusHistory",public."CounselorInquiryActivity" TO awfishub_app;
CREATE POLICY awfishub_app_all ON public."StudentInquiry" FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."CounselorInquiryAssignmentHistory" FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."CounselorInquiryAssignmentHistory" FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."CounselorInquiryStatusHistory" FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."CounselorInquiryStatusHistory" FOR INSERT TO awfishub_app WITH CHECK (true);
CREATE POLICY awfishub_app_select ON public."CounselorInquiryActivity" FOR SELECT TO awfishub_app USING (true);
CREATE POLICY awfishub_app_insert ON public."CounselorInquiryActivity" FOR INSERT TO awfishub_app WITH CHECK (true);

COMMIT;
