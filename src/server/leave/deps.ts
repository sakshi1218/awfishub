import { LEAVE_POLICY } from './policy';
import { prismaLeaveRepository } from './repository';
import type { LeaveDeps } from './service';

/** Real dependencies used by the API routes (tests replace this module). */
export function leaveDeps(): LeaveDeps {
  return { repo: prismaLeaveRepository, now: () => new Date(), policy: LEAVE_POLICY };
}
