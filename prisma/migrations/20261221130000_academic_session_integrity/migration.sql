-- Serialize session changes per batch and enforce its date window and non-overlap invariant.
-- The batch row is the coordination lock, so two concurrent requests for one batch cannot
-- both pass the overlap check. Different batches use independent locks.
BEGIN;
CREATE FUNCTION public.academic_session_integrity_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE batch_start timestamptz; batch_end timestamptz;
BEGIN
  SELECT b."startsAt", b."endsAt" INTO batch_start, batch_end
    FROM public."TrainingBatch" b WHERE b."id"=NEW."batchId" FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Training batch does not exist' USING ERRCODE='foreign_key_violation';
  END IF;
  IF NEW."startsAt" < batch_start OR NEW."endsAt" > batch_end THEN
    RAISE EXCEPTION 'Training session must be within the batch date range' USING ERRCODE='check_violation';
  END IF;
  IF NEW."status" <> 'CANCELLED' AND EXISTS (
    SELECT 1 FROM public."TrainingSession" s
      WHERE s."batchId"=NEW."batchId"
        AND s."status" <> 'CANCELLED'
        AND s."startsAt" < NEW."endsAt"
        AND s."endsAt" > NEW."startsAt"
        AND (TG_OP <> 'UPDATE' OR s."id" <> OLD."id")
  ) THEN
    RAISE EXCEPTION 'Training sessions in one batch cannot overlap' USING ERRCODE='exclusion_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER academic_session_integrity_guard
  BEFORE INSERT OR UPDATE OF "batchId", "startsAt", "endsAt", "status" ON public."TrainingSession"
  FOR EACH ROW EXECUTE FUNCTION public.academic_session_integrity_guard();

REVOKE ALL ON FUNCTION public.academic_session_integrity_guard() FROM PUBLIC;
DO $$ BEGIN
  IF pg_catalog.to_regrole('anon') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.academic_session_integrity_guard() FROM anon'; END IF;
  IF pg_catalog.to_regrole('authenticated') IS NOT NULL THEN EXECUTE 'REVOKE ALL ON FUNCTION public.academic_session_integrity_guard() FROM authenticated'; END IF;
END $$;
DO $$ DECLARE table_name text; BEGIN
  IF pg_catalog.to_regrole('service_role') IS NOT NULL THEN
    FOREACH table_name IN ARRAY ARRAY['Course','CourseModule','CourseTopic','TrainingBatch','Student','BatchEnrollment','BatchAssignment','TrainingSession','StudentAttendance'] LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM service_role', table_name);
    END LOOP;
  END IF;
END $$;
COMMIT;
