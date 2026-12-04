import { describe, expect, it } from 'vitest';
import { ApiError } from '@/server/common/errors';
import {
  applyForLeave,
  approvalQueue,
  approveLeave,
  cancelLeave,
  leaveBalance,
  leaveDetail,
  listLeave,
  myLeave,
  rejectLeave,
} from './service';
import { PEOPLE, actorOf, makeDeps } from './testing';

async function expectApiError(promise: Promise<unknown>, status: number, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiError);
  expect({ status: (error as ApiError).status, code: (error as ApiError).code }).toEqual({ status, code });
}

const rep = actorOf(PEOPLE.rep);
const newbie = actorOf(PEOPLE.newbie);
const manager = actorOf(PEOPLE.manager);
const hr = actorOf(PEOPLE.hr);
const engineer = actorOf(PEOPLE.engineer);

const paid = (startDate: string, endDate: string) => ({ leaveType: 'PAID' as const, startDate, endDate, reason: 'Family event' });

describe('apply', () => {
  it('creates a PENDING request with server-computed days, history and a manager notification', async () => {
    const { deps, repo } = makeDeps();
    const leave = await applyForLeave(rep, paid('2026-12-21', '2026-12-23'), deps);
    expect(leave).toMatchObject({ status: 'PENDING', totalDays: 3, leaveType: 'PAID', halfDayPortion: null, cancelledAt: null });
    expect(leave.employee.id).toBe(rep.id);
    expect(repo.audit).toEqual([expect.objectContaining({ action: 'CREATE', actorId: rep.id, leaveId: leave.id })]);
    expect(repo.notifications.map((n) => n.recipientId)).toEqual([manager.id]);
  });

  it('notifies HR when the applicant has no manager or director', async () => {
    const { deps, repo } = makeDeps();
    await applyForLeave(engineer, paid('2026-12-21', '2026-12-21'), deps);
    expect(repo.notifications.map((n) => n.recipientId)).toEqual([hr.id]);
  });

  it('handles half days: portion required, single date, 0.5 days', async () => {
    const { deps } = makeDeps();
    await expectApiError(applyForLeave(rep, { leaveType: 'HALF_DAY', startDate: '2026-12-21', reason: 'Doctor' }, deps), 400, 'VALIDATION_ERROR');
    await expectApiError(
      applyForLeave(rep, { leaveType: 'HALF_DAY', startDate: '2026-12-21', endDate: '2026-12-22', halfDayPortion: 'FIRST_HALF', reason: 'Doctor' }, deps),
      400,
      'VALIDATION_ERROR',
    );
    const half = await applyForLeave(rep, { leaveType: 'HALF_DAY', startDate: '2026-12-21', halfDayPortion: 'FIRST_HALF', reason: 'Doctor' }, deps);
    expect(half).toMatchObject({ endDate: '2026-12-21', totalDays: 0.5, halfDayPortion: 'FIRST_HALF' });
  });

  it('validates dates', async () => {
    const { deps } = makeDeps();
    await expectApiError(applyForLeave(rep, { leaveType: 'PAID', startDate: '2026-12-21', reason: 'x y z' }, deps), 400, 'VALIDATION_ERROR');
    await expectApiError(applyForLeave(rep, paid('2026-12-23', '2026-12-21'), deps), 400, 'VALIDATION_ERROR');
    await expectApiError(applyForLeave(rep, { ...paid('2026-12-21', '2026-12-21'), halfDayPortion: 'FIRST_HALF' }, deps), 400, 'VALIDATION_ERROR');
    await expectApiError(applyForLeave(rep, { leaveType: 'UNPAID', startDate: '2026-01-01', endDate: '2026-06-30', reason: 'Long' }, deps), 400, 'VALIDATION_ERROR');
    await expectApiError(applyForLeave(rep, paid('2029-01-05', '2029-01-06'), deps), 400, 'VALIDATION_ERROR');
  });

  it('blocks paid leave and half days during probation, but allows unpaid and weekly off', async () => {
    const { deps } = makeDeps();
    await expectApiError(applyForLeave(newbie, paid('2026-12-21', '2026-12-21'), deps), 409, 'NOT_ELIGIBLE');
    await expectApiError(
      applyForLeave(newbie, { leaveType: 'HALF_DAY', startDate: '2026-12-21', halfDayPortion: 'SECOND_HALF', reason: 'Doctor' }, deps),
      409,
      'NOT_ELIGIBLE',
    );
    expect((await applyForLeave(newbie, { leaveType: 'UNPAID', startDate: '2026-12-21', endDate: '2026-12-22', reason: 'Travel' }, deps)).status).toBe('PENDING');
    expect((await applyForLeave(newbie, { leaveType: 'WEEKLY_OFF', startDate: '2026-12-27', endDate: '2026-12-27', reason: 'Weekly off' }, deps)).totalDays).toBe(1);
  });

  it('rejects overlaps with pending or approved requests only', async () => {
    const { deps, repo } = makeDeps();
    repo.seed(rep.id, 'PAID', '2026-12-21', '2026-12-23', 'PENDING');
    repo.seed(rep.id, 'PAID', '2026-12-28', '2026-12-28', 'REJECTED');
    repo.seed(rep.id, 'PAID', '2026-12-29', '2026-12-29', 'CANCELLED');
    await expectApiError(applyForLeave(rep, paid('2026-12-23', '2026-12-24'), deps), 409, 'OVERLAPPING_LEAVE');
    expect((await applyForLeave(rep, paid('2026-12-28', '2026-12-29'), deps)).status).toBe('PENDING');
  });

  it('allows the first and second half of the same day, but not the same half twice', async () => {
    const { deps } = makeDeps();
    const half = (halfDayPortion: 'FIRST_HALF' | 'SECOND_HALF') =>
      applyForLeave(rep, { leaveType: 'HALF_DAY', startDate: '2026-12-21', halfDayPortion, reason: 'Errand' }, deps);
    await half('FIRST_HALF');
    await expect(half('SECOND_HALF')).resolves.toMatchObject({ status: 'PENDING' });
    await expectApiError(half('FIRST_HALF'), 409, 'OVERLAPPING_LEAVE');
  });

  it('enforces the paid balance, counting pending requests', async () => {
    const { deps, repo } = makeDeps();
    repo.seed(rep.id, 'PAID', '2026-03-02', '2026-03-13', 'APPROVED'); // 12 days
    repo.seed(rep.id, 'PAID', '2026-12-14', '2026-12-16', 'PENDING'); // 3 days -> 1 left
    await expectApiError(applyForLeave(rep, paid('2026-12-21', '2026-12-22'), deps), 409, 'INSUFFICIENT_BALANCE');
    expect((await applyForLeave(rep, paid('2026-12-21', '2026-12-21'), deps)).totalDays).toBe(1);
    // Unpaid leave does not use the balance.
    expect((await applyForLeave(rep, { leaveType: 'UNPAID', startDate: '2026-12-28', endDate: '2026-12-30', reason: 'Travel' }, deps)).status).toBe('PENDING');
  });
});

describe('double submit', () => {
  it('creates only one request when the same application is sent twice at once', async () => {
    const { deps, repo } = makeDeps();
    const body = paid('2026-12-21', '2026-12-22');
    const results = await Promise.allSettled([applyForLeave(rep, body, deps), applyForLeave(rep, body, deps)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason as ApiError).code).toBe('OVERLAPPING_LEAVE');
    expect(repo.rows).toHaveLength(1);
  });
});

describe('cancel', () => {
  it('lets the applicant cancel their own pending request', async () => {
    const { deps, repo } = makeDeps();
    const leave = await applyForLeave(rep, paid('2026-12-21', '2026-12-21'), deps);
    const cancelled = await cancelLeave(rep, leave.id, deps);
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.cancelledAt).not.toBeNull();
    expect(repo.audit.map((a) => a.action)).toEqual(['CREATE', 'CANCEL']);
    await expectApiError(cancelLeave(rep, leave.id, deps), 409, 'INVALID_STATE');
  });

  it('does not cancel approved requests or other people’s requests', async () => {
    const { deps, repo } = makeDeps();
    const approved = repo.seed(rep.id, 'PAID', '2026-12-21', '2026-12-21', 'APPROVED');
    await expectApiError(cancelLeave(rep, approved.id, deps), 409, 'INVALID_STATE');
    const pending = repo.seed(rep.id, 'PAID', '2026-12-22', '2026-12-22', 'PENDING');
    await expectApiError(cancelLeave(engineer, pending.id, deps), 404, 'NOT_FOUND');
    await expectApiError(cancelLeave(manager, pending.id, deps), 404, 'NOT_FOUND');
  });

  it('frees the balance again after cancellation', async () => {
    const { deps, repo } = makeDeps();
    repo.seed(rep.id, 'PAID', '2026-03-02', '2026-03-13', 'APPROVED');
    const big = await applyForLeave(rep, paid('2026-12-14', '2026-12-17'), deps); // uses all 4 remaining
    await expectApiError(applyForLeave(rep, paid('2026-12-21', '2026-12-21'), deps), 409, 'INSUFFICIENT_BALANCE');
    await cancelLeave(rep, big.id, deps);
    expect((await applyForLeave(rep, paid('2026-12-21', '2026-12-21'), deps)).status).toBe('PENDING');
  });
});

describe('approve and reject', () => {
  it('lets the manager approve a team member, records history and notifies the applicant', async () => {
    const { deps, repo } = makeDeps();
    const leave = await applyForLeave(rep, paid('2026-12-21', '2026-12-21'), deps);
    const approved = await approveLeave(manager, leave.id, { comment: 'Enjoy' }, deps);
    expect(approved).toMatchObject({ status: 'APPROVED', decidedBy: { id: manager.id }, decidedAt: '2026-12-04T05:00:00.000Z' });
    expect(repo.audit[1]).toMatchObject({ action: 'APPROVE', actorId: manager.id, details: { from: 'PENDING', to: 'APPROVED', comment: 'Enjoy' } });
    expect(repo.notifications.at(-1)).toMatchObject({ recipientId: rep.id, title: 'Leave request approved' });
  });

  it('never allows approving or rejecting your own request', async () => {
    const { deps, repo } = makeDeps();
    const own = repo.seed(manager.id, 'PAID', '2026-12-21', '2026-12-21');
    await expectApiError(approveLeave(manager, own.id, {}, deps), 403, 'SELF_APPROVAL_FORBIDDEN');
    const hrOwn = repo.seed(hr.id, 'PAID', '2026-12-21', '2026-12-21');
    await expectApiError(rejectLeave(hr, hrOwn.id, { reason: 'No' }, deps), 403, 'SELF_APPROVAL_FORBIDDEN');
    expect(repo.rows.every((r) => r.status === 'PENDING')).toBe(true);
  });

  it('forbids regular employees and hides other departments from managers', async () => {
    const { deps, repo } = makeDeps();
    const engineersLeave = repo.seed(engineer.id, 'PAID', '2026-12-21', '2026-12-21');
    const repsLeave = repo.seed(rep.id, 'PAID', '2026-12-22', '2026-12-22');
    await expectApiError(approveLeave(engineer, repsLeave.id, {}, deps), 403, 'FORBIDDEN');
    await expectApiError(approveLeave(manager, engineersLeave.id, {}, deps), 404, 'NOT_FOUND');
    expect((await approveLeave(hr, engineersLeave.id, {}, deps)).status).toBe('APPROVED');
  });

  it('never lets a manager decide for their own director or a peer manager (Founder/HR/director do)', async () => {
    const { deps, repo } = makeDeps();
    const director = actorOf(PEOPLE.director);
    const directorsLeave = repo.seed(director.id, 'PAID', '2026-12-21', '2026-12-21');
    const peersLeave = repo.seed(PEOPLE.peer.id, 'PAID', '2026-12-22', '2026-12-22');
    await expectApiError(approveLeave(manager, directorsLeave.id, {}, deps), 403, 'FORBIDDEN');
    await expectApiError(rejectLeave(manager, peersLeave.id, { reason: 'Busy' }, deps), 403, 'FORBIDDEN');
    expect((await approvalQueue(manager, { limit: 25 }, deps)).data).toHaveLength(0);
    expect((await leaveDetail(manager, directorsLeave.id, deps)).canDecide).toBe(false); // visible, not decidable
    expect((await approveLeave(director, peersLeave.id, {}, deps)).status).toBe('APPROVED'); // direct report
    expect((await approveLeave(hr, directorsLeave.id, {}, deps)).status).toBe('APPROVED');
  });

  it('two simultaneous approvals cannot overspend the balance together', async () => {
    const { deps, repo } = makeDeps();
    const a = repo.seed(rep.id, 'PAID', '2026-11-02', '2026-11-11'); // 10 days
    const b = repo.seed(rep.id, 'PAID', '2026-12-14', '2026-12-23'); // 10 days (seeded past the apply check)
    const results = await Promise.allSettled([approveLeave(manager, a.id, {}, deps), approveLeave(hr, b.id, {}, deps)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect((failed.reason as ApiError).code).toBe('INSUFFICIENT_BALANCE');
  });

  it('only decides pending requests', async () => {
    const { deps, repo } = makeDeps();
    const cancelled = repo.seed(rep.id, 'PAID', '2026-12-21', '2026-12-21', 'CANCELLED');
    await expectApiError(approveLeave(manager, cancelled.id, {}, deps), 409, 'INVALID_STATE');
    const pending = repo.seed(rep.id, 'PAID', '2026-12-22', '2026-12-22');
    repo.decide = async () => null; // someone else decided first
    await expectApiError(approveLeave(manager, pending.id, {}, deps), 409, 'INVALID_STATE');
  });

  it('re-checks the balance at approval time', async () => {
    const { deps, repo } = makeDeps();
    repo.seed(rep.id, 'PAID', '2026-03-02', '2026-03-13', 'APPROVED'); // 12 of 16
    const a = repo.seed(rep.id, 'PAID', '2026-12-14', '2026-12-16'); // 3
    const b = repo.seed(rep.id, 'PAID', '2026-12-21', '2026-12-22'); // 2 (seeded past the apply check)
    await approveLeave(manager, a.id, {}, deps);
    await expectApiError(approveLeave(manager, b.id, {}, deps), 409, 'INSUFFICIENT_BALANCE');
  });

  it('rejects with a stored reason and notifies the applicant', async () => {
    const { deps, repo } = makeDeps();
    const leave = repo.seed(rep.id, 'PAID', '2026-12-21', '2026-12-21');
    const rejected = await rejectLeave(manager, leave.id, { reason: 'Quarter-end close' }, deps);
    expect(rejected).toMatchObject({ status: 'REJECTED', rejectionReason: 'Quarter-end close', decidedBy: { id: manager.id } });
    expect(repo.notifications.at(-1)?.message).toContain('Quarter-end close');
  });
});

describe('lists, detail and balance', () => {
  it('shows a manager only their team’s pending requests, never their own', async () => {
    const { deps, repo } = makeDeps();
    repo.seed(rep.id, 'PAID', '2026-12-21', '2026-12-21');
    repo.seed(manager.id, 'PAID', '2026-12-22', '2026-12-22');
    repo.seed(engineer.id, 'PAID', '2026-12-23', '2026-12-23');
    repo.seed(rep.id, 'PAID', '2026-12-24', '2026-12-24', 'APPROVED');
    const queue = await approvalQueue(manager, { limit: 25 }, deps);
    expect(queue.data.map((l) => [l.employee.id, l.status])).toEqual([[rep.id, 'PENDING']]);
    await expectApiError(approvalQueue(rep, { limit: 25 }, deps), 403, 'FORBIDDEN');
  });

  it('lets HR list everyone with filters and pagination', async () => {
    const { deps, repo } = makeDeps();
    repo.seed(rep.id, 'PAID', '2026-12-21', '2026-12-21');
    repo.seed(engineer.id, 'UNPAID', '2026-12-22', '2026-12-22', 'APPROVED');
    repo.seed(PEOPLE.founder.id, 'PAID', '2026-12-23', '2026-12-23');
    const page1 = await listLeave(hr, { limit: 2 }, deps);
    expect(page1.data).toHaveLength(2);
    const page2 = await listLeave(hr, { limit: 2, cursor: page1.nextCursor ?? undefined }, deps);
    expect(page2).toMatchObject({ nextCursor: null });
    expect(page2.data).toHaveLength(1);
    expect((await listLeave(hr, { status: 'APPROVED', limit: 25 }, deps)).data.map((l) => l.employee.id)).toEqual([engineer.id]);
    await expectApiError(listLeave(rep, { limit: 25 }, deps), 403, 'FORBIDDEN');
  });

  it('returns own requests filtered by year and status', async () => {
    const { deps, repo } = makeDeps();
    repo.seed(rep.id, 'PAID', '2026-12-21', '2026-12-21');
    repo.seed(rep.id, 'PAID', '2025-12-21', '2025-12-21', 'APPROVED');
    repo.seed(engineer.id, 'PAID', '2026-12-21', '2026-12-21');
    expect((await myLeave(rep, { year: 2026 }, deps)).requests).toHaveLength(1);
    expect((await myLeave(rep, { status: 'APPROVED' }, deps)).requests.map((r) => r.startDate)).toEqual(['2025-12-21']);
  });

  it('shows the full history to the applicant and approvers, and hides it from others', async () => {
    const { deps } = makeDeps();
    const leave = await applyForLeave(rep, paid('2026-12-21', '2026-12-21'), deps);
    await approveLeave(manager, leave.id, {}, deps);
    const detail = await leaveDetail(rep, leave.id, deps);
    expect(detail.history.map((h) => h.action)).toEqual(['CREATE', 'APPROVE']);
    expect(detail.canDecide).toBe(false);
    expect((await leaveDetail(hr, leave.id, deps)).leave.id).toBe(leave.id);
    await expectApiError(leaveDetail(engineer, leave.id, deps), 404, 'NOT_FOUND');
  });

  it('reports balances for self, and for others only within scope', async () => {
    const { deps, repo } = makeDeps();
    repo.seed(rep.id, 'PAID', '2026-03-02', '2026-03-06', 'APPROVED');
    repo.seed(rep.id, 'HALF_DAY', '2026-12-21', '2026-12-21', 'PENDING', 'FIRST_HALF');
    expect(await leaveBalance(rep, {}, deps)).toMatchObject({
      year: 2026,
      entitledDays: 16,
      approvedPaidDays: 5,
      pendingPaidDays: 0.5,
      remainingDays: 11,
      availableToRequestDays: 10.5,
    });
    expect((await leaveBalance(newbie, {}, deps)).isEligible).toBe(false);
    expect((await leaveBalance(manager, { employeeId: rep.id }, deps)).employee.id).toBe(rep.id);
    await expectApiError(leaveBalance(rep, { employeeId: engineer.id }, deps), 403, 'FORBIDDEN');
    await expectApiError(leaveBalance(manager, { employeeId: engineer.id }, deps), 404, 'NOT_FOUND');
  });
});
