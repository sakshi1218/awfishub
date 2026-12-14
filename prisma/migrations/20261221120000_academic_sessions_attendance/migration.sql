-- Regular academic sessions and attendance. FDP/STP data remains on its separate legacy model.
CREATE TABLE public."TrainingSession" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "batchId" uuid NOT NULL REFERENCES public."TrainingBatch"("id") ON DELETE RESTRICT,
  "topicId" uuid REFERENCES public."CourseTopic"("id") ON DELETE RESTRICT,
  "title" text NOT NULL, "startsAt" timestamptz(3) NOT NULL, "endsAt" timestamptz(3) NOT NULL,
  "locationOrLink" text, "deliveryMode" text NOT NULL, "status" text NOT NULL DEFAULT 'SCHEDULED',
  "createdById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT "TrainingSession_batch_id_key" UNIQUE("batchId","id"),
  CONSTRAINT "TrainingSession_dates_check" CHECK("endsAt">"startsAt"),
  CONSTRAINT "TrainingSession_status_check" CHECK("status" IN ('SCHEDULED','IN_PROGRESS','COMPLETED','CANCELLED')),
  CONSTRAINT "TrainingSession_delivery_check" CHECK("deliveryMode" IN ('IN_PERSON','ONLINE','HYBRID')),
  CONSTRAINT "TrainingSession_fields_check" CHECK(length(btrim("title"))>0 AND ("locationOrLink" IS NULL OR length(btrim("locationOrLink"))<=2048))
);
CREATE INDEX "TrainingSession_batch_start_status_idx" ON public."TrainingSession"("batchId","startsAt","status");
CREATE INDEX "TrainingSession_topic_start_idx" ON public."TrainingSession"("topicId","startsAt");

CREATE TABLE public."StudentAttendance" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "sessionId" uuid NOT NULL, "enrollmentId" uuid NOT NULL,
  "status" text NOT NULL, "markedAt" timestamptz(3) NOT NULL DEFAULT now(),
  "markedById" uuid NOT NULL REFERENCES public."Employee"("id") ON DELETE RESTRICT,
  "correctedAt" timestamptz(3), "correctedById" uuid REFERENCES public."Employee"("id") ON DELETE RESTRICT,
  "correctionReason" text,
  CONSTRAINT "StudentAttendance_session_enrollment_key" UNIQUE("sessionId","enrollmentId"),
  CONSTRAINT "StudentAttendance_session_fk" FOREIGN KEY("sessionId") REFERENCES public."TrainingSession"("id") ON DELETE RESTRICT,
  CONSTRAINT "StudentAttendance_enrollment_fk" FOREIGN KEY("enrollmentId") REFERENCES public."BatchEnrollment"("id") ON DELETE RESTRICT,
  CONSTRAINT "StudentAttendance_status_check" CHECK("status" IN ('PRESENT','ABSENT','LATE','EXCUSED')),
  CONSTRAINT "StudentAttendance_correction_check" CHECK(("correctedAt" IS NULL AND "correctedById" IS NULL AND "correctionReason" IS NULL)
    OR ("correctedAt" IS NOT NULL AND "correctedById" IS NOT NULL AND length(btrim(coalesce("correctionReason",'')))>0))
);
CREATE INDEX "StudentAttendance_session_status_idx" ON public."StudentAttendance"("sessionId","status");
CREATE INDEX "StudentAttendance_enrollment_marked_idx" ON public."StudentAttendance"("enrollmentId","markedAt");

CREATE FUNCTION public.academic_course_freeze_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE course_id uuid;
BEGIN
  IF TG_TABLE_NAME='Course' THEN course_id:=CASE WHEN TG_OP='DELETE' THEN OLD."id" ELSE NEW."id" END;
  ELSIF TG_TABLE_NAME='CourseModule' THEN
    IF TG_OP='INSERT' THEN course_id:=NEW."courseId";
    ELSE SELECT "courseId" INTO course_id FROM public."CourseModule" WHERE "id"=OLD."id"; END IF;
  ELSE
    IF TG_OP='INSERT' THEN SELECT "courseId" INTO course_id FROM public."CourseModule" WHERE "id"=NEW."moduleId";
    ELSE
      SELECT m."courseId" INTO course_id FROM public."CourseTopic" t JOIN public."CourseModule" m ON m."id"=t."moduleId" WHERE t."id"=OLD."id";
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public."TrainingBatch" b WHERE b."courseId"=course_id AND b."status"='ACTIVE') THEN
    RAISE EXCEPTION 'Course version and curriculum are immutable while used by an active batch' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER academic_course_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public."Course"
  FOR EACH ROW EXECUTE FUNCTION public.academic_course_freeze_guard();
CREATE TRIGGER academic_module_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public."CourseModule"
  FOR EACH ROW EXECUTE FUNCTION public.academic_course_freeze_guard();
CREATE TRIGGER academic_topic_freeze_guard BEFORE INSERT OR UPDATE OR DELETE ON public."CourseTopic"
  FOR EACH ROW EXECUTE FUNCTION public.academic_course_freeze_guard();

CREATE FUNCTION public.academic_session_topic_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."topicId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public."TrainingBatch" b JOIN public."CourseModule" m ON m."courseId"=b."courseId"
    JOIN public."CourseTopic" t ON t."moduleId"=m."id" WHERE b."id"=NEW."batchId" AND t."id"=NEW."topicId"
  ) THEN RAISE EXCEPTION 'Session topic must belong to the batch course version' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER academic_session_topic_guard BEFORE INSERT OR UPDATE OF "batchId","topicId" ON public."TrainingSession"
  FOR EACH ROW EXECUTE FUNCTION public.academic_session_topic_guard();

CREATE FUNCTION public.academic_attendance_batch_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public."TrainingSession" s JOIN public."BatchEnrollment" e ON e."batchId"=s."batchId"
                 WHERE s."id"=NEW."sessionId" AND e."id"=NEW."enrollmentId") THEN
    RAISE EXCEPTION 'Attendance session and enrollment must belong to the same batch' USING ERRCODE='check_violation';
  END IF;
  IF TG_OP='UPDATE' AND (NEW."sessionId"<>OLD."sessionId" OR NEW."enrollmentId"<>OLD."enrollmentId" OR NEW."markedById"<>OLD."markedById" OR NEW."markedAt"<>OLD."markedAt") THEN
    RAISE EXCEPTION 'Attendance identity and original mark are immutable' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER academic_attendance_batch_guard BEFORE INSERT OR UPDATE ON public."StudentAttendance"
  FOR EACH ROW EXECUTE FUNCTION public.academic_attendance_batch_guard();

ALTER TABLE public."TrainingSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."StudentAttendance" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."TrainingSession", public."StudentAttendance" FROM PUBLIC;
DO $$ BEGIN
  IF pg_catalog.to_regrole('anon') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON TABLE public."TrainingSession", public."StudentAttendance" FROM anon'; END IF;
  IF pg_catalog.to_regrole('authenticated') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON TABLE public."TrainingSession", public."StudentAttendance" FROM authenticated'; END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON TABLE public."TrainingSession", public."StudentAttendance" TO awfishub_app;
CREATE POLICY awfishub_app_all ON public."TrainingSession" FOR ALL TO awfishub_app USING (true) WITH CHECK (true);
CREATE POLICY awfishub_app_all ON public."StudentAttendance" FOR ALL TO awfishub_app USING (true) WITH CHECK (true);

DO $$ BEGIN
  IF pg_catalog.has_table_privilege('awfishub_app','public."StudentAttendance"','DELETE')
     OR pg_catalog.has_table_privilege(pg_catalog.to_regrole('authenticated'),'public."TrainingSession"','SELECT') THEN
    RAISE EXCEPTION 'Academic session/attendance privilege self-check failed';
  END IF;
END $$;
