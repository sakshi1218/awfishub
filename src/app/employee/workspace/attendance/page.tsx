'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarClock, Clock3, RefreshCw, Send } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { useWorkspaceRoot } from '@/components/employee/WorkspaceRouteContext';
import {
  classifyAttendanceRecord,
  EMPLOYEE_DASHBOARD_REFRESH_EVENT,
  getCorrectionEligibleDateKeys,
  getDashboardDateKey,
  getDashboardMonthRange,
  summarizeEmployeeAttendance,
} from '@/lib/employee-dashboard';

type AttendanceRow = {
  id: string; date: string; checkInTime: string | null; checkOutTime: string | null;
  status: string; workHours: number | null;
};
type CorrectionRow = {
  id: string; workDate: string; reason: string; status: string; kind: string;
  requestedCheckInTime: string | null; requestedCheckOutTime: string | null; requestedStatus: string | null;
  previousCheckInTime: string | null; previousCheckOutTime: string | null; previousStatus: string | null;
  reviewerId: string | null; reviewedAt: string | null; reviewComment: string | null;
  escalatedAt: string | null; escalatedToId: string | null; appliedAt: string | null; createdAt: string;
};
type Page<T> = { items: T[]; total: number; pageSize: number };
type LoadState = 'loading' | 'ready' | 'error' | 'unavailable';
const card = 'rounded-2xl border border-border bg-card p-5 shadow-sm';
const input = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';

class ApiUnavailable extends Error {}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
  const body = await response.json().catch(() => null);
  if (response.status === 403 || response.status === 404) throw new ApiUnavailable('This attendance information is unavailable for your account.');
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Attendance information could not be loaded.');
  return body as T;
}

async function getAll<T>(path: string): Promise<T[]> {
  const first = await getJson<Page<T>>(path);
  if (!Array.isArray(first.items) || !Number.isInteger(first.pageSize) || first.pageSize < 1) throw new Error('Attendance response was invalid.');
  const items = [...first.items];
  const pages = Math.ceil(first.total / first.pageSize);
  for (let page = 2; page <= pages; page += 1) {
    const url = new URL(path, window.location.origin);
    url.searchParams.set('page', String(page));
    items.push(...(await getJson<Page<T>>(`${url.pathname}${url.search}`)).items);
  }
  return items;
}

function statusLabel(value: string | null) {
  if (!value) return 'Not recorded';
  return value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function dateLabel(value: string) {
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(`${value.slice(0, 10)}T00:00:00+05:30`));
}
function timestampDateLabel(value: string) {
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(value));
}
function timeLabel(value: string | null) {
  if (!value) return 'Not recorded';
  return new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(value));
}
function correctionStage(row: CorrectionRow) {
  if (row.status === 'PENDING') return 'Manager review';
  if (row.status === 'ESCALATED') return 'HR review';
  if (row.status === 'APPLIED') return row.escalatedToId ? 'Completed after HR review' : 'Completed after manager review';
  if (row.status === 'REJECTED') return row.escalatedToId ? 'Rejected after HR review' : 'Rejected after manager review';
  return statusLabel(row.status);
}
function timeOnWorkDate(workDate: string, time: string) {
  return new Date(`${workDate}T${time}:00+05:30`).toISOString();
}

export default function EmployeeAttendancePage() {
  const workspaceRoot = useWorkspaceRoot();
  const { identity, status: authStatus } = useAuth();
  const [month, setMonth] = useState(() => getDashboardDateKey().slice(0, 7));
  const [attendance, setAttendance] = useState<AttendanceRow[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRow[]>([]);
  const [historyState, setHistoryState] = useState<LoadState>('loading');
  const [correctionState, setCorrectionState] = useState<LoadState>('loading');
  const [pageError, setPageError] = useState('');
  const [checkBusy, setCheckBusy] = useState(false);
  const [checkError, setCheckError] = useState('');
  const [correctionBusy, setCorrectionBusy] = useState(false);
  const [correctionError, setCorrectionError] = useState('');
  const [correctionSuccess, setCorrectionSuccess] = useState('');
  const [workDate, setWorkDate] = useState(() => getDashboardDateKey());
  const [requestedCheckIn, setRequestedCheckIn] = useState('');
  const [requestedCheckOut, setRequestedCheckOut] = useState('');
  const [requestedStatus, setRequestedStatus] = useState('');
  const [reason, setReason] = useState('');

  const canView = identity?.eligible === true && identity.employee.status === 'ACTIVE' && identity.capabilities['attendance.view']?.includes('OWN') === true;
  const canCheckIn = identity?.eligible === true && identity.employee.status === 'ACTIVE' && identity.capabilities['attendance.checkin']?.includes('OWN') === true;
  const canRequestCorrection = identity?.eligible === true && identity.employee.status === 'ACTIVE' && identity.capabilities['attendance.correction.request']?.includes('OWN') === true;
  const today = getDashboardDateKey();
  const eligibleDates = useMemo(() => getCorrectionEligibleDateKeys(today), [today]);
  const range = useMemo(() => getDashboardMonthRange(new Date(`${month}-15T12:00:00+05:30`)), [month]);
  const monthAttendance = useMemo(() => attendance.filter((row) => row.date.slice(0, 7) === month), [attendance, month]);
  const todayAttendance = attendance.find((row) => row.date.slice(0, 10) === today) ?? null;
  const correctionAttendance = attendance.find((row) => row.date.slice(0, 10) === workDate) ?? null;
  const summary = useMemo(() => summarizeEmployeeAttendance(monthAttendance, month), [monthAttendance, month]);

  const load = useCallback(async () => {
    if (!canView || !identity) {
      setHistoryState('unavailable');
      setCorrectionState('unavailable');
      return;
    }
    setHistoryState('loading');
    setCorrectionState(canRequestCorrection ? 'loading' : 'unavailable');
    setPageError('');
    try {
      const eligibleFrom = eligibleDates[0];
      const [monthRows, recentRows, correctionRows] = await Promise.all([
        getAll<AttendanceRow>(`/api/attendance?employeeId=${encodeURIComponent(identity.employee.id)}&from=${range.from}&to=${range.to}&page=1&pageSize=100`),
        getAll<AttendanceRow>(`/api/attendance?employeeId=${encodeURIComponent(identity.employee.id)}&from=${eligibleFrom}&to=${today}&page=1&pageSize=100`),
        canRequestCorrection
          ? getAll<CorrectionRow>(`/api/attendance/corrections?employeeId=${encodeURIComponent(identity.employee.id)}&page=1&pageSize=100`)
          : Promise.resolve([]),
      ]);
      const all = new Map<string, AttendanceRow>();
      for (const row of [...monthRows, ...recentRows]) all.set(row.id, row);
      setAttendance(Array.from(all.values()));
      setCorrections(correctionRows);
      setHistoryState('ready');
      setCorrectionState(canRequestCorrection ? 'ready' : 'unavailable');
    } catch (cause) {
      const state = cause instanceof ApiUnavailable ? 'unavailable' : 'error';
      setHistoryState(state);
      setCorrectionState(state);
      setPageError(cause instanceof Error ? cause.message : 'Attendance could not be loaded.');
    }
  }, [canRequestCorrection, canView, eligibleDates, identity, range.from, range.to, today]);

  useEffect(() => { if (authStatus === 'signed-in') void load(); }, [authStatus, load]);

  const doCheck = async (action: 'CHECK_IN' | 'CHECK_OUT') => {
    if (!canCheckIn || checkBusy) return;
    setCheckBusy(true); setCheckError('');
    try {
      const response = await fetch('/api/attendance', {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ action }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Attendance action could not be saved.');
      window.dispatchEvent(new Event(EMPLOYEE_DASHBOARD_REFRESH_EVENT));
      await load();
    } catch (cause) {
      setCheckError(cause instanceof Error ? cause.message : 'Attendance action could not be saved.');
    } finally { setCheckBusy(false); }
  };

  const submitCorrection = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canRequestCorrection || correctionBusy) return;
    if (!requestedCheckIn && !requestedCheckOut && !requestedStatus) {
      setCorrectionError('Enter at least one requested check-in, check-out, or attendance status.');
      return;
    }
    setCorrectionBusy(true); setCorrectionError(''); setCorrectionSuccess('');
    try {
      const response = await fetch('/api/attendance/corrections', {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          workDate, reason: reason.trim(),
          ...(requestedCheckIn ? { requestedCheckInTime: timeOnWorkDate(workDate, requestedCheckIn) } : {}),
          ...(requestedCheckOut ? { requestedCheckOutTime: timeOnWorkDate(workDate, requestedCheckOut) } : {}),
          ...(requestedStatus ? { requestedStatus } : {}),
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Correction request could not be submitted.');
      setReason(''); setRequestedCheckIn(''); setRequestedCheckOut(''); setRequestedStatus('');
      setCorrectionSuccess(`Correction request for ${dateLabel(workDate)} was submitted for manager review.`);
      window.dispatchEvent(new Event(EMPLOYEE_DASHBOARD_REFRESH_EVENT));
      await load();
    } catch (cause) {
      setCorrectionError(cause instanceof Error ? cause.message : 'Correction request could not be submitted.');
    } finally { setCorrectionBusy(false); }
  };

  if (authStatus === 'loading') return <p role="status" className={card}>Verifying employee attendance access…</p>;
  if (!identity?.eligible || identity.employee.status !== 'ACTIVE') return <section role="alert" className={card}><h1 className="font-semibold">Attendance unavailable</h1><p className="mt-2 text-sm text-muted-foreground">An active verified employee identity is required.</p></section>;

  return (
    <div className="space-y-5">
      <PageHeader title="Attendance" subtitle="Your recorded attendance and correction requests." icon={Clock3} actions={<button type="button" onClick={() => void load()} disabled={historyState === 'loading'} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${historyState === 'loading' ? 'animate-spin' : ''}`} />Refresh</button>} />

      <section className={card} aria-labelledby="today-attendance-heading">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="today-attendance-heading" className="text-sm font-bold">Today&apos;s attendance</h2><p className="mt-1 text-xs text-muted-foreground">India work date · {dateLabel(today)}</p></div><StatusBadge label={historyState === 'ready' ? todayAttendance ? statusLabel(todayAttendance.status) : 'No record' : historyState === 'loading' ? 'Loading' : 'Unavailable'} variant={todayAttendance?.status === 'ABSENT' ? 'danger' : todayAttendance ? 'success' : 'default'} /></div>
        {historyState === 'loading' ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading today&apos;s attendance…</p> : historyState === 'error' || historyState === 'unavailable' ? <p role={historyState === 'error' ? 'alert' : 'status'} className="mt-4 text-sm text-muted-foreground">{pageError || 'Attendance details are unavailable because attendance.view is not assigned.'}</p> : <>
          <div className="mt-4 grid gap-3 sm:grid-cols-4"><Info label="Check-in" value={timeLabel(todayAttendance?.checkInTime ?? null)} /><Info label="Check-out" value={timeLabel(todayAttendance?.checkOutTime ?? null)} /><Info label="Recorded duration" value={todayAttendance?.workHours === null || todayAttendance?.workHours === undefined ? todayAttendance?.checkInTime && !todayAttendance.checkOutTime ? 'In progress' : 'Not recorded' : `${todayAttendance.workHours.toFixed(2)} hours`} /><Info label="Record state" value={classifyAttendanceRecord(todayAttendance?.status ?? null)} /></div>
          {canCheckIn && <div className="mt-4 flex flex-wrap gap-2">{!todayAttendance && <button type="button" disabled={checkBusy} onClick={() => void doCheck('CHECK_IN')} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{checkBusy ? 'Saving…' : 'Check in'}</button>}{todayAttendance?.checkInTime && !todayAttendance.checkOutTime && <button type="button" disabled={checkBusy} onClick={() => void doCheck('CHECK_OUT')} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{checkBusy ? 'Saving…' : 'Check out'}</button>}{checkError && <p role="alert" className="self-center text-sm text-destructive">{checkError}</p>}</div>}
          {!canCheckIn && <p className="mt-3 text-xs text-muted-foreground">Check-in and check-out actions are unavailable because attendance.checkin:OWN is not assigned.</p>}
        </>}
      </section>

      <section className={card} aria-labelledby="monthly-attendance-heading">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 id="monthly-attendance-heading" className="text-sm font-bold">Daily and monthly history</h2><p className="mt-1 text-xs text-muted-foreground">Only recorded rows are counted. A recorded absence is distinct from a date with no attendance record.</p></div><label className="text-xs font-semibold" htmlFor="attendance-month">Month and year<input id="attendance-month" type="month" value={month} max={today.slice(0, 7)} onChange={(event) => setMonth(event.target.value)} className={input} /></label></div>
        {historyState === 'loading' ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading attendance history…</p> : historyState === 'error' || historyState === 'unavailable' ? <p role={historyState === 'error' ? 'alert' : 'status'} className="mt-4 text-sm text-muted-foreground">{pageError || 'Attendance history is unavailable because attendance.view:OWN is not assigned.'}</p> : <>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">{[
            ['Recorded days', summary.recordedDays], ['Present', summary.present], ['Recorded absences', summary.absent], ['Late', summary.late], ['Half day', summary.halfDay], ['On leave', summary.onLeave], ['Recorded hours', summary.workHours.toFixed(2)],
          ].map(([label, value]) => <Info key={label} label={String(label)} value={String(value)} />)}</div>
          {!monthAttendance.length ? <div className="mt-4 rounded-xl border border-dashed border-border p-6 text-center"><p className="text-sm font-semibold">No attendance records for this month</p><p className="mt-1 text-xs text-muted-foreground">Dates without a record are not classified as absences.</p></div> : <div className="mt-4 overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[720px] text-left text-sm"><thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Date', 'Check-in', 'Check-out', 'Duration', 'Recorded status'].map((label) => <th key={label} className="px-4 py-3">{label}</th>)}</tr></thead><tbody className="divide-y divide-border">{monthAttendance.map((row) => <tr key={row.id}><td className="px-4 py-3 font-medium">{dateLabel(row.date)}</td><td className="px-4 py-3">{timeLabel(row.checkInTime)}</td><td className="px-4 py-3">{timeLabel(row.checkOutTime)}</td><td className="px-4 py-3">{row.workHours === null ? 'Not recorded' : `${row.workHours.toFixed(2)} hours`}</td><td className="px-4 py-3"><StatusBadge label={classifyAttendanceRecord(row.status)} variant={row.status === 'ABSENT' ? 'danger' : 'info'} /></td></tr>)}</tbody></table></div>}
        </>}
      </section>

      <section className={card} aria-labelledby="correction-heading">
        <div className="flex items-center gap-2"><CalendarClock className="h-4 w-4 text-primary" /><h2 id="correction-heading" className="text-sm font-bold">Request an attendance correction</h2></div>
        {!canRequestCorrection ? <p className="mt-3 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">Correction requests are unavailable because attendance.correction.request:OWN is not assigned.</p> : <>
          <p className="mt-2 text-xs text-muted-foreground">Requests are limited by the existing seven-day policy. Manager review may escalate older requests to HR.</p>
          <form onSubmit={(event) => void submitCorrection(event)} className="mt-4 grid gap-4 lg:grid-cols-2">
            <label className="text-xs font-semibold">Eligible work date<select value={workDate} onChange={(event) => setWorkDate(event.target.value)} className={input}>{eligibleDates.map((date) => <option key={date} value={date}>{dateLabel(date)}{date === today ? ' · Today' : ''}</option>)}</select></label>
            <div className="rounded-xl border border-border bg-muted/20 p-3 text-xs"><p className="font-semibold">Original attendance details</p>{historyState !== 'ready' ? <p className="mt-2 text-muted-foreground">Original details are unavailable until attendance.view:OWN is available.</p> : correctionAttendance ? <p className="mt-2 leading-5">{dateLabel(workDate)} · {statusLabel(correctionAttendance.status)} · In {timeLabel(correctionAttendance.checkInTime)} · Out {timeLabel(correctionAttendance.checkOutTime)}{correctionAttendance.workHours === null ? '' : ` · ${correctionAttendance.workHours.toFixed(2)} hours`}</p> : <p className="mt-2 text-muted-foreground">No attendance row is recorded for this date. An approved correction may create one.</p>}</div>
            <label className="text-xs font-semibold">Requested check-in time<input type="time" value={requestedCheckIn} onChange={(event) => setRequestedCheckIn(event.target.value)} className={input} /></label>
            <label className="text-xs font-semibold">Requested check-out time<input type="time" value={requestedCheckOut} onChange={(event) => setRequestedCheckOut(event.target.value)} className={input} /></label>
            <label className="text-xs font-semibold">Requested attendance status<select value={requestedStatus} onChange={(event) => setRequestedStatus(event.target.value)} className={input}><option value="">Leave status unchanged</option>{['PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'ON_LEAVE'].map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}</select></label>
            <label className="text-xs font-semibold lg:row-span-2">Correction reason <span className="text-destructive">Required</span><textarea required maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} rows={4} className={input} /></label>
            <div className="flex flex-wrap items-center gap-3 lg:col-span-2"><button type="submit" disabled={correctionBusy} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Send className="h-4 w-4" />{correctionBusy ? 'Submitting…' : 'Submit correction request'}</button>{correctionError && <p role="alert" className="text-sm text-destructive">{correctionError}</p>}{correctionSuccess && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{correctionSuccess}</p>}</div>
          </form>
        </>}
      </section>

      <section className={card} aria-labelledby="correction-history-heading">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="correction-history-heading" className="text-sm font-bold">Correction request history</h2><p className="mt-1 text-xs text-muted-foreground">Only requests in your attendance scope are shown.</p></div><Link href={workspaceRoot} className="inline-flex items-center gap-1 text-xs font-semibold text-primary">Dashboard <ArrowRight className="h-3.5 w-3.5" /></Link></div>
        {correctionState === 'loading' ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading correction requests…</p> : correctionState === 'error' || correctionState === 'unavailable' ? <p role={correctionState === 'error' ? 'alert' : 'status'} className="mt-4 text-sm text-muted-foreground">{pageError || 'Correction request history is unavailable.'}</p> : !corrections.length ? <p className="mt-4 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No correction requests yet.</p> : <div className="mt-4 space-y-3">{corrections.map((row) => <article key={row.id} className="rounded-xl border border-border p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-sm font-semibold">{dateLabel(row.workDate)} · {correctionStage(row)}</h3><p className="mt-1 text-xs text-muted-foreground">Submitted {timestampDateLabel(row.createdAt)}{row.reviewedAt ? ` · Manager reviewed ${timestampDateLabel(row.reviewedAt)}` : ''}{row.appliedAt ? ` · Applied ${timestampDateLabel(row.appliedAt)}` : ''}</p></div><StatusBadge label={statusLabel(row.status)} variant={row.status === 'REJECTED' ? 'danger' : row.status === 'PENDING' || row.status === 'ESCALATED' ? 'warning' : 'success'} /></div><p className="mt-3 text-xs"><span className="font-semibold">Reason:</span> {row.reason}</p><p className="mt-1 text-xs text-muted-foreground"><span className="font-semibold text-foreground">Requested:</span> {row.requestedStatus ? statusLabel(row.requestedStatus) : 'Status unchanged'} · In {timeLabel(row.requestedCheckInTime)} · Out {timeLabel(row.requestedCheckOutTime)}</p>{row.reviewComment && <p className="mt-2 rounded-lg bg-muted/40 p-3 text-xs"><span className="font-semibold">Latest reviewer comment:</span> {row.reviewComment}</p>}<p className="mt-2 text-[11px] text-muted-foreground">The existing attendance correction API returns the current stage and latest manager comment; a full decision timeline is unavailable.</p></article>)}</div>}
      </section>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 rounded-xl bg-muted/50 p-3"><p className="truncate text-[10px] font-semibold uppercase text-muted-foreground">{label}</p><p className="mt-1 text-sm font-bold">{value}</p></div>;
}
