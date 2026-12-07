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
        <p role="status" className="mt-4 text-xs text-slate-500">Loading paid leave balance…</p>
      ) : error ? (
        <p className="mt-4 text-xs text-rose-700 dark:text-rose-300">
          Balance unavailable until leave storage can be read.
        </p>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="rounded-xl border border-violet-200 bg-violet-50 p-4 dark:border-violet-900 dark:bg-violet-950/40">
              <p className="text-xs font-semibold uppercase tracking-wide text-violet-800 dark:text-violet-300">
                Available · {status.year}
              </p>
              <p className="mt-1 text-3xl font-bold tracking-tight text-violet-950 dark:text-white">
                {status.isEligible ? status.remainingDays : '—'}
                {status.isEligible && (
                  <span className="ml-1 text-sm font-semibold">
                    {status.remainingDays === 1 ? 'day' : 'days'}
                  </span>
                )}
              </p>
              <p className="mt-1 text-xs text-violet-800 dark:text-violet-300">
                {status.isEligible
                  ? 'After approved paid leave'
                  : status.joiningDate
                  ? 'Unavailable during probation'
                  : 'Joining date required'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                <p className="text-xs text-slate-500">Entitlement (days)</p>
                <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{status.entitledDays}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                <p className="text-xs text-slate-500">Approved use (days)</p>
                <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{status.approvedPaidDays}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                <p className="text-xs text-slate-500">Pending paid (days)</p>
                <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{status.pendingPaidDays}</p>
              </div>
            </div>
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-600 dark:text-slate-400">
            For each January–December calendar year, the full-year entitlement is 16 days. In your first eligible year, it is prorated as 16 × (eligible calendar days from your eligibility date through December 31 ÷ days in that calendar year), then rounded down to the nearest 0.5 day.
          </p>
        </>
      )}
      <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
        {status.isEligible
          ? `Eligible from ${formatDate(status.eligibilityDate)}. Approved paid leave reduces your balance; pending requests are shown separately.`
          : status.joiningDate
          ? `Paid Leave and Half Day are unavailable during your six-month probation. You can request either starting ${formatDate(status.eligibilityDate)}. Weekly Off and Unpaid Leave remain available.`
          : 'Paid Leave and Half Day are unavailable until your joining date is recorded and six-month probation is complete. Weekly Off and Unpaid Leave remain available.'}
      </p>
    </>
  );
}
