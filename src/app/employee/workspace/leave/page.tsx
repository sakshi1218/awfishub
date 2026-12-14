'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, RefreshCw, Send, XCircle } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { useWorkspaceRoot } from '@/components/employee/WorkspaceRouteContext';
import { EMPLOYEE_DASHBOARD_REFRESH_EVENT, getDashboardDateKey } from '@/lib/employee-dashboard';

type LeaveApproval = { id: string; stage: string; decision: string; comment: string | null; decidedAt: string; actor: { name: string } };
type LeaveRequest = {
  id: string; leaveNumber: string; leaveType: string; leaveTypeLabel: string; halfDayPortion: string | null;
  startDate: string; endDate: string; duration: string; totalDays: number; reason: string; status: string;
  currentStage: string | null; createdAt: string; approvals?: LeaveApproval[];
};
type Holiday = { id: string; name: string; date: string; type: string | null };
type Page<T> = { items: T[]; total: number; pageSize: number };
type LoadState = 'loading' | 'ready' | 'error' | 'unavailable';
type LeaveBalance = { casual: number; sick: number; privilege: number } | null;
type BalanceResponse = { employee: { leaveBalances: LeaveBalance } };

const LEAVE_TYPES = [
  ['CASUAL', 'Casual Leave'],
  ['SICK', 'Sick Leave'],
  ['PRIVILEGE', 'Paid/Earned Leave'],
  ['UNPAID', 'Unpaid Leave'],
] as const;
const card = 'rounded-2xl border border-border bg-card p-5 shadow-sm';
const input = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';
class ApiUnavailable extends Error {}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
  const body = await response.json().catch(() => null);
  if (response.status === 403 || response.status === 404) throw new ApiUnavailable('This leave information is unavailable for your account.');
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Leave information could not be loaded.');
  return body as T;
}
async function getAll<T>(path: string): Promise<T[]> {
  const first = await getJson<Page<T>>(path);
  if (!Array.isArray(first.items) || !Number.isInteger(first.pageSize) || first.pageSize < 1) throw new Error('Leave response was invalid.');
  const items = [...first.items];
  const pages = Math.ceil(first.total / first.pageSize);
  for (let page = 2; page <= pages; page += 1) {
    const url = new URL(path, window.location.origin);
    url.searchParams.set('page', String(page));
    items.push(...(await getJson<Page<T>>(`${url.pathname}${url.search}`)).items);
  }
  return items;
}
function dateLabel(value: string) {
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(`${value.slice(0, 10)}T00:00:00+05:30`));
}
function timestampLabel(value: string) {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(value));
}
function statusLabel(value: string) { return value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()); }

export default function EmployeeLeavePage() {
  const workspaceRoot = useWorkspaceRoot();
  const { identity, status: authStatus } = useAuth();
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalance>(null);
  const [balanceState, setBalanceState] = useState<LoadState>('loading');
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [requestState, setRequestState] = useState<LoadState>('loading');
  const [requestError, setRequestError] = useState('');
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [holidayState, setHolidayState] = useState<LoadState>('loading');
  const [holidayError, setHolidayError] = useState('');
  const [success, setSuccess] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailState, setDetailState] = useState<LoadState>('ready');
  const [detailError, setDetailError] = useState('');
  const [leaveType, setLeaveType] = useState('CASUAL');
  const [startDate, setStartDate] = useState(() => getDashboardDateKey());
  const [endDate, setEndDate] = useState(() => getDashboardDateKey());
  const [duration, setDuration] = useState<'FULL_DAY' | 'HALF_DAY'>('FULL_DAY');
  const [halfDayPortion, setHalfDayPortion] = useState('FIRST_HALF');
  const [reason, setReason] = useState('');

  const isActive = authStatus === 'signed-in' && identity?.eligible === true && identity.employee.status === 'ACTIVE';
  const canView = isActive && identity?.capabilities['leave.view']?.includes('OWN') === true;
  const canRequest = isActive && identity?.capabilities['leave.request']?.includes('OWN') === true;
  const canCancel = isActive && identity?.capabilities['leave.cancel_own']?.includes('OWN') === true;
  const canViewHolidays = isActive && identity?.capabilities['holidays.view']?.includes('ORG') === true;
  const upcomingHolidays = useMemo(() => holidays.filter((holiday) => holiday.date.slice(0, 10) >= getDashboardDateKey()), [holidays]);

  const load = useCallback(async () => {
    if (!isActive || !identity) {
      setRequestState('unavailable'); setHolidayState('unavailable'); setBalanceState('unavailable');
      return;
    }
    setBalanceState('loading');
    try {
      const self = await getJson<BalanceResponse>('/api/me');
      setLeaveBalances(self.employee.leaveBalances);
      setBalanceState('ready');
    } catch (cause) {
      setLeaveBalances(null);
      setBalanceState(cause instanceof ApiUnavailable ? 'unavailable' : 'error');
    }
    if (canView) {
      setRequestState('loading'); setRequestError('');
      try {
        const rows = await getAll<LeaveRequest>(`/api/leave?employeeId=${encodeURIComponent(identity.employee.id)}&page=1&pageSize=100`);
        setRequests(rows); setRequestState('ready');
      } catch (cause) {
        setRequestState(cause instanceof ApiUnavailable ? 'unavailable' : 'error');
        setRequestError(cause instanceof Error ? cause.message : 'Leave requests could not be loaded.');
      }
    } else setRequestState('unavailable');

    if (canViewHolidays) {
      setHolidayState('loading'); setHolidayError('');
      try {
        const result = await getJson<{ items: Holiday[] }>('/api/holidays');
        setHolidays(result.items); setHolidayState('ready');
      } catch (cause) {
        setHolidayState(cause instanceof ApiUnavailable ? 'unavailable' : 'error');
        setHolidayError(cause instanceof Error ? cause.message : 'Company holidays could not be loaded.');
      }
    } else setHolidayState('unavailable');
  }, [canView, canViewHolidays, identity, isActive]);

  useEffect(() => { if (authStatus === 'signed-in') void load(); }, [authStatus, load]);

  const submitRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canRequest || submitting) return;
    setSubmitting(true); setFormError(''); setSuccess('');
    try {
      const response = await fetch('/api/leave', {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          leaveType, startDate, endDate: duration === 'HALF_DAY' ? startDate : endDate,
          duration, ...(duration === 'HALF_DAY' ? { halfDayPortion } : {}), reason: reason.trim(),
        }),
      });
      const body = await response.json().catch(() => null) as LeaveRequest | { error?: string } | null;
      if (!response.ok) throw new Error(body && 'error' in body && typeof body.error === 'string' ? body.error : 'Leave request could not be submitted.');
      const created = body as LeaveRequest;
      setSuccess(`${created.leaveNumber} was submitted. It is awaiting Manager review.`);
      setReason(''); setDuration('FULL_DAY'); setEndDate(startDate);
      window.dispatchEvent(new Event(EMPLOYEE_DASHBOARD_REFRESH_EVENT));
      await load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'Leave request could not be submitted.');
    } finally { setSubmitting(false); }
  };

  const openDetails = async (request: LeaveRequest) => {
    if (detailId === request.id) { setDetailId(null); return; }
    setDetailId(request.id); setDetailState('loading'); setDetailError('');
    try {
      const detail = await getJson<LeaveRequest>(`/api/leave/${encodeURIComponent(request.id)}`);
      setRequests((current) => current.map((row) => row.id === request.id ? detail : row));
      setDetailState('ready');
    } catch (cause) {
      setDetailState(cause instanceof ApiUnavailable ? 'unavailable' : 'error');
      setDetailError(cause instanceof Error ? cause.message : 'Approval history could not be loaded.');
    }
  };

  const cancelRequest = async (request: LeaveRequest) => {
    if (!canCancel || request.status !== 'PENDING' || cancellingId) return;
    setCancellingId(request.id); setCancelError(''); setSuccess('');
    try {
      const response = await fetch(`/api/leave/${encodeURIComponent(request.id)}`, {
        method: 'PATCH', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ action: 'CANCEL' }),
      });
      const body = await response.json().catch(() => null) as LeaveRequest | { error?: string } | null;
      if (!response.ok) throw new Error(body && 'error' in body && typeof body.error === 'string' ? body.error : 'Leave request could not be cancelled.');
      setSuccess(`${request.leaveNumber} was cancelled.`);
      window.dispatchEvent(new Event(EMPLOYEE_DASHBOARD_REFRESH_EVENT));
      await load();
    } catch (cause) {
      setCancelError(cause instanceof Error ? cause.message : 'Leave request could not be cancelled.');
    } finally { setCancellingId(null); }
  };

  if (authStatus === 'loading') return <p role="status" className={card}>Verifying employee leave access…</p>;
  if (!isActive) return <section role="alert" className={card}><h1 className="font-semibold">Leave management unavailable</h1><p className="mt-2 text-sm text-muted-foreground">An active verified employee identity is required.</p></section>;

  return (
    <div className="space-y-5">
      <PageHeader title="Leave Management" subtitle="Submit requests and follow their existing approval stages." icon={CalendarDays} actions={<button type="button" onClick={() => void load()} disabled={requestState === 'loading'} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${requestState === 'loading' ? 'animate-spin' : ''}`} />Refresh</button>} />

      <section className={card} aria-labelledby="leave-balances-heading">
        <h2 id="leave-balances-heading" className="text-sm font-bold">Configured leave balances</h2>
        {balanceState === 'loading' ? <p role="status" className="mt-3 text-sm text-muted-foreground">Loading configured leave values…</p> : leaveBalances ? <><div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{[
          ['Casual', leaveBalances.casual], ['Sick', leaveBalances.sick], ['Paid/Earned', leaveBalances.privilege],
        ].map(([label, value]) => <Info key={String(label)} label={`${label} · configured`} value={`${value} days`} />)}</div><p className="mt-3 text-xs text-muted-foreground">These are the configured values from your employee record. The current leave service does not maintain or calculate remaining balances, so no remaining amount is inferred here.</p></> : <p role="status" className="mt-3 text-sm text-muted-foreground">Configured balances are unavailable for this employee record.</p>}
      </section>

      <section className={card} aria-labelledby="leave-form-heading">
        <div className="flex items-center gap-2"><Send className="h-4 w-4 text-primary" /><h2 id="leave-form-heading" className="text-sm font-bold">Request leave</h2></div>
        {!canRequest ? <p className="mt-3 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">Leave requests are unavailable because leave.request:OWN is not assigned.</p> : <form onSubmit={(event) => void submitRequest(event)} className="mt-4 grid gap-4 lg:grid-cols-2">
          <label className="text-xs font-semibold">Leave type<select value={leaveType} onChange={(event) => setLeaveType(event.target.value)} className={input}>{LEAVE_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="text-xs font-semibold">Duration<select value={duration} onChange={(event) => setDuration(event.target.value as 'FULL_DAY' | 'HALF_DAY')} className={input}><option value="FULL_DAY">Full day(s)</option><option value="HALF_DAY">Half day</option></select></label>
          <label className="text-xs font-semibold">Start date<input required type="date" value={startDate} onChange={(event) => { setStartDate(event.target.value); if (duration === 'HALF_DAY') setEndDate(event.target.value); }} className={input} /></label>
          {duration === 'FULL_DAY' ? <label className="text-xs font-semibold">End date<input required type="date" min={startDate} value={endDate} onChange={(event) => setEndDate(event.target.value)} className={input} /></label> : <label className="text-xs font-semibold">Half-day portion<select value={halfDayPortion} onChange={(event) => setHalfDayPortion(event.target.value)} className={input}><option value="FIRST_HALF">First half</option><option value="SECOND_HALF">Second half</option></select></label>}
          <label className="text-xs font-semibold lg:col-span-2">Reason <span className="text-destructive">Required</span><textarea required maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} rows={4} className={input} /></label>
          <div className="flex flex-wrap items-center gap-3 lg:col-span-2"><button type="submit" disabled={submitting} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Send className="h-4 w-4" />{submitting ? 'Submitting…' : 'Submit leave request'}</button>{formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}{success && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{success}</p>}</div>
        </form>}
      </section>

      <section className={card} aria-labelledby="leave-history-heading">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="leave-history-heading" className="text-sm font-bold">Leave request history</h2><p className="mt-1 text-xs text-muted-foreground">Requests and decisions are loaded within your authorized employee scope.</p></div><Link href={workspaceRoot} className="inline-flex items-center gap-1 text-xs font-semibold text-primary">Dashboard <ArrowRight className="h-3.5 w-3.5" /></Link></div>
        {requestState === 'loading' ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading your leave requests…</p> : requestState === 'error' || requestState === 'unavailable' ? <p role={requestState === 'error' ? 'alert' : 'status'} className="mt-4 text-sm text-muted-foreground">{requestError || 'Leave history is unavailable because leave.view:OWN is not assigned.'}</p> : !requests.length ? <p className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No leave requests yet.</p> : <div className="mt-4 space-y-3">{requests.map((request) => <article key={request.id} className="rounded-xl border border-border p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-sm font-semibold">{request.leaveNumber} · {request.leaveTypeLabel}{request.halfDayPortion ? ` · ${statusLabel(request.halfDayPortion)}` : ''}</h3><p className="mt-1 text-xs text-muted-foreground">{dateLabel(request.startDate)}{request.endDate !== request.startDate ? ` – ${dateLabel(request.endDate)}` : ''} · {request.totalDays} {request.totalDays === 1 ? 'day' : 'days'}</p><p className="mt-1 text-xs text-muted-foreground">Current stage: {request.currentStage ? statusLabel(request.currentStage) : 'Complete'}</p></div><StatusBadge label={statusLabel(request.status)} variant={request.status === 'APPROVED' ? 'success' : request.status === 'REJECTED' ? 'danger' : request.status === 'PENDING' ? 'warning' : 'default'} /></div><p className="mt-3 text-xs"><span className="font-semibold">Reason:</span> {request.reason}</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => void openDetails(request)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold">{detailId === request.id ? 'Hide approval history' : 'Approval history'}</button>{canCancel && request.status === 'PENDING' && <button type="button" disabled={cancellingId !== null} onClick={() => void cancelRequest(request)} className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50"><XCircle className="h-3.5 w-3.5" />{cancellingId === request.id ? 'Cancelling…' : 'Cancel request'}</button>}</div>{detailId === request.id && <div className="mt-3 rounded-xl bg-muted/30 p-3">{detailState === 'loading' ? <p role="status" className="text-xs text-muted-foreground">Loading approval history…</p> : detailState === 'error' || detailState === 'unavailable' ? <p role={detailState === 'error' ? 'alert' : 'status'} className="text-xs text-muted-foreground">{detailError || 'Approval history is unavailable.'}</p> : request.approvals?.length ? <ol className="space-y-3">{request.approvals.map((approval) => <li key={approval.id} className="border-l-2 border-primary/40 pl-3"><p className="text-xs font-semibold">{statusLabel(approval.stage)} · {statusLabel(approval.decision)}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{approval.actor.name} · {timestampLabel(approval.decidedAt)}</p>{approval.comment && <p className="mt-1 text-xs">{approval.comment}</p>}</li>)}</ol> : <p className="text-xs text-muted-foreground">No approval decisions have been recorded yet.</p>}</div>}</article>)}</div>}
        {cancelError && <p role="alert" className="mt-3 text-sm text-destructive">{cancelError}</p>}
      </section>

      <section className={card} aria-labelledby="upcoming-holidays-heading">
        <h2 id="upcoming-holidays-heading" className="text-sm font-bold">Upcoming company holidays</h2>
        {holidayState === 'loading' ? <p role="status" className="mt-3 text-sm text-muted-foreground">Loading holidays…</p> : holidayState === 'error' || holidayState === 'unavailable' ? <p role={holidayState === 'error' ? 'alert' : 'status'} className="mt-3 text-sm text-muted-foreground">{holidayError || 'Company holidays are unavailable because holidays.view:ORG is not assigned.'}</p> : !upcomingHolidays.length ? <p className="mt-3 rounded-xl border border-dashed border-border p-5 text-center text-sm text-muted-foreground">No upcoming company holidays are listed.</p> : <ul className="mt-3 divide-y divide-border">{upcomingHolidays.map((holiday) => <li key={holiday.id} className="flex items-center justify-between gap-3 py-3"><div><p className="text-sm font-semibold">{holiday.name}</p><p className="mt-1 text-xs text-muted-foreground">{dateLabel(holiday.date)}</p></div>{holiday.type && <StatusBadge label={holiday.type} variant="info" />}</li>)}</ul>}
      </section>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl bg-muted/50 p-3"><p className="text-[10px] font-semibold uppercase text-muted-foreground">{label}</p><p className="mt-1 text-sm font-bold">{value}</p></div>;
}
