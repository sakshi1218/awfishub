'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, BarChart3, Download, RefreshCw, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHeader } from '@/components/shared/PageHeader';
import { workforceReportCsv, type WorkforceEmployee, type WorkforceSummary } from '@/lib/hr-workforce-reports';

type ReportData = {
  summary: WorkforceSummary;
  attendanceAvailable: boolean;
  attendance: { records: number; present: number; absent: number; late: number; halfDay: number; onLeave: number; workHours: number };
  leaveAvailable: boolean;
  leave: { requests: number; approved: number; pending: number; rejected: number; cancelled: number; approvedDays: number };
  lifecycle: { transfers: number; deactivations: number; reactivations: number };
  employees: WorkforceEmployee[];
  departments: Array<{ id: string; name: string }>;
};
type LoadState = 'loading' | 'ready' | 'error';
const colors = ['#65a30d', '#eab308', '#f97316', '#0ea5e9', '#8b5cf6'];
const card = 'rounded-2xl border border-border bg-card p-5';

function defaultRange() {
  const now = new Date();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return { from: `${today.slice(0, 4)}-01-01`, to: today };
}

function saveCsv(data: ReportData, from: string, to: string) {
  const blob = new Blob([`\uFEFF${workforceReportCsv(data.employees)}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = `awfishub-hr-report-${from}-to-${to}.csv`;
  anchor.click(); URL.revokeObjectURL(url);
}

async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : `Report request failed (${response.status}).`);
  return body as T;
}

export default function HRReportsPage() {
  const [range, setRange] = useState(defaultRange);
  const [departmentId, setDepartmentId] = useState('');
  const [data, setData] = useState<ReportData | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState('');
  const params = useMemo(() => new URLSearchParams({ from: range.from, to: range.to, ...(departmentId ? { departmentId } : {}) }), [range, departmentId]);

  const load = async () => {
    setState('loading'); setError('');
    try {
      const result = await readResponse<ReportData>(await fetch(`/api/hr/reports?${params}`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }));
      if (!result.summary || !Array.isArray(result.employees)) throw new Error('The HR report response was incomplete.');
      setData(result); setState('ready');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'HR reports could not be loaded.'); setState('error');
    }
  };
  useEffect(() => { void load(); }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const headcount = data?.summary.headcount;
  const attendanceBars = data ? [
    { name: 'Present', count: data.attendance.present }, { name: 'Absent', count: data.attendance.absent },
    { name: 'Late', count: data.attendance.late }, { name: 'Half day', count: data.attendance.halfDay }, { name: 'On leave', count: data.attendance.onLeave },
  ] : [];
  const leavePie = data ? [
    { name: 'Approved', value: data.leave.approved }, { name: 'Pending', value: data.leave.pending },
    { name: 'Rejected', value: data.leave.rejected }, { name: 'Cancelled', value: data.leave.cancelled },
  ] : [];

  return <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <PageHeader title="HR Reports & Analytics" subtitle="Current workforce snapshots and recorded attendance, leave, and lifecycle activity." icon={BarChart3} badge="Reports" actions={<div className="flex gap-2"><button type="button" onClick={() => data && saveCsv(data, range.from, range.to)} disabled={!data || state !== 'ready'} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"><Download className="h-4 w-4"/>Export CSV</button><button type="button" onClick={() => void load()} disabled={state === 'loading'} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${state === 'loading' ? 'animate-spin' : ''}`}/>Refresh</button></div>} />
    <section className={`${card} grid gap-4 md:grid-cols-[1fr_1fr_1.2fr]`} aria-label="Report filters">
      <label className="text-sm font-medium">From date<input type="date" value={range.from} max={range.to} onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))} className="mt-1 block w-full rounded-xl border border-input bg-background px-3 py-2.5"/></label>
      <label className="text-sm font-medium">To date<input type="date" value={range.to} min={range.from} max="2100-12-31" onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))} className="mt-1 block w-full rounded-xl border border-input bg-background px-3 py-2.5"/></label>
      <label className="text-sm font-medium">Department<select value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} className="mt-1 block w-full rounded-xl border border-input bg-background px-3 py-2.5"><option value="">All departments</option>{data?.departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
    </section>
    {state === 'loading' && <p role="status" className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Loading authorized HR report data…</p>}
    {state === 'error' && <section role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"><AlertCircle className="mb-2 h-5 w-5"/><h2 className="font-semibold">Reports unavailable</h2><p className="mt-1">{error}</p><button type="button" onClick={() => void load()} className="mt-3 rounded-lg border border-rose-300 px-3 py-2 font-semibold">Try again</button></section>}
    {state === 'ready' && data && <>
      {!headcount?.total && <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">No employee records match this report scope and department filter.</p>}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Workforce headcount statistics">
        {[
          ['Workforce', headcount?.total ?? 0], ['Active employees', headcount?.active ?? 0], ['Inactive employees', headcount?.inactive ?? 0], ['On leave', headcount?.onLeave ?? 0],
        ].map(([label, value], index) => <article key={label} className={card}><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p><Users className={`mt-3 h-4 w-4 ${index === 1 ? 'text-lime-700' : 'text-muted-foreground'}`}/></article>)}
      </section>
      <section className="grid gap-4 xl:grid-cols-2">
        <article className={card}><h2 className="font-semibold">Employees by department</h2>{data.summary.departments.length ? <div className="mt-4 h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.summary.departments} margin={{ left: 4, right: 12, bottom: 28 }}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="name" interval={0} angle={-15} textAnchor="end" tick={{ fontSize: 11 }}/><YAxis allowDecimals={false} tick={{ fontSize: 11 }}/><Tooltip/><Bar dataKey="count" name="Employees" fill="var(--primary)" radius={[5, 5, 0, 0]}>{data.summary.departments.map((item, index) => <Cell key={`${item.id}-${index}`} fill={colors[index % colors.length]}/>)}</Bar></BarChart></ResponsiveContainer></div> : <p className="py-12 text-center text-sm text-muted-foreground">No department data.</p>}</article>
        <article className={card}><h2 className="font-semibold">New joiners by month</h2><p className="mt-1 text-xs text-muted-foreground">Joining dates within the selected range</p>{data.summary.joinings.length ? <div className="mt-4 h-72"><ResponsiveContainer width="100%" height="100%"><LineChart data={data.summary.joinings}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="month" tick={{ fontSize: 11 }}/><YAxis allowDecimals={false} tick={{ fontSize: 11 }}/><Tooltip/><Line type="monotone" dataKey="count" name="New joiners" stroke="#65a30d" strokeWidth={3} dot={{ r: 4 }}/></LineChart></ResponsiveContainer></div> : <p className="py-12 text-center text-sm text-muted-foreground">No recorded joining dates in this range.</p>}</article>
        <article className={card}><h2 className="font-semibold">Employment tenure distribution</h2>{data.summary.tenure.some((item) => item.count) ? <div className="mt-4 h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.summary.tenure}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="band" tick={{ fontSize: 11 }}/><YAxis allowDecimals={false} tick={{ fontSize: 11 }}/><Tooltip/><Bar dataKey="count" name="Employees" fill="#0ea5e9" radius={[5, 5, 0, 0]}/></BarChart></ResponsiveContainer></div> : <p className="py-12 text-center text-sm text-muted-foreground">No tenure data.</p>}</article>
        <article className={card}><div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">Recorded attendance</h2><p className="mt-1 text-xs text-muted-foreground">Counts include recorded rows only; missing records are not treated as absences.</p></div><Link href={`/hr/workspace/attendance?tab=monthly&date=${range.to.slice(0, 7)}`} className="whitespace-nowrap text-xs font-semibold text-primary hover:underline">Detailed report</Link></div>{!data.attendanceAvailable ? <p className="py-12 text-center text-sm text-muted-foreground">Attendance report access is not available for this account.</p> : data.attendance.records ? <><p className="mt-3 text-sm text-muted-foreground">{data.attendance.records} records · {data.attendance.workHours.toFixed(1)} recorded work hours</p><div className="mt-2 h-56"><ResponsiveContainer width="100%" height="100%"><BarChart data={attendanceBars}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="name" tick={{ fontSize: 11 }}/><YAxis allowDecimals={false} tick={{ fontSize: 11 }}/><Tooltip/><Bar dataKey="count" name="Recorded rows" fill="#65a30d" radius={[5, 5, 0, 0]}/></BarChart></ResponsiveContainer></div></> : <p className="py-12 text-center text-sm text-muted-foreground">No attendance records in this date range.</p>}</article>
        <article className={card}><div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">Leave utilization &amp; approvals</h2><p className="mt-1 text-xs text-muted-foreground">Approved days are clipped to the selected dates.</p></div><Link href="/hr/workspace/leave?tab=reports" className="whitespace-nowrap text-xs font-semibold text-primary hover:underline">Detailed report</Link></div>{!data.leaveAvailable ? <p className="py-12 text-center text-sm text-muted-foreground">Leave report access is not available for this account.</p> : data.leave.requests ? <div className="mt-4 grid gap-3 md:grid-cols-2"><div className="grid grid-cols-2 gap-2 text-sm"><p className="rounded-lg bg-muted/50 p-3">Requests<strong className="float-right">{data.leave.requests}</strong></p><p className="rounded-lg bg-muted/50 p-3">Approved days<strong className="float-right">{data.leave.approvedDays}</strong></p><p className="rounded-lg bg-muted/50 p-3">Approved<strong className="float-right">{data.leave.approved}</strong></p><p className="rounded-lg bg-muted/50 p-3">Pending<strong className="float-right">{data.leave.pending}</strong></p><p className="rounded-lg bg-muted/50 p-3">Rejected<strong className="float-right">{data.leave.rejected}</strong></p><p className="rounded-lg bg-muted/50 p-3">Cancelled<strong className="float-right">{data.leave.cancelled}</strong></p></div><div className="h-56"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={leavePie} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={78} label={({ name, value }) => `${name}: ${value}`}>{leavePie.map((item, index) => <Cell key={item.name} fill={colors[index % colors.length]}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer></div></div> : <p className="py-12 text-center text-sm text-muted-foreground">No leave requests in this date range.</p>}</article>
        <article className={card}><h2 className="font-semibold">Employee lifecycle activity</h2><p className="mt-1 text-xs text-muted-foreground">Counts come from recorded lifecycle audit events only.</p><div className="mt-4 grid grid-cols-3 gap-2 text-center"><div className="rounded-xl bg-muted/50 p-4"><p className="text-2xl font-semibold">{data.lifecycle.transfers}</p><p className="mt-1 text-xs text-muted-foreground">Transfers</p></div><div className="rounded-xl bg-muted/50 p-4"><p className="text-2xl font-semibold">{data.lifecycle.deactivations}</p><p className="mt-1 text-xs text-muted-foreground">Deactivations</p></div><div className="rounded-xl bg-muted/50 p-4"><p className="text-2xl font-semibold">{data.lifecycle.reactivations}</p><p className="mt-1 text-xs text-muted-foreground">Reactivations</p></div></div></article>
      </section>
      {!data.employees.length && <p className="rounded-xl border border-border bg-card p-5 text-center text-sm text-muted-foreground">No authorized report rows to export.</p>}
    </>}
  </main>;
}
