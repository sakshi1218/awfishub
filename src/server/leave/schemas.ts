import { z } from 'zod';
import { HALF_DAY_PORTIONS, LEAVE_STATUSES, LEAVE_TYPES } from './policy';

/** Request validation for leave endpoints. Unknown keys (e.g. employeeId, status) are rejected. */

const isoDate = z.iso.date({ message: 'Use a valid date in YYYY-MM-DD format.' });
const id = z.string().trim().min(1).max(64);
const year = z.coerce.number().int().min(2000).max(2100);

export const applyBody = z.strictObject({
  leaveType: z.enum(LEAVE_TYPES),
  startDate: isoDate,
  endDate: isoDate.optional(),
  halfDayPortion: z.enum(HALF_DAY_PORTIONS).optional(),
  reason: z.string().trim().min(3, 'Add a reason (at least 3 characters).').max(1000),
});

export const approveBody = z.strictObject({
  comment: z.string().trim().max(500).optional(),
});

export const rejectBody = z.strictObject({
  reason: z.string().trim().min(3, 'Add a reason for rejecting (at least 3 characters).').max(500),
});

export const emptyBody = z.strictObject({});

export const idParam = z.strictObject({ id });

export const myLeaveQuery = z.strictObject({
  status: z.enum(LEAVE_STATUSES).optional(),
  year: year.optional(),
});

export const balanceQuery = z.strictObject({
  year: year.optional(),
  employeeId: id.optional(),
});

export const listQuery = z.strictObject({
  employeeId: id.optional(),
  status: z.enum(LEAVE_STATUSES).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  cursor: id.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const approvalsQuery = z.strictObject({
  cursor: id.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
