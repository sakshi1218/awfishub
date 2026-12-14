-- Shared academic catalogue, cohorts, learners, enrollments and explicit Trainer assignments.
CREATE TABLE public."Course" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "code" text NOT NULL, "version" integer NOT NULL,
  "title" text NOT NULL, "provider" text NOT NULL, "programme" text NOT NULL, "description" text,
  "status" text NOT NULL DEFAULT 'DRAFT', "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "Course_code_version_key" UNIQUE("code","version"), CONSTRAINT "Course_version_check" CHECK("version">0),
  CONSTRAINT "Course_status_check" CHECK("status" IN ('DRAFT','ACTIVE','ARCHIVED')),
  CONSTRAINT "Course_fields_check" CHECK(length(btrim("code"))>0 AND length(btrim("title"))>0)
);
CREATE INDEX "Course_status_title_idx" ON public."Course"("status","title");

CREATE TABLE public."CourseModule" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "courseId" uuid NOT NULL REFERENCES public."Course"("id") ON DELETE RESTRICT,
  "code" text NOT NULL, "title" text NOT NULL, "sortOrder" integer NOT NULL, "status" text NOT NULL DEFAULT 'ACTIVE',
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "CourseModule_course_code_key" UNIQUE("courseId","code"),
  CONSTRAINT "CourseModule_status_check" CHECK("status" IN ('ACTIVE','ARCHIVED')),
  CONSTRAINT "CourseModule_fields_check" CHECK(length(btrim("code"))>0 AND length(btrim("title"))>0 AND "sortOrder">=0)
);
CREATE INDEX "CourseModule_course_order_idx" ON public."CourseModule"("courseId","sortOrder");

CREATE TABLE public."CourseTopic" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "moduleId" uuid NOT NULL REFERENCES public."CourseModule"("id") ON DELETE RESTRICT,
  "code" text NOT NULL, "title" text NOT NULL, "sortOrder" integer NOT NULL, "status" text NOT NULL DEFAULT 'ACTIVE',
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "CourseTopic_module_code_key" UNIQUE("moduleId","code"),
  CONSTRAINT "CourseTopic_status_check" CHECK("status" IN ('ACTIVE','ARCHIVED')),
  CONSTRAINT "CourseTopic_fields_check" CHECK(length(btrim("code"))>0 AND length(btrim("title"))>0 AND "sortOrder">=0)
);
CREATE INDEX "CourseTopic_module_order_idx" ON public."CourseTopic"("moduleId","sortOrder");

CREATE TABLE public."TrainingBatch" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "courseId" uuid NOT NULL REFERENCES public."Course"("id") ON DELETE RESTRICT,
  "code" text NOT NULL UNIQUE, "name" text NOT NULL, "startsAt" timestamptz(3) NOT NULL, "endsAt" timestamptz(3) NOT NULL,
  "status" text NOT NULL DEFAULT 'DRAFT', "createdById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "TrainingBatch_dates_check" CHECK("endsAt">"startsAt"),
  CONSTRAINT "TrainingBatch_status_check" CHECK("status" IN ('DRAFT','PLANNED','ACTIVE','COMPLETED','CANCELLED')),
  CONSTRAINT "TrainingBatch_fields_check" CHECK(length(btrim("code"))>0 AND length(btrim("name"))>0)
);
CREATE INDEX "TrainingBatch_course_status_start_idx" ON public."TrainingBatch"("courseId","status","startsAt");

CREATE TABLE public."Student" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "studentCode" text NOT NULL UNIQUE, "fullName" text NOT NULL,
  "email" text, "phone" text, "status" text NOT NULL DEFAULT 'ACTIVE',
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "Student_status_check" CHECK("status" IN ('ACTIVE','INACTIVE','ARCHIVED')),
  CONSTRAINT "Student_fields_check" CHECK(length(btrim("studentCode"))>0 AND length(btrim("fullName"))>0)
);
CREATE INDEX "Student_status_name_idx" ON public."Student"("status","fullName");

CREATE TABLE public."BatchEnrollment" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "batchId" uuid NOT NULL REFERENCES public."TrainingBatch"("id") ON DELETE RESTRICT,
  "studentId" uuid NOT NULL REFERENCES public."Student"("id") ON DELETE RESTRICT,
  "status" text NOT NULL DEFAULT 'ENROLLED', "enrolledAt" timestamptz(3) NOT NULL DEFAULT now(), "completedAt" timestamptz(3),
  "createdById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
  CONSTRAINT "BatchEnrollment_batch_student_key" UNIQUE("batchId","studentId"),
  CONSTRAINT "BatchEnrollment_batch_id_key" UNIQUE("batchId","id"),
  CONSTRAINT "BatchEnrollment_status_check" CHECK("status" IN ('ENROLLED','COMPLETED','WITHDRAWN')),
  CONSTRAINT "BatchEnrollment_completed_check" CHECK("completedAt" IS NULL OR "completedAt">="enrolledAt")
);
CREATE INDEX "BatchEnrollment_student_status_idx" ON public."BatchEnrollment"("studentId","status");
CREATE INDEX "BatchEnrollment_batch_status_idx" ON public."BatchEnrollment"("batchId","status");

CREATE TABLE public."BatchAssignment" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "batchId" uuid NOT NULL REFERENCES public."TrainingBatch"("id") ON DELETE RESTRICT,
  "employeeId" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT, "assignmentType" text NOT NULL DEFAULT 'TRAINER',
  "activeSlot" boolean DEFAULT true, "assignedById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
  "assignedAt" timestamptz(3) NOT NULL DEFAULT now(), "revokedAt" timestamptz(3),
  "revokedById" uuid REFERENCES public."Employee"("id") ON DELETE RESTRICT, "revokeReason" text,
  CONSTRAINT "BatchAssignment_active_key" UNIQUE("batchId","employeeId","assignmentType","activeSlot"),
  CONSTRAINT "BatchAssignment_type_check" CHECK("assignmentType"='TRAINER'),
  CONSTRAINT "BatchAssignment_state_check" CHECK(("revokedAt" IS NULL AND "activeSlot" IS TRUE AND "revokedById" IS NULL AND "revokeReason" IS NULL)
    OR ("revokedAt" IS NOT NULL AND "activeSlot" IS NULL AND "revokedById" IS NOT NULL AND length(btrim(coalesce("revokeReason",'')))>0))
);
CREATE INDEX "BatchAssignment_employee_active_idx" ON public."BatchAssignment"("employeeId","activeSlot");
CREATE INDEX "BatchAssignment_batch_active_idx" ON public."BatchAssignment"("batchId","activeSlot");

CREATE FUNCTION public.academic_batch_assignment_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Academic assignments are historical; revoke instead of deleting' USING ERRCODE='check_violation'; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD."activeSlot" IS NULL OR NEW."batchId"<>OLD."batchId" OR NEW."employeeId"<>OLD."employeeId"
       OR NEW."assignmentType"<>OLD."assignmentType" OR NEW."assignedById"<>OLD."assignedById" OR NEW."assignedAt"<>OLD."assignedAt"
       OR NEW."activeSlot" IS NOT NULL OR NEW."revokedAt" IS NULL OR NEW."revokedById" IS NULL OR length(btrim(coalesce(NEW."revokeReason",'')))=0 THEN
      RAISE EXCEPTION 'Academic assignment history permits revocation only' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."Employee" e JOIN public."EmployeeRole" er ON er."employeeId"=e."id"
      JOIN public."Role" r ON r."id"=er."roleId" WHERE e."id"=NEW."employeeId" AND e."status"='ACTIVE'
      AND e."isDemo"=false AND e."identityVerifiedAt" IS NOT NULL AND r."code"='TRAINER' AND r."isActive"
      AND er."activeSlot" IS TRUE AND er."revokedAt" IS NULL AND er."validFrom"<=now() AND (er."validTo" IS NULL OR er."validTo">now())) THEN
    RAISE EXCEPTION 'Batch assignee must be an active, verified employee with an active TRAINER role' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER academic_batch_assignment_guard BEFORE INSERT OR UPDATE OR DELETE ON public."BatchAssignment"
  FOR EACH ROW EXECUTE FUNCTION public.academic_batch_assignment_guard();

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC',t);
    IF pg_catalog.to_regrole('anon') IS NOT NULL THEN EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon',t); END IF;
    IF pg_catalog.to_regrole('authenticated') IS NOT NULL THEN EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated',t); END IF;
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO awfishub_app',t);
    EXECUTE format('CREATE POLICY awfishub_app_all ON public.%I FOR ALL TO awfishub_app USING (true) WITH CHECK (true)',t);
  END LOOP;
END $$;

DO $$ BEGIN
  IF pg_catalog.has_table_privilege('awfishub_app','public."Course"','DELETE')
     OR pg_catalog.has_table_privilege(pg_catalog.to_regrole('anon'),'public."Student"','SELECT')
     OR pg_catalog.has_table_privilege(pg_catalog.to_regrole('authenticated'),'public."BatchAssignment"','SELECT') THEN
    RAISE EXCEPTION 'Academic foundation privilege self-check failed';
  END IF;
END $$;
