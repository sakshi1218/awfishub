'use client';

import React from 'react';
import { PaidLeaveStatus } from '@/lib/leave';

type PaidLeaveBalanceProps = {
  status: PaidLeaveStatus;
  loaded: boolean;
  error?: string | null;
};

function formatDate(value: string | null) {
  if (!value) return 'Not provided';
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function PaidLeaveBalance({ status, loaded, error }: PaidLeaveBalanceProps) {
  return (
    <>
      {!loaded ? (
        <p role="status" className="mt-4 text-xs text-muted">Loading paid leave balance…</p>
      ) : error ? (
        <p className="mt-4 text-xs text-danger">
          Balance unavailable until leave storage can be read.
        </p>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="rounded-xl border p-4 border-accent/30 bg-accent-soft">
              <p className="text-xs font-semibold uppercase tracking-wide text-accent">
                Available · {status.year}
              </p>
              <p className="mt-1 text-3xl font-bold tracking-tight text-text">
                {status.isEligible ? status.remainingDays : '—'}
                {status.isEligible && (
                  <span className="ml-1 text-sm font-semibold">
                    {status.remainingDays === 1 ? 'day' : 'days'}
                  </span>
                )}
              </p>
              <p className="mt-1 text-xs text-accent">
                {status.isEligible
                  ? 'After approved paid leave'
                  : status.joiningDate
                  ? 'Unavailable during probation'
                  : 'Joining date required'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border p-3 border-border bg-surface">
                <p className="text-xs text-muted">Entitlement (days)</p>
                <p className="mt-1 text-lg font-bold text-text">{status.entitledDays}</p>
              </div>
              <div className="rounded-xl border p-3 border-border bg-surface">
                <p className="text-xs text-muted">Approved use (days)</p>
                <p className="mt-1 text-lg font-bold text-text">{status.approvedPaidDays}</p>
              </div>
              <div className="rounded-xl border p-3 border-border bg-surface">
                <p className="text-xs text-muted">Pending paid (days)</p>
                <p className="mt-1 text-lg font-bold text-text">{status.pendingPaidDays}</p>
              </div>
            </div>
          </div>
          <p className="mt-3 text-xs leading-5 text-muted">
            For each January–December calendar year, the full-year entitlement is 16 days. In your first eligible year, it is prorated as 16 × (eligible calendar days from your eligibility date through December 31 ÷ days in that calendar year), then rounded down to the nearest 0.5 day.
          </p>
        </>
      )}
      <p className="mt-3 rounded-lg px-3 py-2 text-xs leading-5 bg-surface-2/60 text-text">
        {status.isEligible
          ? `Eligible from ${formatDate(status.eligibilityDate)}. Approved paid leave reduces your balance; pending requests are shown separately.`
          : status.joiningDate
          ? `Paid Leave and Half Day are unavailable during your six-month probation. You can request either starting ${formatDate(status.eligibilityDate)}. Weekly Off and Unpaid Leave remain available.`
          : 'Paid Leave and Half Day are unavailable until your joining date is recorded and six-month probation is complete. Weekly Off and Unpaid Leave remain available.'}
      </p>
    </>
  );
}
