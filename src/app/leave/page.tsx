'use client';

import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import { CalendarDays, XCircle } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/shared/PageHeader';
import { PaidLeaveBalance } from '@/components/leave/PaidLeaveBalance';
import {
  HalfDayPortion,
  LEAVE_REQUESTS_CHANGED_EVENT,
  LEAVE_REQUESTS_STORAGE_KEY,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  getPaidLeaveStatus,
  readLeaveRequests,
  writeLeaveRequests,
} from '@/lib/leave';

const leaveTypes: LeaveType[] = ['Weekly Off', 'Paid Leave', 'Unpaid Leave', 'Half Day'];
const inputClass = 'mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-violet-400 focus:ring-2 focus:ring-violet-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-violet-950';
const cardClass = 'rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';
const primaryButtonClass = 'inline-flex items-center justify-center rounded-xl bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

const statusClass: Record<LeaveStatus, string> = {
  Pending: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  Approved: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  Declined: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  Cancelled: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

function formatDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatProfileDate(value: string | null) {
  if (!value) return 'Not provided';
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function LeavePage() {
  const { currentEmployee, isChairperson } = useApp();
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [leaveType, setLeaveType] = useState<LeaveType>('Paid Leave');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [portion, setPortion] = useState<HalfDayPortion | ''>('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    const refresh = () => {
      try {
        setRequests(readLeaveRequests());
        setStorageError(null);
      } catch {
        setRequests([]);
        setStorageError(
          'Leave requests could not be loaded from this browser. Saved data may be invalid or browser storage may be unavailable; it has not been changed.'
        );
      } finally {
        setLoaded(true);
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === LEAVE_REQUESTS_STORAGE_KEY || event.key === null) refresh();
    };
    refresh();
    window.addEventListener('storage', handleStorage);
    window.addEventListener(LEAVE_REQUESTS_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(LEAVE_REQUESTS_CHANGED_EVENT, refresh);
    };
  }, []);

  const ownRequests = useMemo(
    () => requests.filter((request) => request.employeeId === currentEmployee.id)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)),
    [requests, currentEmployee.id]
  );
  const leaveStatus = getPaidLeaveStatus(
    currentEmployee.joiningDate,
    currentEmployee.id,
    requests,
    new Date()
  );

  useEffect(() => {
    if (!leaveStatus.isEligible && (leaveType === 'Paid Leave' || leaveType === 'Half Day')) {
      setLeaveType('Weekly Off');
      setPortion('');
    }
  }, [leaveStatus.isEligible, leaveType]);

  if (isChairperson) {
    return (
      <main className="mx-auto max-w-2xl py-10">
        <section className={`${cardClass} p-6 sm:p-8`}>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">My Leave is for employees</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
            Founder requests are managed in the HR Leave Management workspace.
          </p>
        </section>
      </main>
    );
  }

  const submitRequest = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    setFeedback('');

    if ((leaveType === 'Paid Leave' || leaveType === 'Half Day') && !leaveStatus.isEligible) {
      setSubmitError(
        leaveStatus.joiningDate
          ? `Paid Leave and Half Day are unavailable until probation completes on ${formatProfileDate(leaveStatus.eligibilityDate)}.`
          : 'Paid Leave and Half Day are unavailable because your joining date is missing.'
      );
      return;
    }

    const requestStart = startDate;
    const requestEnd = leaveType === 'Half Day' ? startDate : endDate;
    if (!requestStart || !requestEnd || requestEnd < requestStart) {
      setSubmitError('Choose a valid date range. The end date must be on or after the start date.');
      return;
    }
    if (!reason.trim()) {
      setSubmitError('Add a reason for your request.');
      return;
    }

    const newRequest: LeaveRequest = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      employeeId: currentEmployee.id,
      employeeName: currentEmployee.name,
      leaveType,
      startDate: requestStart,
      endDate: requestEnd,
      portion: leaveType === 'Half Day' ? portion as HalfDayPortion : null,
      reason: reason.trim(),
      status: 'Pending',
      submittedAt: new Date().toISOString(),
    };

    try {
      const currentRequests = readLeaveRequests();
      writeLeaveRequests([...currentRequests, newRequest]);
      setRequests([...currentRequests, newRequest]);
      setStartDate('');
      setEndDate('');
      setPortion('');
      setReason('');
      setFeedback('Your leave request has been submitted to HR.');
    } catch {
      setSubmitError('Your request could not be saved in this browser. Check browser storage availability and try again.');
    }
  };

  const cancelPendingRequest = (requestId: string) => {
    setSubmitError(null);
    setFeedback('');
    try {
      const currentRequests = readLeaveRequests();
      const target = currentRequests.find(
        (request) => request.id === requestId && request.employeeId === currentEmployee.id
      );
      if (!target || target.status !== 'Pending') {
        setSubmitError('Only your pending leave requests can be cancelled.');
        return;
      }

      const nextRequests = currentRequests.map((request) =>
        request.id === requestId ? { ...request, status: 'Cancelled' as const } : request
      );
      writeLeaveRequests(nextRequests);
      setRequests(nextRequests);
      setFeedback('Your pending leave request has been cancelled.');
    } catch {
      setSubmitError('Your request could not be cancelled in this browser. Check browser storage availability and try again.');
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title="My Leave"
        subtitle="Submit a request for HR to review and follow its status here."
        icon={CalendarDays}
      />

      <section className={`${cardClass} p-4 sm:p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">{currentEmployee.name}</h2>
            <p className="mt-1 text-xs text-slate-500">
              {currentEmployee.permanentId} · {currentEmployee.department}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Joined {formatProfileDate(currentEmployee.joiningDate)}
            </p>
          </div>
          <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            leaveStatus.isEligible
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
          }`}>
            {leaveStatus.isEligible ? 'Paid leave eligible' : leaveStatus.joiningDate ? 'Probation in progress' : 'Joining date missing'}
          </span>
        </div>
        <div className="mt-4 border-t border-slate-100 pt-1 dark:border-slate-800">
          <PaidLeaveBalance status={leaveStatus} loaded={loaded} error={storageError} />
        </div>
      </section>

      {storageError && (
        <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          {storageError}
        </p>
      )}

      <section className={`${cardClass} p-4 sm:p-5`}>
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">Apply for leave</h2>
        <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
          Requests are stored in this browser and reviewed by HR.
        </p>
        <form onSubmit={submitRequest} className="mt-4 space-y-4">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Leave type
            <select
              aria-describedby={!leaveStatus.isEligible ? 'paid-leave-eligibility-help' : undefined}
              value={leaveType}
              onChange={(event) => {
                const nextType = event.target.value as LeaveType;
                setLeaveType(nextType);
                if (nextType === 'Half Day') setPortion('');
              }}
              className={inputClass}
              required
            >
              {leaveTypes.map((type) => (
                <option
                  key={type}
                  value={type}
                  disabled={(type === 'Paid Leave' || type === 'Half Day') && !leaveStatus.isEligible}
                >
                  {type}
                  {(type === 'Paid Leave' || type === 'Half Day') && !leaveStatus.isEligible
                    ? ' — after probation'
                    : ''}
                </option>
              ))}
            </select>
          </label>
          {!leaveStatus.isEligible && (
            <p id="paid-leave-eligibility-help" className="-mt-2 text-xs leading-5 text-amber-800 dark:text-amber-300">
              {leaveStatus.joiningDate
                ? `Paid Leave and Half Day are disabled until ${formatProfileDate(leaveStatus.eligibilityDate)}.`
                : 'Paid Leave and Half Day are disabled because your joining date is missing.'}{' '}
              Weekly Off and Unpaid Leave are still available.
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {leaveType === 'Half Day' ? 'Date' : 'Start date'}
              <input
                type="date"
                required
                value={startDate}
                onChange={(event) => {
                  setStartDate(event.target.value);
                  if (leaveType === 'Half Day') setEndDate(event.target.value);
                }}
                className={inputClass}
              />
            </label>
            {leaveType !== 'Half Day' && (
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                End date
                <input
                  type="date"
                  required
                  min={startDate || undefined}
                  value={endDate}
                  onChange={(event) => setEndDate(event.target.value)}
                  className={inputClass}
                />
              </label>
            )}
            {leaveType === 'Half Day' && (
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Half
                <select
                  value={portion}
                  onChange={(event) => setPortion(event.target.value as HalfDayPortion)}
                  className={inputClass}
                  required
                >
                  <option value="" disabled>Select a half</option>
                  <option>First Half</option>
                  <option>Second Half</option>
                </select>
              </label>
            )}
          </div>

          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Reason
            <textarea
              required
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className={inputClass}
              placeholder="Share a brief reason for your request"
            />
          </label>
          {submitError && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{submitError}</p>}
          {feedback && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{feedback}</p>}
          <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
            <button type="submit" disabled={!loaded || Boolean(storageError)} className={primaryButtonClass}>
              Submit request
            </button>
          </div>
        </form>
      </section>

      <section className={`${cardClass} p-4 sm:p-5`}>
        <div className="mb-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">My request history</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Only requests submitted by your current employee profile appear here.</p>
        </div>
        {!loaded ? (
          <p role="status" className="text-sm text-slate-500">Loading your requests…</p>
        ) : storageError ? (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">Request history is unavailable until browser storage can be read.</p>
        ) : ownRequests.length ? (
          <div className="space-y-3">
            {ownRequests.map((request) => (
              <article key={request.id} className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{request.leaveType}</h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {formatDate(request.startDate)}
                      {request.endDate !== request.startDate ? ` – ${formatDate(request.endDate)}` : ''}
                      {request.portion ? ` · ${request.portion}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusClass[request.status]}`}>
                      {request.status}
                    </span>
                    {currentEmployee.role === 'STAFF' && request.status === 'Pending' && (
                      <button
                        type="button"
                        onClick={() => cancelPendingRequest(request.id)}
                        aria-label={`Cancel ${request.leaveType} request`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 transition hover:border-rose-200 hover:text-rose-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-rose-900 dark:hover:text-rose-300"
                      >
                        <XCircle className="h-3 w-3" /> Cancel
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-600 dark:text-slate-300">{request.reason}</p>
              </article>
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
            You haven&apos;t submitted any leave requests yet.
          </p>
        )}
      </section>
      <p className="text-center text-[11px] leading-5 text-slate-500 dark:text-slate-400">
        Prototype only: employee profiles and browser storage do not verify identity or protect this data.
      </p>
    </div>
  );
}
