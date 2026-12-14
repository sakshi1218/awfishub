'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { FileText, RefreshCw, Search } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { EMPLOYEE_DASHBOARD_REFRESH_EVENT, getDashboardDateKey } from '@/lib/employee-dashboard';

type Report = {
  id: string; reportDate: string; tasksWorkedOn: string[]; tasksCompleted: string[]; tasksPending: string[];
  timeSpentHours: number | null; workDescription: string; challengesFaced: string | null;
  planForTomorrow: string | null; status: 'SUBMITTED' | 'REVIEWED' | 'CHANGES_REQUESTED'; reviewComments: string | null;
  reviewedAt: string | null; createdAt: string; updatedAt: string;
};
type Page<T> = { items: T[]; total: number; pageSize: number };
type LoadState = 'loading' | 'ready' | 'error' | 'unavailable';
const card = 'rounded-2xl border border-border bg-card p-5 shadow-sm';
const input = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';
const blankForm = () => ({ workDescription: '', tasksWorkedOn: '', tasksCompleted: '', tasksPending: '', timeSpentHours: '', challengesFaced: '', planForTomorrow: '' });
class ApiUnavailable extends Error {}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
  const body = await response.json().catch(() => null);
  if (response.status === 403 || response.status === 404) throw new ApiUnavailable('Your report access is unavailable for this account.');
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Daily reports could not be loaded.');
  return body as T;
}
async function getAll<T>(path: string): Promise<T[]> {
  const first = await getJson<Page<T>>(path);
  if (!Array.isArray(first.items) || !Number.isInteger(first.pageSize) || first.pageSize < 1) throw new Error('The daily report response was invalid.');
  const items = [...first.items];
  for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page += 1) {
    const url = new URL(path, window.location.origin); url.searchParams.set('page', String(page));
    items.push(...(await getJson<Page<T>>(`${url.pathname}${url.search}`)).items);
  }
  return items;
}
const dateLabel = (value: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(`${value.slice(0, 10)}T00:00:00+05:30`));
const lines = (value: string) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

export default function EmployeeReportsPage() {
  const { identity, status: authStatus } = useAuth();
  const [reports, setReports] = useState<Report[]>([]);
  const [state, setState] = useState<LoadState>('loading');
  const [pageError, setPageError] = useState('');
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Report | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState(blankForm);
  const [busy, setBusy] = useState(false); const [formError, setFormError] = useState(''); const [success, setSuccess] = useState('');
  const canView = identity?.eligible === true && identity.employee.status === 'ACTIVE' && identity.capabilities['dailyreports.view']?.includes('OWN') === true;
  const canSubmit = identity?.eligible === true && identity.employee.status === 'ACTIVE' && identity.capabilities['dailyreports.submit']?.includes('OWN') === true;

  const load = useCallback(async () => {
    if (!identity?.eligible || !canView) { setState('unavailable'); return; }
    setState('loading'); setPageError('');
    try {
      const query = new URLSearchParams({ employeeId: identity.employee.id, page: '1', pageSize: '100' });
      if (from) query.set('from', from); if (to) query.set('to', to);
      setReports(await getAll<Report>(`/api/daily-reports?${query.toString()}`)); setState('ready');
    } catch (cause) { setState(cause instanceof ApiUnavailable ? 'unavailable' : 'error'); setPageError(cause instanceof Error ? cause.message : 'Daily reports could not be loaded.'); }
  }, [canView, from, identity, to]);
  useEffect(() => { if (authStatus === 'signed-in') void load(); }, [authStatus, load]);

  const visibleReports = useMemo(() => {
    const query = search.trim().toLowerCase();
    return reports.filter((row) => !query || [row.workDescription, row.challengesFaced, row.planForTomorrow, ...row.tasksWorkedOn, ...row.tasksCompleted, ...row.tasksPending].some((value) => value?.toLowerCase().includes(query)));
  }, [reports, search]);
  const beginEdit = (row: Report) => {
    if (!canSubmit || !['SUBMITTED', 'CHANGES_REQUESTED'].includes(row.status)) return;
    setSelected(null); setEditing(row.id); setForm({
      workDescription: row.workDescription ?? '', tasksWorkedOn: row.tasksWorkedOn.join('\n'), tasksCompleted: row.tasksCompleted.join('\n'),
      tasksPending: row.tasksPending.join('\n'), timeSpentHours: row.timeSpentHours == null ? '' : String(row.timeSpentHours),
      challengesFaced: row.challengesFaced ?? '', planForTomorrow: row.planForTomorrow ?? '',
    }); setFormError(''); setSuccess('');
  };
  const resetForm = () => { setEditing(null); setForm(blankForm()); setFormError(''); };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!canSubmit || busy) return;
    setBusy(true); setFormError(''); setSuccess('');
    const payload = {
      workDescription: form.workDescription.trim(), tasksWorkedOn: lines(form.tasksWorkedOn), tasksCompleted: lines(form.tasksCompleted),
      tasksPending: lines(form.tasksPending), ...(form.timeSpentHours !== '' ? { timeSpentHours: Number(form.timeSpentHours) } : {}),
      challengesFaced: form.challengesFaced.trim(), planForTomorrow: form.planForTomorrow.trim(),
    };
    try {
      const response = await fetch(editing ? `/api/daily-reports/${encodeURIComponent(editing)}` : '/api/daily-reports', {
        method: editing ? 'PATCH' : 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : response.status === 409 ? 'A report already exists for this date. Edit the existing report instead.' : 'Daily report could not be saved.');
      resetForm(); setSuccess(editing ? 'Your report was resubmitted.' : 'Your daily report was submitted.');
      window.dispatchEvent(new Event(EMPLOYEE_DASHBOARD_REFRESH_EVENT)); await load();
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : 'Daily report could not be saved.'); }
    finally { setBusy(false); }
  };

  if (authStatus === 'loading') return <p role="status" className={card}>Verifying daily report access…</p>;
  if (!identity?.eligible || identity.employee.status !== 'ACTIVE') return <section role="alert" className={card}><h1 className="font-semibold">Daily work reports unavailable</h1><p className="mt-2 text-sm text-muted-foreground">An active verified employee identity is required.</p></section>;
  return <div className="space-y-5">
    <PageHeader title="Daily Work Reports" subtitle="Submit today’s work and review your previous reports." icon={FileText} actions={<button type="button" onClick={() => void load()} disabled={state === 'loading'} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${state === 'loading' ? 'animate-spin' : ''}`} />Refresh</button>} />
    {canSubmit && <section className={card}><h2 className="text-sm font-bold">{editing ? 'Edit and resubmit report' : 'Submit today’s report'}</h2><p className="mt-1 text-xs text-muted-foreground">Reports are for today ({dateLabel(getDashboardDateKey())}). The existing service accepts one report per day.</p>
      <form className="mt-4 space-y-3" onSubmit={(event) => void submit(event)}>
        <label className="block text-xs font-semibold">Work completed and progress<textarea required maxLength={5000} rows={4} value={form.workDescription} onChange={(event) => setForm({ ...form, workDescription: event.target.value })} className={input} /></label>
        <div className="grid gap-3 md:grid-cols-3">{([['tasksWorkedOn', 'Tasks worked on'], ['tasksCompleted', 'Tasks completed'], ['tasksPending', 'Tasks pending']] as const).map(([key, label]) => <label key={key} className="text-xs font-semibold">{label}<textarea rows={3} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} placeholder="One item per line" className={input} /></label>)}</div>
        <div className="grid gap-3 md:grid-cols-2"><label className="text-xs font-semibold">Time spent in hours<input type="number" min="0" max="24" step="0.25" value={form.timeSpentHours} onChange={(event) => setForm({ ...form, timeSpentHours: event.target.value })} className={input} /></label><label className="text-xs font-semibold">Challenges<textarea maxLength={5000} rows={2} value={form.challengesFaced} onChange={(event) => setForm({ ...form, challengesFaced: event.target.value })} className={input} /></label></div>
        <label className="block text-xs font-semibold">Plan for tomorrow<textarea maxLength={5000} rows={2} value={form.planForTomorrow} onChange={(event) => setForm({ ...form, planForTomorrow: event.target.value })} className={input} /></label>
        {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}{success && <p role="status" className="text-sm text-emerald-700">{success}</p>}
        <div className="flex gap-2"><button disabled={busy} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy ? 'Saving…' : editing ? 'Resubmit report' : 'Submit report'}</button>{editing && <button type="button" onClick={resetForm} className="rounded-lg border border-border px-4 py-2.5 text-sm">Cancel edit</button>}</div>
      </form>
    </section>}
    {!canSubmit && <p className={`${card} text-sm text-muted-foreground`}>Submitting reports is unavailable because dailyreports.submit:OWN is not assigned.</p>}
    <section className={card}><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-sm font-bold">Previous reports</h2><p className="mt-1 text-xs text-muted-foreground">Your authorized report history, with status and reviewer feedback where available.</p></div><div className="grid grid-cols-2 gap-2"><label className="text-xs font-semibold">From<input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} className={input} /></label><label className="text-xs font-semibold">To<input type="date" value={to} min={from || undefined} max={getDashboardDateKey()} onChange={(event) => setTo(event.target.value)} className={input} /></label></div></div>
      <label className="relative mt-3 block"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><input aria-label="Search reports" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search report text" className={`${input} pl-9`} /></label>
      {state === 'loading' ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading your report history…</p> : state === 'error' || state === 'unavailable' ? <p role={state === 'error' ? 'alert' : 'status'} className="mt-4 text-sm text-muted-foreground">{pageError || 'Report history is unavailable because dailyreports.view:OWN is not assigned.'}</p> : visibleReports.length === 0 ? <div className="mt-4 rounded-xl border border-dashed border-border p-6 text-center"><p className="text-sm font-semibold">No reports found</p><p className="mt-1 text-xs text-muted-foreground">There are no reports matching your date filter or search.</p></div> : <div className="mt-3 space-y-2">{visibleReports.map((row) => <article key={row.id} className="rounded-xl border border-border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><h3 className="text-sm font-semibold">{dateLabel(row.reportDate)}</h3><StatusBadge label={row.status.replaceAll('_', ' ')} variant={row.status === 'REVIEWED' ? 'success' : row.status === 'CHANGES_REQUESTED' ? 'warning' : 'info'} /></div><div className="flex gap-2"><button type="button" onClick={() => setSelected(selected?.id === row.id ? null : row)} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold">{selected?.id === row.id ? 'Hide details' : 'Details'}</button>{canSubmit && ['SUBMITTED', 'CHANGES_REQUESTED'].includes(row.status) && <button type="button" onClick={() => beginEdit(row)} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold">Edit / resubmit</button>}</div></div><p className="mt-2 line-clamp-2 whitespace-pre-wrap text-sm text-muted-foreground">{row.workDescription}</p>{row.timeSpentHours != null && <p className="mt-1 text-xs text-muted-foreground">Recorded time: {row.timeSpentHours} hours</p>}{selected?.id === row.id && <div className="mt-3 grid gap-3 border-t border-border pt-3 text-sm md:grid-cols-2"><Detail title="Tasks worked on" values={row.tasksWorkedOn} /><Detail title="Completed" values={row.tasksCompleted} /><Detail title="Pending" values={row.tasksPending} /><Detail title="Challenges" text={row.challengesFaced} /><Detail title="Plan for tomorrow" text={row.planForTomorrow} /><div><p className="text-xs font-semibold">Review</p><p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{row.reviewComments || 'No reviewer comments.'}</p>{row.reviewedAt && <p className="mt-1 text-[11px] text-muted-foreground">Reviewed {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(row.reviewedAt))}</p>}</div></div>}</article>)}</div>}
    </section>
  </div>;
}
function Detail({ title, values, text }: { title: string; values?: string[]; text?: string | null }) { return <div><p className="text-xs font-semibold">{title}</p>{values ? values.length ? <ul className="mt-1 list-inside list-disc text-xs text-muted-foreground">{values.map((value, index) => <li key={`${title}-${index}`}>{value}</li>)}</ul> : <p className="mt-1 text-xs text-muted-foreground">None recorded.</p> : <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{text || 'None recorded.'}</p>}</div>; }
