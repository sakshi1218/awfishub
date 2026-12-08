-- Phase 9.1 follow-up, decision 1 (Option B): database enforcement of the HR step of attendance corrections.
--
-- HR completes a correction that its reporting manager approved after the work date passed 7 calendar days. HR acts as an
-- ADMINISTRATOR (attendance.correction.admin), not as a reviewer: the manager stays the recorded reviewerId and HR is
-- recorded in escalatedToId. Until now only the application checked HR's authority and the state machine of that step.
-- This adds a NEW, additional BEFORE UPDATE trigger; it only tightens. The existing rbac_attendance_correction_guard
-- (including the 7-calendar-day rule on employee requests, the reviewer permission check and field immutability) is
-- unchanged, and HR is NOT granted attendance.correction.review.
--
-- Rules (UPDATE only; INSERT is untouched):
--   1. Entering ESCALATED requires a recorded reviewer (the manager's review) and comes only from PENDING.
--   2. While a row is ESCALATED its reviewerId, reviewedAt and reviewComment cannot change (the manager's review is kept).
--   3. Leaving ESCALATED is allowed only to APPLIED or REJECTED, in the same statement that sets escalatedToId.
--   4. escalatedToId is set at most once, only on that transition, to an eligible employee holding
--      attendance.correction.admin (rbac_assert_eligible + rbac_holds_code: the same rules the existing guards use).
--
-- Function: SECURITY INVOKER, pinned search_path, no PUBLIC EXECUTE, awfishub_ prefix (the rbac_* set stays exactly 19).
-- The runtime (awfishub_app) already holds EXECUTE on rbac_assert_eligible and rbac_holds_code (H1).
-- Rollback (manual): DROP TRIGGER "AttendanceCorrectionRequest_hr_step_guard" ON public."AttendanceCorrectionRequest";
--                    DROP FUNCTION public.awfishub_correction_hr_step_guard();

CREATE FUNCTION public.awfishub_correction_hr_step_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."status" = 'ESCALATED' AND OLD."status" IS DISTINCT FROM 'ESCALATED' THEN
    IF OLD."status" <> 'PENDING' OR NEW."reviewerId" IS NULL THEN
      PERFORM public.rbac_fail('a correction is escalated to HR only from PENDING, after a recorded review');
    END IF;
  END IF;

  IF OLD."status" = 'ESCALATED'
     AND (NEW."reviewerId" IS DISTINCT FROM OLD."reviewerId" OR NEW."reviewedAt" IS DISTINCT FROM OLD."reviewedAt"
          OR NEW."reviewComment" IS DISTINCT FROM OLD."reviewComment") THEN
    PERFORM public.rbac_fail('the manager review of an escalated correction is immutable');
  END IF;

  IF OLD."status" = 'ESCALATED' AND NEW."status" IS DISTINCT FROM 'ESCALATED' THEN
    IF NEW."status" NOT IN ('APPLIED', 'REJECTED') OR NEW."escalatedToId" IS NULL OR OLD."escalatedToId" IS NOT NULL THEN
      PERFORM public.rbac_fail('an escalated correction is completed only by an HR decision (APPLIED or REJECTED) that records the HR administrator');
    END IF;
  END IF;

  IF NEW."escalatedToId" IS DISTINCT FROM OLD."escalatedToId" THEN
    IF OLD."escalatedToId" IS NOT NULL OR OLD."status" <> 'ESCALATED' OR NEW."status" NOT IN ('APPLIED', 'REJECTED') THEN
      PERFORM public.rbac_fail('escalatedToId is set once, by the HR decision on an escalated correction');
    END IF;
    PERFORM public.rbac_assert_eligible(NEW."escalatedToId", 'HR administrator');
    IF NOT public.rbac_holds_code(NEW."escalatedToId", 'attendance.correction.admin') THEN
      PERFORM public.rbac_fail('HR administrator lacks attendance.correction.admin');
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.awfishub_correction_hr_step_guard() FROM PUBLIC;

CREATE TRIGGER "AttendanceCorrectionRequest_hr_step_guard"
  BEFORE UPDATE ON public."AttendanceCorrectionRequest"
  FOR EACH ROW EXECUTE FUNCTION public.awfishub_correction_hr_step_guard();
