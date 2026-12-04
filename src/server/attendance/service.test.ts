import { describe, expect, it } from 'vitest';
import { ApiError } from '@/server/common/errors';
import { checkIn, checkOut, dailyRoster, employeeHistory, monthlySummary, myHistory } from './service';
import { DuplicateAttendanceError } from './repository';
import { PEOPLE, actorOf, makeDeps } from './testing';

async function expectApiError(promise: Promise<unknown>, status: number, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(status);
  expect((error as ApiError).code).toBe(code);
}

const rep = actorOf(PEOPLE.salesRep);
const manager = actorOf(PEOPLE.manager);
const hr = actorOf(PEOPLE.hr);
const founder = actorOf(PEOPLE.founder);
const engineer = actorOf(PEOPLE.engineer);

describe('check-in', () => {
  it('creates a record for the India calendar day, using server time', async () => {
    const { deps } = makeDeps('2026-12-04T03:30:00Z'); // 09:00 IST
    const record = await checkIn(rep, { location: 'Pune office' }, deps);
    expect(record).toMatchObject({
      workDate: '2026-12-04',
      checkInAt: '2026-12-04T03:30:00.000Z',
      checkOutAt: null,
      workedMinutes: null,
      status: 'PRESENT',
      location: 'Pune office',
    });
    expect(record.employee.id).toBe(rep.id);
  });

  it('uses the India date, not the UTC date, near midnight', async () => {
    const { deps } = makeDeps('2026-12-04T19:00:00Z'); // 00:30 IST on Dec 5
    expect((await checkIn(rep, {}, deps)).workDate).toBe('2026-12-05');
  });

  it('rejects a duplicate check-in and leaves the original record unchanged', async () => {
    const { deps, repo, clock } = makeDeps('2026-12-04T03:30:00Z');
    await checkIn(rep, {}, deps);
    clock.set('2026-12-04T06:00:00Z');
    await expectApiError(checkIn(rep, {}, deps), 409, 'ALREADY_CHECKED_IN');
    expect(repo.rows).toHaveLength(1);
    expect(repo.rows[0].checkInAt?.toISOString()).toBe('2026-12-04T03:30:00.000Z');
  });

  it('maps a database unique-constraint race to 409', async () => {
    const { deps, repo } = makeDeps();
    repo.createCheckIn = async () => {
      throw new DuplicateAttendanceError();
    };
    await expectApiError(checkIn(rep, {}, deps), 409, 'ALREADY_CHECKED_IN');
  });

  it('marks LATE only when a late threshold is configured', async () => {
    const { deps } = makeDeps('2026-12-04T04:15:00Z', { lateAfter: '09:30' }); // 09:45 IST
    expect((await checkIn(rep, {}, deps)).status).toBe('LATE');
  });
});

describe('check-out', () => {
  it('rejects check-out without a check-in today', async () => {
    const { deps } = makeDeps();
    await expectApiError(checkOut(rep, deps), 409, 'NOT_CHECKED_IN');
  });

  it("does not use yesterday's open record", async () => {
    const { deps, repo } = makeDeps('2026-12-04T12:00:00Z');
    repo.seed(rep.id, '2026-12-03', '2026-12-03T03:30:00Z', null);
    await expectApiError(checkOut(rep, deps), 409, 'NOT_CHECKED_IN');
  });

  it('records check-out once and computes working time', async () => {
    const { deps, repo, clock } = makeDeps('2026-12-04T03:30:00Z');
    const created = await checkIn(rep, {}, deps);
    clock.set('2026-12-04T12:00:00Z'); // 8h30m later
    const record = await checkOut(rep, deps);
    expect(record.checkOutAt).toBe('2026-12-04T12:00:00.000Z');
    expect(record.workedMinutes).toBe(510);
    expect(repo.workHours.get(created.id)).toBe(8.5);

    clock.set('2026-12-04T13:00:00Z');
    await expectApiError(checkOut(rep, deps), 409, 'ALREADY_CHECKED_OUT');
    expect(repo.rows[0].checkOutAt?.toISOString()).toBe('2026-12-04T12:00:00.000Z');
  });

  it('maps a concurrent check-out (conditional update lost) to 409', async () => {
    const { deps, repo } = makeDeps('2026-12-04T03:30:00Z');
    await checkIn(rep, {}, deps);
    repo.closeCheckOut = async () => null;
    await expectApiError(checkOut(rep, deps), 409, 'ALREADY_CHECKED_OUT');
  });
});

describe('own history', () => {
  it('defaults to the current month and returns only the caller’s records', async () => {
    const { deps, repo } = makeDeps('2026-12-10T05:00:00Z');
    repo.seed(rep.id, '2026-12-02', '2026-12-02T03:30:00Z', '2026-12-02T12:00:00Z');
    repo.seed(rep.id, '2026-11-28', '2026-11-28T03:30:00Z', null);
    repo.seed(engineer.id, '2026-12-02', '2026-12-02T03:30:00Z', null);
    const result = await myHistory(rep, {}, deps);
    expect(result).toMatchObject({ from: '2026-12-01', to: '2026-12-10' });
    expect(result.records.map((r) => [r.employee.id, r.workDate])).toEqual([[rep.id, '2026-12-02']]);
  });

  it('validates the date range', async () => {
    const { deps } = makeDeps();
    await expectApiError(myHistory(rep, { from: '2026-12-05', to: '2026-12-01' }, deps), 400, 'VALIDATION_ERROR');
    await expectApiError(myHistory(rep, { from: '2026-01-01', to: '2026-12-01' }, deps), 400, 'VALIDATION_ERROR');
  });
});

describe('viewing other employees', () => {
  it('forbids regular employees from viewing others', async () => {
    const { deps } = makeDeps();
    await expectApiError(employeeHistory(rep, { employeeId: engineer.id }, deps), 403, 'FORBIDDEN');
  });

  it('lets a manager view their own department', async () => {
    const { deps } = makeDeps();
    const result = await employeeHistory(manager, { employeeId: rep.id }, deps);
    expect(result.employee.id).toBe(rep.id);
  });

  it('hides other departments from a manager (404, not 403)', async () => {
    const { deps } = makeDeps();
    await expectApiError(employeeHistory(manager, { employeeId: engineer.id }, deps), 404, 'NOT_FOUND');
  });

  it('lets HR and the founder view any employee', async () => {
    const { deps } = makeDeps();
    expect((await employeeHistory(hr, { employeeId: engineer.id }, deps)).employee.id).toBe(engineer.id);
    expect((await employeeHistory(founder, { employeeId: rep.id }, deps)).employee.id).toBe(rep.id);
  });

  it('returns 404 for an unknown employee', async () => {
    const { deps } = makeDeps();
    await expectApiError(employeeHistory(hr, { employeeId: 'missing' }, deps), 404, 'NOT_FOUND');
  });
});

describe('monthly summary', () => {
  it('totals statuses, working time and missing check-outs', async () => {
    const { deps, repo } = makeDeps('2026-12-10T05:00:00Z');
    repo.seed(rep.id, '2026-12-01', '2026-12-01T03:30:00Z', '2026-12-01T12:00:00Z'); // 510 min
    repo.seed(rep.id, '2026-12-02', '2026-12-02T04:30:00Z', '2026-12-02T11:30:00Z', 'LATE'); // 420 min
    repo.seed(rep.id, '2026-12-03', '2026-12-03T03:30:00Z', null); // forgot to check out
    repo.seed(rep.id, '2026-11-30', '2026-11-30T03:30:00Z', '2026-11-30T12:00:00Z'); // other month
    const summary = await monthlySummary(rep, { month: '2026-12' }, deps);
    expect(summary).toMatchObject({
      month: '2026-12',
      daysCheckedIn: 3,
      presentDays: 2,
      lateDays: 1,
      missingCheckOutDays: 1,
      totalWorkedMinutes: 930,
      averageWorkedMinutes: 465,
      lateTrackingEnabled: false,
    });
  });

  it('applies the same visibility rules for another employee', async () => {
    const { deps } = makeDeps();
    await expectApiError(monthlySummary(rep, { employeeId: engineer.id }, deps), 403, 'FORBIDDEN');
    await expectApiError(monthlySummary(manager, { employeeId: engineer.id }, deps), 404, 'NOT_FOUND');
  });
});

describe('daily roster', () => {
  it('is not available to regular employees', async () => {
    const { deps } = makeDeps();
    await expectApiError(dailyRoster(rep, {}, deps), 403, 'FORBIDDEN');
  });

  it('shows a manager only their department, with statuses for today', async () => {
    const { deps, repo } = makeDeps('2026-12-04T06:00:00Z');
    repo.seed(rep.id, '2026-12-04', '2026-12-04T03:30:00Z', null);
    const roster = await dailyRoster(manager, {}, deps);
    const statuses = Object.fromEntries(roster.rows.map((r) => [r.employee.id, r.dayStatus]));
    expect(statuses).toEqual({ manager: 'NOT_CHECKED_IN', 'sales-rep': 'PRESENT' });
    expect(roster.totals).toEqual({ NOT_CHECKED_IN: 1, PRESENT: 1 });
  });

  it('marks approved leave and past absences for HR', async () => {
    const { deps, repo } = makeDeps('2026-12-04T06:00:00Z');
    repo.approvedLeave.push({ employeeId: engineer.id, from: '2026-12-03', to: '2026-12-03' });
    repo.seed(rep.id, '2026-12-03', '2026-12-03T03:30:00Z', '2026-12-03T12:00:00Z');
    const roster = await dailyRoster(hr, { date: '2026-12-03' }, deps);
    const statuses = Object.fromEntries(roster.rows.map((r) => [r.employee.id, r.dayStatus]));
    expect(statuses).toMatchObject({ engineer: 'ON_LEAVE', 'sales-rep': 'PRESENT', founder: 'ABSENT' });
    expect(roster.rows).toHaveLength(5);
  });

  it('rejects future dates', async () => {
    const { deps } = makeDeps('2026-12-04T06:00:00Z');
    await expectApiError(dailyRoster(hr, { date: '2026-12-05' }, deps), 400, 'VALIDATION_ERROR');
  });
});
