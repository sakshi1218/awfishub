-- Phase 9.1 (approved decision D3): leave types and half-day duration.
--
-- Approved leave types: CASUAL, SICK, PRIVILEGE (Paid/Earned Leave), UNPAID. Half Day is a DURATION of one of these
-- types, never a type of its own; Weekly Off is scheduling, never leave. The existing schema can express a half day's
-- length (totalDays = 0.5) but not WHICH half of the day is taken, and that must not be hidden in free text. This adds
-- the smallest column that can: "halfDayPortion" (NULL = full-day leave). It also pins the leave type and status
-- vocabularies in the database, which until now were free text.
--
-- The two vocabulary checks are NOT VALID: they apply to every new or changed row, and leave any pre-existing rows
-- untouched (the application never wrote leave before Phase 9.1, but this migration must not fail on data it did not
-- create). A follow-up may VALIDATE them once existing data has been reviewed.
--
-- Privileges: no new grants. awfishub_app already holds table-level SELECT, INSERT, UPDATE on "LeaveRequest" (H1),
-- which covers the new column; RLS and the existing cancellation trigger are unchanged. No function is added.
--
-- Rollback (manual; Prisma has no down migrations):
--   ALTER TABLE "LeaveRequest" DROP CONSTRAINT "LeaveRequest_status_check", DROP CONSTRAINT "LeaveRequest_leave_type_check",
--     DROP CONSTRAINT "LeaveRequest_half_day_shape_check", DROP CONSTRAINT "LeaveRequest_half_day_portion_check",
--     DROP COLUMN "halfDayPortion";

ALTER TABLE "LeaveRequest" ADD COLUMN "halfDayPortion" TEXT;

-- Which half of a single day: only these two values.
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_half_day_portion_check"
  CHECK ("halfDayPortion" IS NULL OR "halfDayPortion" IN ('FIRST_HALF', 'SECOND_HALF'));

-- A half day is exactly one day long and counts as 0.5 days.
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_half_day_shape_check"
  CHECK ("halfDayPortion" IS NULL OR ("totalDays" = 0.5 AND "startDate" = "endDate"));

-- The approved leave types (D3). Half Day and Weekly Off are deliberately absent.
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_leave_type_check"
  CHECK ("leaveType" IN ('CASUAL', 'SICK', 'PRIVILEGE', 'UNPAID')) NOT VALID;

-- PENDING -> APPROVED | REJECTED | CANCELLED (cancellation is already pinned by LeaveRequest_cancel_status_check).
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_status_check"
  CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')) NOT VALID;
