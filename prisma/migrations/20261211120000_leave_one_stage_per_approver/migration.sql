-- Phase 9.1 follow-up, decision 6: one person decides at most one stage of a leave request.
--
-- The application already refuses a second decision by the same person; this makes the database refuse it too, with a
-- unique index on (leaveRequestId, actorId). An index (not a trigger) is race-free: two concurrent inserts by the same
-- person for different stages cannot both commit. Escalation keeps working: the escalating approver and the deciding
-- Director are different people by construction, and after a Director approval the request resumes at the next
-- mandatory stage, which a third person must decide (HR and Operations Head are never skipped).
-- LeaveApproval stays append-only (existing triggers); nothing is updated or deleted here.
--
-- Fail closed on existing data: if any request already has two decisions by one person, the migration stops with a clear
-- error instead of failing on the index (those rows can never be changed: they are permanent history and need review).
-- Rollback (manual): DROP INDEX public."LeaveApproval_leaveRequestId_actorId_key";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public."LeaveApproval" GROUP BY "leaveRequestId", "actorId" HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Phase 9.1: existing leave requests have several decisions by one person; review them before applying this migration'
      USING ERRCODE = 'check_violation';
  END IF;
END $$;

CREATE UNIQUE INDEX "LeaveApproval_leaveRequestId_actorId_key" ON public."LeaveApproval" ("leaveRequestId", "actorId");
