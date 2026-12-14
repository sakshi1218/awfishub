'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CalendarDays, CheckCircle2, Download, RefreshCw, XCircle } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { EMPLOYEE_DIRECTORY_CHANGED_EVENT, type EmployeeDirectoryRow } from '@/lib/employee-management';
import { buildHrLeaveBalances } from '@/lib/hr-leave-balances';
import { HRHolidayCalendar } from '@/components/hr/HRHolidayCalendar';
import { buildMonthlyLeaveReport, leaveReportCsv } from '@/lib/hr-leave-reports';

type Approval = { id: string; stage: string; decision: string; comment: string | null; decidedAt: string; actor: { id: string; employeeId: string; name: string } };
type LeaveRequest = {
  id: string; leaveNumber: string; employeeId: string; leaveType: string; leaveTypeLabel: string; halfDayPortion: string | null;
  startDate: string; endDate: string; duration: string; totalDays: number; reason: string; status: string; currentStage: string | null;
  employee: { id: string; employeeId: string; name: string; departmentId: string | null };
  approvals?: Approval[];
};
type LeaveResponse = { items: LeaveRequest[]; total: number; page: number; pageSize: number };
type LoadState = 'loading' | 'ready' | 'error';
type DecisionAction = 'APPROVE' | 'REJECT';
const PAGE_SIZE = 25;
const card = 'rounded-2xl border border-border bg-card p-5';

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : `Request failed (${response.status}).`);
  return body as T;
}
function dateLabel(value: string) { return new Date(`${value}T00:00:00`).toLocaleDateString(); }

export default function HRLeavePage() {
  const { identity, status: authStatus } = useAuth();
  const hasOrgLeaveView = identity?.capabilities['leave.view']?.includes('ORG') === true;
  const canApproveAtHr = identity?.capabilities['leave.approve.hr']?.includes('ORG') === true;
  const authorized = authStatus === 'signed-in' && identity?.eligible === true && identity.employee.status === 'ACTIVE'
    && identity.roles.includes('HR') && hasOrgLeaveView;
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [employees, setEmployees] = useState<EmployeeDirectoryRow[]>([]);
  const [tab, setTab] = useState<'requests' | 'balances' | 'holidays' | 'reports'>('requests');
  const [balanceYear, setBalanceYear] = useState(new Date().getFullYear());
  const [balanceSearch, setBalanceSearch] = useState('');
  const [balanceDepartment, setBalanceDepartment] = useState('');
  const [reportYear, setReportYear] = useState(() => Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date())));
  const [reportMonthNumber, setReportMonthNumber] = useState(() => new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', month: '2-digit' }).format(new Date()));
  const [reportSearch, setReportSearch] = useState('');
  const [reportDepartment, setReportDepartment] = useState('');
  const [reportLeaveType, setReportLeaveType] = useState('');
  const [reportStatus, setReportStatus] = useState('');
  const [reportPage, setReportPage] = useState(1);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [leaveType, setLeaveType] = useState('');
  const [requestStatus, setRequestStatus] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailState, setDetailState] = useState<LoadState>('ready');
  const [detailError, setDetailError] = useState('');
  const [decision, setDecision] = useState<{ item: LeaveRequest; action: DecisionAction } | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);
  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const requestedTab = searchParams.get('tab');
    if (requestedTab === 'requests' || requestedTab === 'balances' || requestedTab === 'holidays' || requestedTab === 'reports') setTab(requestedTab);
    const requestedStatus = searchParams.get('status');
    if (requestedStatus === 'PENDING' || requestedStatus === 'APPROVED' || requestedStatus === 'REJECTED' || requestedStatus === 'CANCELLED') setRequestStatus(requestedStatus);
  }, []);
  const directoryById = useMemo(() => new Map(employees.map((employee) => [employee.id, employee])), [employees]);
  const departments = useMemo(() => {
    const byId = new Map<string, string>();
    for (const employee of employees) if (employee.department) byId.set(employee.department.id, employee.department.name);
    return Array.from(byId, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [employees]);

  const load = useCallback(async () => {
    setState('loading'); setError(''); setSuccess('');
    try {
      const [directory, first] = await Promise.all([
        fetch('/api/employees', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(readJson<EmployeeDirectoryRow[]>),
        fetch('/api/leave?page=1&pageSize=100', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(readJson<LeaveResponse>),
      ]);
      if (!Array.isArray(directory) || !Array.isArray(first.items) || !first.pageSize) throw new Error('Leave request data response was invalid.');
      const all = [...first.items];
      const pages = Math.ceil(first.total / first.pageSize);
      for (let start = 2; start <= pages; start += 10) {
        const nextPages = await Promise.all(Array.from({ length: Math.min(10, pages - start + 1) }, (_, offset) =>
          fetch(`/api/leave?page=${start + offset}&pageSize=100`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(readJson<LeaveResponse>)));
        all.push(...nextPages.flatMap((result) => result.items));
      }
      setEmployees(directory); setRequests(all); setState('ready');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Leave requests could not be loaded.'); setState('error');
    }
  }, []);
  useEffect(() => { if (authorized) void load(); }, [authorized, load]);

  const openDetails = async (item: LeaveRequest) => {
    if (expandedId === item.id) { setExpandedId(null); return; }
    setExpandedId(item.id); setDetailState('loading'); setDetailError('');
    try {
      const detail = await fetch(`/api/leave/${encodeURIComponent(item.id)}`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(readJson<LeaveRequest>);
      setRequests((current) => current.map((row) => row.id === item.id ? detail : row));
      setDetailState('ready');
    } catch (cause) {
      setDetailError(cause instanceof Error ? cause.message : 'Request details could not be loaded.'); setDetailState('error');
    }
  };

  const submitDecision = async () => {
    if (!decision || decisionBusy || !canApproveAtHr || decision.item.status !== 'PENDING' || decision.item.currentStage !== 'HR'
      || decision.item.employeeId === identity?.employee.id || decisionReason.trim().length < 3) return;
    setDecisionBusy(true); setDecisionError('');
    try {
      await fetch(`/api/leave/${encodeURIComponent(decision.item.id)}`, {
        method: 'PATCH', credentials: 'same-origin', cache: 'no-store',
        headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ action: decision.action, comment: decisionReason.trim() }),
      }).then(readJson<LeaveRequest>);
      const successMessage = `${decision.item.leaveNumber} ${decision.action === 'APPROVE' ? 'approved at the HR stage' : 'rejected'}.`;
      setExpandedId(null); setDecision(null); setDecisionReason('');
      await load();
      setSuccess(successMessage);
      window.dispatchEvent(new Event(EMPLOYEE_DIRECTORY_CHANGED_EVENT));
    } catch (cause) {
      setDecisionError(cause instanceof Error ? cause.message : 'The leave decision could not be saved.');
    } finally { setDecisionBusy(false); }
  };

  const filtered = useMemo(() => requests.filter((item) => {
    const employee = directoryById.get(item.employeeId);
    const query = `${item.employee.name} ${item.employee.employeeId} ${item.leaveNumber} ${item.reason}`.toLowerCase();
    return (!search.trim() || query.includes(search.trim().toLowerCase()))
      && (!departmentId || item.employee.departmentId === departmentId)
      && (!leaveType || item.leaveType === leaveType)
      && (!requestStatus || item.status === requestStatus)
      && (!fromDate || item.endDate >= fromDate)
      && (!toDate || item.startDate <= toDate)
      && (!departmentId || employee?.department?.id === departmentId);
  }), [requests, directoryById, search, departmentId, leaveType, requestStatus, fromDate, toDate]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const awaitingHr = requests.filter((item) => item.status === 'PENDING' && item.currentStage === 'HR').length;
  const approved = requests.filter((item) => item.status === 'APPROVED').length;
  const rejected = requests.filter((item) => item.status === 'REJECTED').length;
  const balanceRows = useMemo(() => buildHrLeaveBalances(employees.map((employee) => ({
    id: employee.id, employeeId: employee.employeeId, name: employee.name, status: employee.status,
    joiningDate: employee.joiningDate ?? null, department: employee.department,
  })), requests.map((item) => ({
    employeeId: item.employeeId, leaveType: item.leaveType, startDate: item.startDate, endDate: item.endDate,
    halfDayPortion: item.halfDayPortion, totalDays: item.totalDays, status: item.status,
  })), balanceYear), [employees, requests, balanceYear]);
  const filteredBalances = balanceRows.filter((row) => (!balanceDepartment || employees.find((employee) => employee.id === row.employeeId)?.department?.id === balanceDepartment)
    && (!balanceSearch.trim() || `${row.employeeName} ${row.employeeCode} ${row.department}`.toLowerCase().includes(balanceSearch.trim().toLowerCase())));
  const reportMonth = `${reportYear}-${reportMonthNumber}`;
  const report = useMemo(() => buildMonthlyLeaveReport(requests, employees.map((employee) => ({
    id: employee.id, employeeId: employee.employeeId, name: employee.name, department: employee.department,
  })), reportMonth, { search: reportSearch, departmentId: reportDepartment, leaveType: reportLeaveType, status: reportStatus }),
  [requests, employees, reportMonth, reportSearch, reportDepartment, reportLeaveType, reportStatus]);
  const reportPageCount = Math.max(1, Math.ceil(report.items.length / PAGE_SIZE));
  const reportVisible = report.items.slice((reportPage - 1) * PAGE_SIZE, reportPage * PAGE_SIZE);
  const reportYears = useMemo(() => {
    const years = new Set<number>([new Date().getFullYear(), reportYear]);
    for (const item of requests) {
      const start = Number(item.startDate.slice(0, 4));
      const end = Number(item.endDate.slice(0, 4));
      for (let year = start; year <= end; year++) if (Number.isInteger(year)) years.add(year);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [requests, reportYear]);
  const exportReport = () => {
    const blob = new Blob([`\uFEFF${leaveReportCsv(report.items)}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = `leave-report-${reportMonth}.csv`; anchor.click();
    URL.revokeObjectURL(url);
  };

  if (authStatus === 'loading') return <main className="p-8"><p role="status">Checking leave access…</p></main>;
  if (!authorized) return <main className="mx-auto max-w-2xl p-8"><section role="alert" className={`${card} text-center`}><h1 className="text-lg font-semibold">Leave management access denied</h1><p className="mt-2 text-sm text-muted-foreground">This page requires an active HR identity and effective leave.view:ORG permission.</p></section></main>;

  return <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <PageHeader title="Leave Management" subtitle="Review leave requests and decisions at the HR approval stage." icon={CalendarDays} badge="HR workspace" actions={<button type="button" onClick={() => void load()} disabled={state === 'loading'} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${state === 'loading' ? 'animate-spin' : ''}`}/>Refresh</button>}/>
    {success && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</p>}
    {state === 'error' && <section role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><div className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4"/><div><p className="font-semibold">Leave requests could not be loaded</p><p className="mt-1">{error}</p><button type="button" onClick={() => void load()} className="mt-2 underline">Try again</button></div></div></section>}
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Leave request totals">
      {[["Total requests", requests.length], ['Awaiting HR approval', awaitingHr], ['Approved', approved], ['Rejected', rejected]].map(([label, value]) => <article key={label} className={card}><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-3xl font-bold">{state === 'loading' ? '…' : state === 'error' ? '—' : value}</p></article>)}
    </section>
    <div role="tablist" aria-label="Leave workspace sections" className="flex gap-2 border-b border-border"><button type="button" role="tab" aria-selected={tab === 'requests'} onClick={() => setTab('requests')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'requests' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}>Leave Requests</button><button type="button" role="tab" aria-selected={tab === 'balances'} onClick={() => setTab('balances')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'balances' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}>Leave Balances</button><button type="button" role="tab" aria-selected={tab === 'holidays'} onClick={() => setTab('holidays')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'holidays' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}>Holiday Calendar</button><button type="button" role="tab" aria-selected={tab === 'reports'} onClick={() => setTab('reports')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'reports' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}>Leave Reports</button></div>
    {tab === 'requests' && <section className={`${card} space-y-4`}>
      <div className="grid gap-3 lg:grid-cols-3">
        <label className="text-sm font-medium">Search employees or requests<input value={search} onChange={(event) => { setPage(1); setSearch(event.target.value); }} placeholder="Employee, ID, request number or reason" className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"/></label>
        <label className="text-sm font-medium">Department<select value={departmentId} onChange={(event) => { setPage(1); setDepartmentId(event.target.value); }} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
        <label className="text-sm font-medium">Leave type<select value={leaveType} onChange={(event) => { setPage(1); setLeaveType(event.target.value); }} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"><option value="">All leave types</option>{[['CASUAL', 'Casual Leave'], ['SICK', 'Sick Leave'], ['PRIVILEGE', 'Paid/Earned Leave'], ['UNPAID', 'Unpaid Leave']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-sm font-medium">Start date from<input type="date" value={fromDate} onChange={(event) => { setPage(1); setFromDate(event.target.value); }} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"/></label>
        <label className="text-sm font-medium">End date to<input type="date" value={toDate} onChange={(event) => { setPage(1); setToDate(event.target.value); }} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"/></label>
        <label className="text-sm font-medium">Request status<select value={requestStatus} onChange={(event) => { setPage(1); setRequestStatus(event.target.value); }} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"><option value="">All statuses</option>{['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].map((value) => <option key={value}>{value}</option>)}</select></label>
      </div>
      {state === 'loading' && <p role="status" className="py-8 text-sm text-muted-foreground">Loading leave requests…</p>}
      {state === 'ready' && !visible.length && <div className="py-10 text-center"><CalendarDays className="mx-auto h-8 w-8 text-slate-400"/><p className="mt-3 font-semibold">No leave requests found</p><p className="mt-1 text-sm text-muted-foreground">Try changing the filters, or check again after employees submit requests.</p></div>}
      {state === 'ready' && !!visible.length && <div className="overflow-x-auto"><table className="w-full min-w-[1120px] text-left text-sm"><thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Employee', 'Department', 'Leave type', 'Start date', 'End date', 'Duration', 'Status / stage', 'Reason', 'Details / actions'].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{visible.map((item) => {
        const employee = directoryById.get(item.employeeId);
        const canDecide = canApproveAtHr && item.status === 'PENDING' && item.currentStage === 'HR' && item.employeeId !== identity?.employee.id;
        return <tr key={item.id} className="align-top"><td className="px-3 py-3"><p className="font-semibold">{item.employee.name}</p><p className="text-xs text-muted-foreground">{item.employee.employeeId}</p></td><td className="px-3 py-3">{employee?.department?.name ?? 'Unassigned'}</td><td className="px-3 py-3">{item.leaveTypeLabel}{item.halfDayPortion ? ` · ${item.halfDayPortion.replace('_', ' ')}` : ''}</td><td className="px-3 py-3">{dateLabel(item.startDate)}</td><td className="px-3 py-3">{dateLabel(item.endDate)}</td><td className="px-3 py-3">{item.totalDays} {item.totalDays === 1 ? 'day' : 'days'}</td><td className="px-3 py-3"><span className="rounded-full bg-muted px-2 py-1 text-xs font-semibold">{item.status}</span><p className="mt-1 text-xs text-muted-foreground">{item.currentStage ?? 'Complete'}</p></td><td className="max-w-60 whitespace-normal px-3 py-3">{item.reason}</td><td className="px-3 py-3"><div className="flex flex-wrap gap-2"><button type="button" onClick={() => void openDetails(item)} className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold">{expandedId === item.id ? 'Hide details' : 'Details & history'}</button>{canDecide && <><button type="button" onClick={() => { setDecision({ item, action: 'APPROVE' }); setDecisionReason(''); setDecisionError(''); }} className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white"><CheckCircle2 className="h-3.5 w-3.5"/>Approve</button><button type="button" onClick={() => { setDecision({ item, action: 'REJECT' }); setDecisionReason(''); setDecisionError(''); }} className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-2.5 py-1.5 text-xs font-semibold text-white"><XCircle className="h-3.5 w-3.5"/>Reject</button></>}</div>{item.status === 'PENDING' && item.currentStage === 'HR' && !canApproveAtHr && <p className="mt-2 text-xs text-muted-foreground">Decision requires leave.approve.hr:ORG.</p>}{item.employeeId === identity?.employee.id && item.status === 'PENDING' && item.currentStage === 'HR' && <p className="mt-2 text-xs text-muted-foreground">Self-approval is not allowed.</p>}</td></tr>;
      })}</tbody></table>
      {expandedId && <div className="border-t border-border bg-muted/20 p-4">{detailState === 'loading' ? <p role="status" className="text-sm text-muted-foreground">Loading request details…</p> : detailState === 'error' ? <p role="alert" className="text-sm text-rose-700">{detailError}</p> : (() => { const item = requests.find((row) => row.id === expandedId); if (!item) return null; return <div><h2 className="font-semibold">Approval history · {item.leaveNumber}</h2><p className="mt-1 text-sm">Request reason: {item.reason}</p>{item.approvals?.length ? <ol className="mt-3 space-y-2">{item.approvals.map((approval) => <li key={approval.id} className="rounded-lg border border-border bg-card p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><span className="font-semibold">{approval.stage.replace(/_/g, ' ')} · {approval.decision}</span><time className="text-xs text-muted-foreground">{new Date(approval.decidedAt).toLocaleString()}</time></div><p className="mt-1 text-muted-foreground">{approval.actor.name} ({approval.actor.employeeId})</p>{approval.comment && <p className="mt-1">Reason: {approval.comment}</p>}</li>)}</ol> : <p className="mt-3 text-sm text-muted-foreground">No approval decisions have been recorded yet.</p>}</div>; })()}</div>}
      </div>}
      {state === 'ready' && filtered.length > PAGE_SIZE && <footer className="flex items-center justify-between border-t border-border pt-3 text-sm"><span>{filtered.length} requests · page {page} of {pageCount}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-50">Previous</button><button type="button" disabled={page >= pageCount} onClick={() => setPage((current) => current + 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-50">Next</button></div></footer>}
    </section>}
    {tab === 'balances' && <section className={`${card} space-y-4`}>
      <div><h2 className="font-semibold">Employee leave balances</h2><p className="mt-1 text-sm text-muted-foreground">Approved and pending usage comes from database leave requests. Allocations are shown only where an existing rule is configured.</p></div>
      <div className="flex flex-wrap items-end gap-3"><label className="text-sm font-medium">Year<input type="number" min={2000} max={2100} value={balanceYear} onChange={(event) => { const next = Number(event.target.value); if (Number.isInteger(next) && next >= 2000 && next <= 2100) setBalanceYear(next); }} className="mt-1 block w-32 rounded-lg border border-input bg-background px-3 py-2"/></label><label className="text-sm font-medium">Department<select value={balanceDepartment} onChange={(event) => setBalanceDepartment(event.target.value)} className="mt-1 block min-w-52 rounded-lg border border-input bg-background px-3 py-2"><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label><label className="min-w-56 flex-1 text-sm font-medium">Search employees<input value={balanceSearch} onChange={(event) => setBalanceSearch(event.target.value)} placeholder="Name or employee ID" className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"/></label></div>
      {state === 'loading' && <p role="status" className="py-8 text-sm text-muted-foreground">Loading employee leave balances…</p>}
      {state === 'error' && <p role="alert" className="py-6 text-sm text-rose-700">Balances are unavailable until authorized employee and leave records load successfully.</p>}
      {state === 'ready' && !filteredBalances.length && <p className="py-8 text-center text-sm text-muted-foreground">No employees match these balance filters.</p>}
      {state === 'ready' && !!filteredBalances.length && <div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-left text-sm"><thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Employee', 'Department', 'Leave type', 'Allocated', 'Approved used', 'Pending', 'Remaining', 'Allocation status'].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{filteredBalances.map((row) => <tr key={`${row.employeeId}-${row.leaveType}`}><td className="px-3 py-3"><p className="font-semibold">{row.employeeName}</p><p className="text-xs text-muted-foreground">{row.employeeCode}</p></td><td className="px-3 py-3">{row.department}</td><td className="px-3 py-3">{row.leaveType}</td><td className="px-3 py-3">{row.allocatedDays === null ? 'Not configured' : `${row.allocatedDays} days`}</td><td className="px-3 py-3">{row.approvedDays} days</td><td className="px-3 py-3">{row.pendingDays} days</td><td className="px-3 py-3">{row.remainingDays === null ? 'Not configured' : `${row.remainingDays} days`}</td><td className="px-3 py-3">{row.allocationState === 'CONFIGURED' ? 'Configured by existing policy' : row.allocationState === 'PROBATION' ? 'Unavailable during probation' : row.allocationState === 'JOINING_DATE_REQUIRED' ? 'Joining date required' : 'No allocation policy configured'}</td></tr>)}</tbody></table></div>}
      <p className="text-xs text-muted-foreground">Paid/Earned Leave uses the existing probation and annual entitlement calculation. Casual, Sick, and Unpaid leave allocations are not configured. Pending requests are not deducted from remaining entitlement; they are shown separately.</p>
    </section>}
    {tab === 'reports' && <section className={`${card} space-y-5`}>
      <header className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="font-semibold">Monthly leave reports</h2><p className="mt-1 text-sm text-muted-foreground">Requests overlapping the selected month are counted once. Approved duration is limited to calendar days in that month; holidays are not deducted.</p></div><button type="button" onClick={exportReport} disabled={state !== 'ready' || report.items.length === 0} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Download className="h-4 w-4"/>Export all matching rows</button></header>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <label className="text-sm font-medium">Month<select value={reportMonthNumber} onChange={(event) => { setReportPage(1); setReportMonthNumber(event.target.value); }} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2">{Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')).map((value) => <option key={value} value={value}>{new Date(Date.UTC(2026, Number(value) - 1, 1)).toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' })}</option>)}</select></label>
        <label className="text-sm font-medium">Year<select value={reportYear} onChange={(event) => { setReportPage(1); setReportYear(Number(event.target.value)); }} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2">{reportYears.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>
        <label className="text-sm font-medium">Department<select value={reportDepartment} onChange={(event) => { setReportPage(1); setReportDepartment(event.target.value); }} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}<option value="__unassigned">Unassigned</option></select></label>
        <label className="text-sm font-medium">Leave type<select value={reportLeaveType} onChange={(event) => { setReportPage(1); setReportLeaveType(event.target.value); }} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"><option value="">All leave types</option>{[['CASUAL','Casual Leave'],['SICK','Sick Leave'],['PRIVILEGE','Paid/Earned Leave'],['UNPAID','Unpaid Leave']].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-sm font-medium">Status<select value={reportStatus} onChange={(event) => { setReportPage(1); setReportStatus(event.target.value); }} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"><option value="">All statuses</option>{['APPROVED','PENDING','REJECTED','CANCELLED'].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label className="text-sm font-medium xl:col-span-1">Search employees<input value={reportSearch} onChange={(event) => { setReportPage(1); setReportSearch(event.target.value); }} placeholder="Name, ID, request or reason" className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2"/></label>
      </div>
      {state === 'loading' && <p role="status" className="py-8 text-sm text-muted-foreground">Loading authorized leave records…</p>}
      {state === 'error' && <p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-800">{error || 'Leave reports could not be loaded.'}</p>}
      {state === 'ready' && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6" aria-label="Monthly leave summary">
          {[[`Requests`,report.totalRequests],['Approved',report.statusCounts.APPROVED],['Pending',report.statusCounts.PENDING],['Rejected',report.statusCounts.REJECTED],['Cancelled',report.statusCounts.CANCELLED],['Approved days',report.approvedDays]].map(([label,value]) => <div key={label} className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-semibold">{value}</p></div>)}
        </div>
        {!report.items.length ? <div className="py-10 text-center"><CalendarDays className="mx-auto h-8 w-8 text-muted-foreground"/><p className="mt-3 font-semibold">No leave requests match this report</p><p className="mt-1 text-sm text-muted-foreground">Try another period or clear a filter.</p></div> : <>
          <div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="bg-muted/50 text-xs uppercase text-muted-foreground"><tr>{['Employee','Department','Request','Leave type','Dates','Days in month','Status','Reason'].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{reportVisible.map((item) => <tr key={item.id}><td className="px-3 py-3"><p className="font-semibold">{item.employee.name}</p><p className="text-xs text-muted-foreground">{item.employee.employeeId}</p></td><td className="px-3 py-3">{item.department}</td><td className="px-3 py-3">{item.leaveNumber}</td><td className="px-3 py-3">{item.leaveTypeLabel}</td><td className="whitespace-nowrap px-3 py-3">{dateLabel(item.startDate)} – {dateLabel(item.endDate)}</td><td className="px-3 py-3">{item.daysInPeriod}</td><td className="px-3 py-3">{item.status}</td><td className="max-w-64 whitespace-normal px-3 py-3">{item.reason}</td></tr>)}</tbody></table></div>
          {report.items.length > PAGE_SIZE && <footer className="flex items-center justify-between border-t border-border pt-3 text-sm"><span>{report.items.length} matching requests · page {reportPage} of {reportPageCount}</span><div className="flex gap-2"><button type="button" disabled={reportPage <= 1} onClick={() => setReportPage((current) => current - 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-50">Previous</button><button type="button" disabled={reportPage >= reportPageCount} onClick={() => setReportPage((current) => current + 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-50">Next</button></div></footer>}
        </>}
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="overflow-x-auto"><h3 className="mb-2 font-semibold">Employee summaries</h3><table className="w-full min-w-[650px] text-left text-sm"><thead className="bg-muted/50 text-xs"><tr>{['Employee','Requests','Approved','Pending','Rejected','Cancelled','Approved days'].map((heading) => <th key={heading} className="px-2 py-2">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{report.byEmployee.map((group) => <tr key={group.key}><td className="px-2 py-2">{group.label}</td><td className="px-2 py-2">{group.requestCount}</td><td className="px-2 py-2">{group.statusCounts.APPROVED}</td><td className="px-2 py-2">{group.statusCounts.PENDING}</td><td className="px-2 py-2">{group.statusCounts.REJECTED}</td><td className="px-2 py-2">{group.statusCounts.CANCELLED}</td><td className="px-2 py-2">{group.approvedDays}</td></tr>)}</tbody></table></div>
          <div className="overflow-x-auto"><h3 className="mb-2 font-semibold">Department statistics</h3><table className="w-full min-w-[650px] text-left text-sm"><thead className="bg-muted/50 text-xs"><tr>{['Department','Requests','Approved','Pending','Rejected','Cancelled','Approved days'].map((heading) => <th key={heading} className="px-2 py-2">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{report.byDepartment.map((group) => <tr key={group.key}><td className="px-2 py-2">{group.label}</td><td className="px-2 py-2">{group.requestCount}</td><td className="px-2 py-2">{group.statusCounts.APPROVED}</td><td className="px-2 py-2">{group.statusCounts.PENDING}</td><td className="px-2 py-2">{group.statusCounts.REJECTED}</td><td className="px-2 py-2">{group.statusCounts.CANCELLED}</td><td className="px-2 py-2">{group.approvedDays}</td></tr>)}</tbody></table></div>
          <div className="overflow-x-auto"><h3 className="mb-2 font-semibold">Leave type distribution</h3><table className="w-full min-w-[620px] text-left text-sm"><thead className="bg-muted/50 text-xs"><tr>{['Leave type','Requests','Approved','Pending','Rejected','Cancelled','Approved days'].map((heading) => <th key={heading} className="px-2 py-2">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{report.byLeaveType.map((group) => <tr key={group.key}><td className="px-2 py-2">{group.label}</td><td className="px-2 py-2">{group.requestCount}</td><td className="px-2 py-2">{group.statusCounts.APPROVED}</td><td className="px-2 py-2">{group.statusCounts.PENDING}</td><td className="px-2 py-2">{group.statusCounts.REJECTED}</td><td className="px-2 py-2">{group.statusCounts.CANCELLED}</td><td className="px-2 py-2">{group.approvedDays}</td></tr>)}</tbody></table></div>
        </div>
      </>}
    </section>}
    {tab === 'holidays' && <HRHolidayCalendar/>}
    {decision && <div role="presentation" className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"><section role="dialog" aria-modal="true" aria-labelledby="leave-decision-title" className="w-full max-w-lg space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xl"><h2 id="leave-decision-title" className="text-lg font-semibold">Confirm {decision.action === 'APPROVE' ? 'approval' : 'rejection'}</h2><p className="text-sm text-muted-foreground">{decision.item.leaveNumber} · {decision.item.employee.name} · {decision.item.leaveTypeLabel} · {decision.item.totalDays} days</p><p className="text-sm">This records your HR-stage decision. The remaining approval stages, if any, will continue under the existing workflow.</p><label className="block text-sm font-medium">Decision reason (required)<textarea rows={3} maxLength={1000} value={decisionReason} onChange={(event) => setDecisionReason(event.target.value)} className="mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2" placeholder="Explain the decision"/></label>{decisionError && <p role="alert" className="text-sm text-rose-700">{decisionError}</p>}<div className="flex justify-end gap-2"><button type="button" onClick={() => setDecision(null)} disabled={decisionBusy} className="rounded-lg border border-border px-3 py-2 text-sm font-semibold">Cancel</button><button type="button" onClick={() => void submitDecision()} disabled={decisionBusy || decisionReason.trim().length < 3} className={`rounded-lg px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 ${decision.action === 'APPROVE' ? 'bg-emerald-700' : 'bg-rose-700'}`}>{decisionBusy ? 'Submitting…' : `Confirm ${decision.action === 'APPROVE' ? 'approval' : 'rejection'}`}</button></div></section></div>}
  </main>;
}
