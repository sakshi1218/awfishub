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
const inputClass = 'mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm outline-none transition focus:ring-2 border-border bg-bg text-text focus:ring-accent/30';
const cardClass = 'rounded-2xl border border-border bg-surface';
const primaryButtonClass = 'inline-flex items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-contrast transition hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

const statusClass: Record<LeaveStatus, string> = {
  Pending: 'bg-warning/15 text-warning',
  Approved: 'bg-success/15 text-success',
  Declined: 'bg-danger/15 text-danger',
  Cancelled: 'bg-surface-2 text-text',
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
          <h1 className="text-xl font-bold tracking-tight text-text">My Leave is for employees</h1>
          <p className="mt-2 text-sm leading-6 text-text">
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
            <h2 className="text-sm font-bold text-text">{currentEmployee.name}</h2>
            <p className="mt-1 text-xs text-muted">
              {currentEmployee.permanentId} · {currentEmployee.department}
            </p>
            <p className="mt-1 text-[11px] text-muted">
              Joined {formatProfileDate(currentEmployee.joiningDate)}
            </p>
          </div>
          <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            leaveStatus.isEligible
              ? 'bg-success/15 text-success'
              : 'bg-warning/15 text-warning'
          }`}>
            {leaveStatus.isEligible ? 'Paid leave eligible' : leaveStatus.joiningDate ? 'Probation in progress' : 'Joining date missing'}
          </span>
        </div>
        <div className="mt-4 border-t pt-1 border-border">
          <PaidLeaveBalance status={leaveStatus} loaded={loaded} error={storageError} />
        </div>
      </section>

      {storageError && (
        <p role="alert" className="rounded-xl border px-4 py-3 text-sm border-danger/30 bg-danger/15 text-danger">
          {storageError}
        </p>
      )}

      <section className={`${cardClass} p-4 sm:p-5`}>
        <h2 className="text-sm font-bold text-text">Apply for leave</h2>
        <p className="mt-1 text-xs leading-5 text-muted">
          Requests are stored in this browser and reviewed by HR.
        </p>
        <form onSubmit={submitRequest} className="mt-4 space-y-4">
          <label className="block text-xs font-semibold text-text">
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
            <p id="paid-leave-eligibility-help" className="-mt-2 text-xs leading-5 text-warning">
              {leaveStatus.joiningDate
                ? `Paid Leave and Half Day are disabled until ${formatProfileDate(leaveStatus.eligibilityDate)}.`
                : 'Paid Leave and Half Day are disabled because your joining date is missing.'}{' '}
              Weekly Off and Unpaid Leave are still available.
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-text">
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
              <label className="block text-xs font-semibold text-text">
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
              <label className="block text-xs font-semibold text-text">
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

          <label className="block text-xs font-semibold text-text">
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
          {submitError && <p role="alert" className="text-sm text-danger">{submitError}</p>}
          {feedback && <p role="status" className="text-sm text-success">{feedback}</p>}
          <div className="flex justify-end border-t pt-4 border-border">
            <button type="submit" disabled={!loaded || Boolean(storageError)} className={primaryButtonClass}>
              Submit request
            </button>
          </div>
        </form>
      </section>

      <section className={`${cardClass} p-4 sm:p-5`}>
        <div className="mb-4">
          <h2 className="text-sm font-bold text-text">My request history</h2>
          <p className="mt-1 text-xs text-muted">Only requests submitted by your current employee profile appear here.</p>
        </div>
        {!loaded ? (
          <p role="status" className="text-sm text-muted">Loading your requests…</p>
        ) : storageError ? (
          <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm border-border text-muted">Request history is unavailable until browser storage can be read.</p>
        ) : ownRequests.length ? (
          <div className="space-y-3">
            {ownRequests.map((request) => (
              <article key={request.id} className="rounded-xl border p-3 border-border">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-text">{request.leaveType}</h3>
                    <p className="mt-1 text-xs text-muted">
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
                        className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition border-border text-text hover:border-danger/30 hover:text-danger"
                      >
                        <XCircle className="h-3 w-3" /> Cancel
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-text">{request.reason}</p>
              </article>
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm border-border text-muted">
            You haven&apos;t submitted any leave requests yet.
          </p>
        )}
      </section>
      <p className="text-center text-[11px] leading-5 text-muted">
        Prototype only: employee profiles and browser storage do not verify identity or protect this data.
      </p>
    </div>
  );
}
