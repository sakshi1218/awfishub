import { z } from 'zod';

/** Request validation for attendance endpoints. Unknown keys are rejected. */

const isoDate = z.iso.date({ message: 'Use a valid date in YYYY-MM-DD format.' });
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a valid month in YYYY-MM format.');
const id = z.string().trim().min(1).max(64);

export const checkInBody = z.strictObject({
  location: z.string().trim().min(1).max(120).optional(),
});

export const checkOutBody = z.strictObject({});

export const myHistoryQuery = z.strictObject({
  from: isoDate.optional(),
  to: isoDate.optional(),
});

export const employeeHistoryQuery = z.strictObject({
  employeeId: id,
  from: isoDate.optional(),
  to: isoDate.optional(),
});

export const summaryQuery = z.strictObject({
  month: month.optional(),
  employeeId: id.optional(),
});

export const rosterQuery = z.strictObject({
  date: isoDate.optional(),
  departmentId: id.optional(),
});
