import { ATTENDANCE_POLICY } from './policy';
import { prismaAttendanceRepository } from './repository';
import type { AttendanceDeps } from './service';

/** Real dependencies used by the API routes (tests replace this module). */
export function attendanceDeps(): AttendanceDeps {
  return { repo: prismaAttendanceRepository, now: () => new Date(), policy: ATTENDANCE_POLICY };
}
