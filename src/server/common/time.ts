/** Company calendar helpers. "Business dates" are "YYYY-MM-DD" strings in the company timezone. */
export const COMPANY_TIME_ZONE = 'Asia/Kolkata'; // confirmed by the user on 2026-12-04

function zonedParts(instant: Date, timeZone: string) {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: string) => formatted.find((p) => p.type === type)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')), minute: Number(get('minute')) };
}

/** Calendar date ("YYYY-MM-DD") of an instant in the given timezone. */
export function localDate(instant: Date, timeZone = COMPANY_TIME_ZONE) {
  return zonedParts(instant, timeZone).date;
}

/** Minutes since local midnight of an instant in the given timezone. */
export function localMinutes(instant: Date, timeZone = COMPANY_TIME_ZONE) {
  const { hour, minute } = zonedParts(instant, timeZone);
  return hour * 60 + minute;
}

const toUtc = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** Number of calendar days from `from` to `to`, inclusive. */
export function inclusiveDays(from: string, to: string) {
  return Math.round((toUtc(to) - toUtc(from)) / 86400000) + 1;
}

/** Stores a business date as UTC midnight (existing DB convention for DateTime date columns). */
export function dateToDb(date: string) {
  return new Date(`${date}T00:00:00.000Z`);
}

/** Reads a business date stored as UTC midnight. */
export function dateFromDb(value: Date) {
  return value.toISOString().slice(0, 10);
}
