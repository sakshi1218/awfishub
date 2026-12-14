'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Clock3, RefreshCw, Users, CheckCircle2, XCircle } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { identityHolds } from '@/lib/session-identity-client';
import type { EmployeeDirectoryRow } from '@/lib/employee-management';
import { EMPLOYEE_DIRECTORY_CHANGED_EVENT } from '@/lib/employee-management';
import { attendanceCsv, buildMonthlyAttendanceRows, type MonthlyAttendanceRow } from '@/lib/attendance-monthly-report';

type AttendanceItem = {
  id: string; employeeId: string; date: string; checkInTime: string | null; checkOutTime: string | null;
  status: string; workHours: number | null; employee: { id: string; employeeId: string; name: string; departmentId: string | null };
};
type AttendanceResponse = { items: AttendanceItem[]; total: number; page: number; pageSize: number };
type CorrectionItem = {
  id: string; employeeId: string; workDate: string; kind: string; reason: string; status: string; createdAt: string;
  previousCheckInTime: string | null; previousCheckOutTime: string | null; previousStatus: string | null;
  requestedCheckInTime: string | null; requestedCheckOutTime: string | null; requestedStatus: string | null;
  employee: { id: string; employeeId: string; name: string; departmentId: string | null };
};
type CorrectionResponse = { items: CorrectionItem[]; total: number; page: number; pageSize: number };
type Department = { id: string; name: string };
type LoadState = 'loading' | 'ready' | 'error';
type Tab = 'daily' | 'corrections' | 'monthly';
const PAGE_SIZE = 50;

function todayInIndia() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function currentMonthInIndia() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${parts.find((part) => part.type === 'year')?.value}-${parts.find((part) => part.type === 'month')?.value}`;
}
function monthRange(value: string) {
  const [year, month] = value.split('-').map(Number);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${value}-01`, to: `${value}-${String(days).padStart(2, '0')}` };
}
function formatTime(value: string | null) {
  return value ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value)) : '—';
}
function formatWorkDate(value: string) { return new Date(`${value}T00:00:00`).toLocaleDateString(); }
function duration(row: AttendanceItem) {
  if (row.workHours !== null && Number.isFinite(row.workHours)) return `${row.workHours.toFixed(2)} hrs`;
  if (row.checkInTime && row.checkOutTime && new Date(row.checkOutTime) > new Date(row.checkInTime)) {
    return `${((new Date(row.checkOutTime).getTime() - new Date(row.checkInTime).getTime()) / 3_600_000).toFixed(2)} hrs`;
  }
  return '—';
}

async function responseJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : `Request failed (${response.status}).`);
  return body as T;
}

export default function HRAttendancePage() {
  const { identity, status: authStatus } = useAuth();
  const authorized = authStatus === 'signed-in' && identity?.eligible === true
    && identity.employee.status === 'ACTIVE' && identity.roles.includes('HR')
    && identity.capabilities['attendance.view']?.includes('ORG') === true
    && identityHolds(identity, 'employees.view');
  const [date, setDate] = useState(todayInIndia);
  const [departmentId, setDepartmentId] = useState('');
  const [search, setSearch] = useState('');
  const [employees, setEmployees] = useState<EmployeeDirectoryRow[]>([]);
  const [attendance, setAttendance] = useState<AttendanceItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<Tab>('daily');
  const [reportMonth, setReportMonth] = useState(currentMonthInIndia);
  const [reportSearch, setReportSearch] = useState('');
  const [reportDepartment, setReportDepartment] = useState('');
  const [reportPage, setReportPage] = useState(1);
  const [reportState, setReportState] = useState<LoadState>('loading');
  const [reportError, setReportError] = useState('');
  const [reportRows, setReportRows] = useState<MonthlyAttendanceRow[]>([]);
  const [corrections, setCorrections] = useState<CorrectionItem[]>([]);
  const [correctionState, setCorrectionState] = useState<LoadState>('loading');
  const [correctionError, setCorrectionError] = useState('');
  const [correctionStatus, setCorrectionStatus] = useState('');
  const [correctionSearch, setCorrectionSearch] = useState('');
  const [correctionPage, setCorrectionPage] = useState(1);
  const [decisionId, setDecisionId] = useState<string | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);
  useEffect(() => {
    const requestedTab = new URLSearchParams(window.location.search).get('tab');
    const requestedMonth = new URLSearchParams(window.location.search).get('date');
    const requestedStatus = new URLSearchParams(window.location.search).get('status');
    if (requestedTab === 'daily' || requestedTab === 'corrections' || requestedTab === 'monthly') setTab(requestedTab);
    if (requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth)) setReportMonth(requestedMonth);
    if (requestedMonth && /^\d{4}-\d{2}-\d{2}$/.test(requestedMonth)) setDate(requestedMonth);
    if (requestedStatus === 'ESCALATED') setCorrectionStatus(requestedStatus);
  }, []);
  const canReviewCorrections = identityHolds(identity, 'attendance.correction.admin');

  const load = useCallback(async () => {
    setState('loading'); setError('');
    try {
      const [directory, first] = await Promise.all([
        fetch('/api/employees', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(responseJson<EmployeeDirectoryRow[]>),
        fetch(`/api/attendance?from=${date}&to=${date}&page=1&pageSize=100`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(responseJson<AttendanceResponse>),
      ]);
      if (!Array.isArray(directory) || !Array.isArray(first.items)) throw new Error('Attendance data response was invalid.');
      const pages = Math.ceil(first.total / first.pageSize);
      const remaining = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, index) =>
        fetch(`/api/attendance?from=${date}&to=${date}&page=${index + 2}&pageSize=100`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(responseJson<AttendanceResponse>)));
      const records = [first, ...remaining].flatMap((result) => result.items);
      setEmployees(directory);
      setAttendance(records);
      const byId = new Map<string, string>();
      directory.forEach((employee) => { if (employee.department) byId.set(employee.department.id, employee.department.name); });
      setDepartments(Array.from(byId, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
      setState('ready');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Attendance data could not be loaded.');
      setState('error');
    }
  }, [date]);

  useEffect(() => { if (authorized) void load(); }, [authorized, load]);

  const loadCorrections = useCallback(async () => {
    setCorrectionState('loading'); setCorrectionError('');
    try {
      const first = await fetch('/api/attendance/corrections?page=1&pageSize=100', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(responseJson<CorrectionResponse>);
      if (!Array.isArray(first.items)) throw new Error('Correction request response was invalid.');
      const pages = Math.ceil(first.total / first.pageSize);
      const remaining = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, index) =>
        fetch(`/api/attendance/corrections?page=${index + 2}&pageSize=100`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(responseJson<CorrectionResponse>)));
      setCorrections([first, ...remaining].flatMap((result) => result.items));
      setCorrectionState('ready');
    } catch (cause) {
      setCorrectionError(cause instanceof Error ? cause.message : 'Correction requests could not be loaded.');
      setCorrectionState('error');
    }
  }, []);
  useEffect(() => { if (authorized && tab === 'corrections') void loadCorrections(); }, [authorized, tab, loadCorrections]);

  const loadMonthlyReport = useCallback(async () => {
    setReportState('loading'); setReportError('');
    try {
      const { from, to } = monthRange(reportMonth);
      const [directory, first] = await Promise.all([
        fetch('/api/employees', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(responseJson<EmployeeDirectoryRow[]>),
        fetch(`/api/attendance?from=${from}&to=${to}&page=1&pageSize=100`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(responseJson<AttendanceResponse>),
      ]);
      if (!Array.isArray(directory) || !Array.isArray(first.items) || !first.pageSize) throw new Error('Monthly attendance response was invalid.');
      const pages = Math.ceil(first.total / first.pageSize);
      const records = [...first.items];
      for (let start = 2; start <= pages; start += 10) {
        const pageResults = await Promise.all(Array.from({ length: Math.min(10, pages - start + 1) }, (_, offset) =>
          fetch(`/api/attendance?from=${from}&to=${to}&page=${start + offset}&pageSize=100`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(responseJson<AttendanceResponse>)));
        records.push(...pageResults.flatMap((result) => result.items));
      }
      setEmployees(directory);
      setReportRows(buildMonthlyAttendanceRows(directory, records));
      setReportState('ready');
    } catch (cause) {
      setReportError(cause instanceof Error ? cause.message : 'Monthly attendance report could not be loaded.');
      setReportState('error');
    }
  }, [reportMonth]);
  useEffect(() => { if (authorized && tab === 'monthly') void loadMonthlyReport(); }, [authorized, tab, loadMonthlyReport]);

  const decideCorrection = async (item: CorrectionItem, action: 'HR_APPROVE' | 'HR_REJECT') => {
    if (decisionBusy || item.status !== 'ESCALATED' || item.employeeId === identity?.employee.id || decisionReason.trim().length < 3) return;
    setDecisionBusy(true); setDecisionError('');
    try {
      const response = await fetch(`/api/attendance/corrections/${encodeURIComponent(item.id)}`, {
        method: 'PATCH', credentials: 'same-origin', cache: 'no-store',
        headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ action, comment: decisionReason.trim() }),
      });
      await responseJson<CorrectionItem>(response);
      setDecisionId(null); setDecisionReason('');
      await Promise.all([load(), loadCorrections()]);
      window.dispatchEvent(new Event(EMPLOYEE_DIRECTORY_CHANGED_EVENT));
    } catch (cause) {
      setDecisionError(cause instanceof Error ? cause.message : 'The correction decision could not be saved.');
    } finally { setDecisionBusy(false); }
  };

  const attendanceByEmployee = useMemo(() => new Map(attendance.map((row) => [row.employeeId, row])), [attendance]);
  const filtered = useMemo(() => employees.filter((employee) => {
    const matchesDepartment = !departmentId || employee.department?.id === departmentId;
    const text = `${employee.name} ${employee.employeeId}`.toLowerCase();
    return matchesDepartment && text.includes(search.trim().toLowerCase());
  }), [employees, departmentId, search]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const entries = Array.from(attendanceByEmployee.values());
  const checkedOut = entries.filter((row) => !!row.checkInTime && !!row.checkOutTime).length;
  const inProgress = entries.filter((row) => !!row.checkInTime && !row.checkOutTime).length;
  const filteredCorrections = corrections.filter((item) => (!correctionStatus || item.status === correctionStatus)
    && `${item.employee.name} ${item.employee.employeeId} ${item.reason}`.toLowerCase().includes(correctionSearch.trim().toLowerCase()));
  const correctionPages = Math.max(1, Math.ceil(filteredCorrections.length / PAGE_SIZE));
  const visibleCorrections = filteredCorrections.slice((correctionPage - 1) * PAGE_SIZE, correctionPage * PAGE_SIZE);
  const filteredReportRows = reportRows.filter((row) => (!reportDepartment || employees.find((employee) => employee.employeeId === row.employeeId)?.department?.id === reportDepartment)
    && `${row.name} ${row.employeeId} ${row.department}`.toLowerCase().includes(reportSearch.trim().toLowerCase()));
  const reportPages = Math.max(1, Math.ceil(filteredReportRows.length / PAGE_SIZE));
  const visibleReportRows = filteredReportRows.slice((reportPage - 1) * PAGE_SIZE, reportPage * PAGE_SIZE);
  const reportTotals = reportRows.reduce((total, row) => ({
    recordedDays: total.recordedDays + row.recordedDays, present: total.present + row.present, absent: total.absent + row.absent,
    late: total.late + row.late, halfDay: total.halfDay + row.halfDay, onLeave: total.onLeave + row.onLeave,
    workHours: total.workHours + row.workHours, noRecord: total.noRecord + Number(row.noRecord),
  }), { recordedDays: 0, present: 0, absent: 0, late: 0, halfDay: 0, onLeave: 0, workHours: 0, noRecord: 0 });
  const card = 'rounded-2xl border border-border bg-card p-5';

  if (authStatus === 'loading') return <main className="p-8"><p role="status">Checking attendance access…</p></main>;
  if (!authorized) return <main className="mx-auto max-w-2xl p-8"><section role="alert" className={`${card} text-center`}><h1 className="text-lg font-semibold">Attendance access denied</h1><p className="mt-2 text-sm text-muted-foreground">This page requires an active HR identity with effective organization attendance.view and employees.view permissions.</p></section></main>;

  return <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <PageHeader title="Attendance" subtitle="Daily attendance records from employee check-in and check-out activity." icon={Clock3} badge="HR workspace" actions={<button type="button" onClick={() => void load()} disabled={state === 'loading'} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${state === 'loading' ? 'animate-spin' : ''}`}/>Refresh</button>}/>
    <div role="tablist" aria-label="Attendance workspace sections" className="flex gap-2 border-b border-border"><button type="button" role="tab" aria-selected={tab === 'daily'} onClick={() => setTab('daily')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'daily' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}>Daily Attendance</button><button type="button" role="tab" aria-selected={tab === 'corrections'} onClick={() => setTab('corrections')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'corrections' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}>Correction Requests</button><button type="button" role="tab" aria-selected={tab === 'monthly'} onClick={() => setTab('monthly')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'monthly' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}>Monthly Reports</button></div>
    {tab === 'daily' && <>
    <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-4">
      <label className="text-sm font-medium">Date<input type="date" value={date} onChange={(event) => { setPage(1); setDate(event.target.value); }} className="mt-1 block rounded-lg border border-input bg-background px-3 py-2"/></label>
      <label className="text-sm font-medium">Department<select value={departmentId} onChange={(event) => { setPage(1); setDepartmentId(event.target.value); }} className="mt-1 block min-w-52 rounded-lg border border-input bg-background px-3 py-2"><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
      <label className="min-w-56 flex-1 text-sm font-medium">Search employees<input value={search} onChange={(event) => { setPage(1); setSearch(event.target.value); }} placeholder="Name or employee ID" className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"/></label>
    </div>
    {state === 'error' && <section role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><div className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4"/><div><p className="font-semibold">Attendance could not be loaded</p><p className="mt-1">{error}</p><button type="button" onClick={() => void load()} className="mt-2 underline">Try again</button></div></div></section>}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[['Employees in scope', employees.length], ['Attendance records', entries.length], ['Checked out', checkedOut], ['Currently checked in', inProgress]].map(([label, value]) => <article key={label} className={card}><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-3xl font-bold">{state === 'loading' ? '…' : value}</p></article>)}
    </div>
    <section className={`${card} overflow-hidden p-0`}>
      {state === 'loading' ? <p role="status" className="p-8 text-sm text-muted-foreground">Loading attendance records…</p> : !visible.length ? <div className="p-10 text-center"><Users className="mx-auto h-8 w-8 text-slate-400"/><p className="mt-3 font-semibold">No employees match these filters</p><p className="mt-1 text-sm text-muted-foreground">No attendance record is treated as an absence. Employees without a record are shown as “No record”.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[960px] text-left text-sm"><thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Employee', 'Department', 'Check-in', 'Check-out', 'Duration', 'Recorded status'].map((title) => <th key={title} className="px-4 py-3">{title}</th>)}</tr></thead><tbody className="divide-y divide-border">{visible.map((employee) => {
        const row = attendanceByEmployee.get(employee.id);
        const label = !row ? 'No record' : row.checkInTime && !row.checkOutTime ? 'Currently checked in' : row.status.replace(/_/g, ' ');
        return <tr key={employee.id}><td className="px-4 py-3.5"><p className="font-semibold">{employee.name}</p><p className="mt-0.5 text-xs text-muted-foreground">{employee.employeeId}</p></td><td className="px-4 py-3.5">{employee.department?.name ?? 'Unassigned'}</td><td className="px-4 py-3.5">{formatTime(row?.checkInTime ?? null)}</td><td className="px-4 py-3.5">{formatTime(row?.checkOutTime ?? null)}</td><td className="px-4 py-3.5">{row ? duration(row) : '—'}</td><td className="px-4 py-3.5">{label}</td></tr>;
      })}</tbody></table></div>}
      {state === 'ready' && filtered.length > PAGE_SIZE && <footer className="flex items-center justify-between border-t border-border px-4 py-3 text-sm"><span>{filtered.length} employees · page {page} of {totalPages}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-50">Previous</button><button type="button" disabled={page >= totalPages} onClick={() => setPage((current) => current + 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-50">Next</button></div></footer>}
    </section>
    </>}
    {tab === 'monthly' && <>
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-4">
        <label className="text-sm font-medium">Month and year<input type="month" value={reportMonth} onChange={(event) => { setReportPage(1); setReportMonth(event.target.value); }} className="mt-1 block rounded-lg border border-input bg-background px-3 py-2"/></label>
        <label className="text-sm font-medium">Department<select value={reportDepartment} onChange={(event) => { setReportPage(1); setReportDepartment(event.target.value); }} className="mt-1 block min-w-52 rounded-lg border border-input bg-background px-3 py-2"><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
        <label className="min-w-56 flex-1 text-sm font-medium">Search employees<input value={reportSearch} onChange={(event) => { setReportPage(1); setReportSearch(event.target.value); }} placeholder="Name or employee ID" className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"/></label>
        <button type="button" onClick={() => void loadMonthlyReport()} disabled={reportState === 'loading'} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-semibold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${reportState === 'loading' ? 'animate-spin' : ''}`}/>Refresh</button>
        <button type="button" onClick={() => { const blob = new Blob([`\uFEFF${attendanceCsv(filteredReportRows)}`], { type: 'text/csv;charset=utf-8' }); const href = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = href; link.download = `attendance-${reportMonth}.csv`; link.click(); URL.revokeObjectURL(href); }} disabled={reportState !== 'ready' || !filteredReportRows.length} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">Export CSV</button>
      </div>
      {reportState === 'error' && <section role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><p className="font-semibold">Monthly report could not be loaded</p><p className="mt-1">{reportError}</p><button type="button" onClick={() => void loadMonthlyReport()} className="mt-2 underline">Try again</button></section>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">{[['Employees in scope', reportRows.length], ['Recorded attendance days', reportTotals.recordedDays], ['Recorded absent entries', reportTotals.absent], ['Employees with no recorded attendance', reportTotals.noRecord], ['Present entries', reportTotals.present], ['Late entries', reportTotals.late], ['Half-day entries', reportTotals.halfDay], ['On-leave entries', reportTotals.onLeave], ['Recorded work hours', reportTotals.workHours.toFixed(2)]].map(([label, value]) => <article key={label} className={card}><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-3xl font-bold">{reportState === 'loading' ? '…' : reportState === 'error' ? '—' : value}</p></article>)}</div>
      <p className="text-xs text-muted-foreground">Absence counts include only records explicitly marked ABSENT. Employees with no attendance row are listed separately; missing rows are not treated as absences. Status totals count recorded attendance entries.</p>
      <section className={`${card} overflow-hidden p-0`}>
        {reportState === 'loading' && <p role="status" className="p-8 text-sm text-muted-foreground">Loading monthly attendance report…</p>}
        {reportState === 'ready' && !visibleReportRows.length && <p className="p-10 text-center text-sm text-muted-foreground">No employees match these report filters.</p>}
        {reportState === 'ready' && !!visibleReportRows.length && <div className="overflow-x-auto"><table className="w-full min-w-[1120px] text-left text-sm"><thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Employee', 'Department', 'Recorded days', 'Present', 'Absent', 'Late', 'Half-day', 'On leave', 'Work hours', 'Missing record'].map((title) => <th key={title} className="px-3 py-3">{title}</th>)}</tr></thead><tbody className="divide-y divide-border">{visibleReportRows.map((row) => <tr key={row.employeeId}><td className="px-3 py-3"><p className="font-semibold">{row.name}</p><p className="text-xs text-muted-foreground">{row.employeeId}</p></td><td className="px-3 py-3">{row.department}</td><td className="px-3 py-3">{row.recordedDays}</td><td className="px-3 py-3">{row.present}</td><td className="px-3 py-3">{row.absent}</td><td className="px-3 py-3">{row.late}</td><td className="px-3 py-3">{row.halfDay}</td><td className="px-3 py-3">{row.onLeave}</td><td className="px-3 py-3">{row.workHours.toFixed(2)}</td><td className="px-3 py-3">{row.noRecord ? 'No record this month' : '—'}</td></tr>)}</tbody></table></div>}
        {reportState === 'ready' && filteredReportRows.length > PAGE_SIZE && <footer className="flex items-center justify-between border-t border-border px-4 py-3 text-sm"><span>{filteredReportRows.length} employees · page {reportPage} of {reportPages}</span><div className="flex gap-2"><button type="button" disabled={reportPage <= 1} onClick={() => setReportPage((current) => current - 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-50">Previous</button><button type="button" disabled={reportPage >= reportPages} onClick={() => setReportPage((current) => current + 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-50">Next</button></div></footer>}
      </section>
    </>}
    {tab === 'corrections' && <section className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-end gap-3"><label className="min-w-56 flex-1 text-sm font-medium">Search requests<input value={correctionSearch} onChange={(event) => { setCorrectionPage(1); setCorrectionSearch(event.target.value); }} placeholder="Employee, ID or request reason" className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"/></label><label className="text-sm font-medium">Status<select value={correctionStatus} onChange={(event) => { setCorrectionPage(1); setCorrectionStatus(event.target.value); }} className="mt-1 block min-w-44 rounded-lg border border-input bg-background px-3 py-2"><option value="">All statuses</option>{['PENDING', 'ESCALATED', 'APPLIED', 'APPROVED', 'REJECTED'].map((value) => <option key={value}>{value}</option>)}</select></label><button type="button" onClick={() => void loadCorrections()} disabled={correctionState === 'loading'} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-semibold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${correctionState === 'loading' ? 'animate-spin' : ''}`}/>Refresh</button></div>
      {correctionState === 'loading' && <p role="status" className="py-8 text-sm text-muted-foreground">Loading correction requests…</p>}
      {correctionState === 'error' && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><p>{correctionError}</p><button type="button" onClick={() => void loadCorrections()} className="mt-2 underline">Try again</button></div>}
      {correctionState === 'ready' && !visibleCorrections.length && <div className="py-10 text-center"><p className="font-semibold">No correction requests found</p><p className="mt-1 text-sm text-muted-foreground">Requests will appear here when they are submitted through the existing attendance workflow.</p></div>}
      {correctionState === 'ready' && !!visibleCorrections.length && <div className="space-y-3">{visibleCorrections.map((item) => <article key={item.id} className="rounded-xl border border-border p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">{item.employee.name} <span className="font-mono text-xs text-muted-foreground">{item.employee.employeeId}</span></h2><p className="mt-1 text-sm text-muted-foreground">Attendance date: {formatWorkDate(item.workDate)} · {item.kind.replace(/_/g, ' ')}</p></div><span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold">{item.status.replace(/_/g, ' ')}</span></div><dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4"><div><dt className="text-xs text-muted-foreground">Original times</dt><dd className="mt-1">In {formatTime(item.previousCheckInTime)} · Out {formatTime(item.previousCheckOutTime)}</dd></div><div><dt className="text-xs text-muted-foreground">Requested times</dt><dd className="mt-1">In {item.requestedCheckInTime ? formatTime(item.requestedCheckInTime) : 'Unchanged'} · Out {item.requestedCheckOutTime ? formatTime(item.requestedCheckOutTime) : 'Unchanged'}</dd></div><div><dt className="text-xs text-muted-foreground">Status change</dt><dd className="mt-1">{item.previousStatus ?? '—'} → {item.requestedStatus ?? 'No change'}</dd></div><div><dt className="text-xs text-muted-foreground">Request reason</dt><dd className="mt-1">{item.reason}</dd></div></dl>
        {item.status === 'ESCALATED' && canReviewCorrections && item.employeeId !== identity?.employee.id && <div className="mt-4 border-t border-border pt-4">{decisionId !== item.id ? <button type="button" onClick={() => { setDecisionId(item.id); setDecisionReason(''); setDecisionError(''); }} className="rounded-lg border border-border px-3 py-2 text-sm font-semibold">Review escalated request</button> : <div className="space-y-3"><label className="block text-sm font-medium">Decision reason (required)<textarea rows={2} maxLength={1000} value={decisionReason} onChange={(event) => setDecisionReason(event.target.value)} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2" placeholder="Explain the decision"/></label>{decisionError && <p role="alert" className="text-sm text-rose-700">{decisionError}</p>}<div className="flex flex-wrap gap-2"><button type="button" onClick={() => void decideCorrection(item, 'HR_APPROVE')} disabled={decisionBusy || decisionReason.trim().length < 3} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"><CheckCircle2 className="h-4 w-4"/>{decisionBusy ? 'Saving…' : 'Approve correction'}</button><button type="button" onClick={() => void decideCorrection(item, 'HR_REJECT')} disabled={decisionBusy || decisionReason.trim().length < 3} className="inline-flex items-center gap-2 rounded-lg bg-rose-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"><XCircle className="h-4 w-4"/>{decisionBusy ? 'Saving…' : 'Reject correction'}</button><button type="button" onClick={() => setDecisionId(null)} disabled={decisionBusy} className="rounded-lg border border-border px-3 py-2 text-sm font-semibold">Cancel</button></div></div>}</div>}
        {item.status === 'ESCALATED' && !canReviewCorrections && <p className="mt-4 text-xs text-muted-foreground">Your account can view requests but does not have attendance.correction.admin permission to decide them.</p>}
      </article>)}</div>}
      {correctionState === 'ready' && filteredCorrections.length > PAGE_SIZE && <footer className="flex items-center justify-between border-t border-border pt-3 text-sm"><span>{filteredCorrections.length} requests · page {correctionPage} of {correctionPages}</span><div className="flex gap-2"><button type="button" disabled={correctionPage <= 1} onClick={() => setCorrectionPage((current) => current - 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-50">Previous</button><button type="button" disabled={correctionPage >= correctionPages} onClick={() => setCorrectionPage((current) => current + 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-50">Next</button></div></footer>}
    </section>}
  </main>;
}
