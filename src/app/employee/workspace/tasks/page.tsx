'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ListTodo, RefreshCw, Search } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { EMPLOYEE_DASHBOARD_REFRESH_EVENT, getDashboardDateKey } from '@/lib/employee-dashboard';

type Comment = { id: string; content: string; createdAt: string; author: { name: string; employeeId: string } };
type Task = {
  id: string; taskId: string; title: string; description: string; priority: string; deadline: string; startDate: string | null;
  status: string; progressPercentage: number; approvalStatus: string | null; approvalComments: string | null; completedAt: string | null;
  assignedBy: { name: string; employeeId: string }; comments?: Comment[];
};
type Page<T> = { items: T[]; total: number; pageSize: number };
type LoadState = 'loading' | 'ready' | 'error' | 'unavailable';
const card = 'rounded-2xl border border-border bg-card p-5 shadow-sm';
const input = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';
const transitions: Record<string, string[]> = {
  NOT_STARTED: ['IN_PROGRESS', 'ON_HOLD', 'SUBMITTED_FOR_REVIEW'],
  IN_PROGRESS: ['ON_HOLD', 'SUBMITTED_FOR_REVIEW'],
  ON_HOLD: ['IN_PROGRESS', 'SUBMITTED_FOR_REVIEW'],
  CHANGES_REQUESTED: ['IN_PROGRESS', 'ON_HOLD', 'SUBMITTED_FOR_REVIEW'],
};
class ApiUnavailable extends Error {}
async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', ...(init?.headers ?? {}) } });
  const body = await response.json().catch(() => null);
  if (response.status === 403 || response.status === 404) throw new ApiUnavailable('This task information is unavailable for your account.');
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Task information could not be loaded.');
  return body as T;
}
async function getAssignedTasks(): Promise<Task[]> {
  const first = await api<Page<Task>>('/api/tasks?mine=assigned&page=1&pageSize=100');
  if (!Array.isArray(first.items) || !Number.isInteger(first.pageSize) || first.pageSize < 1) throw new Error('The task response was invalid.');
  const items = [...first.items];
  for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page += 1) items.push(...(await api<Page<Task>>(`/api/tasks?mine=assigned&page=${page}&pageSize=${first.pageSize}`)).items);
  return items;
}
const label = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
const dateText = (value: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(value));
const dateKey = (value: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));

export default function EmployeeTasksPage() {
  const { identity, status: authStatus } = useAuth();
  const [tasks, setTasks] = useState<Task[]>([]); const [state, setState] = useState<LoadState>('loading'); const [error, setError] = useState('');
  const [search, setSearch] = useState(''); const [filter, setFilter] = useState('ALL'); const [selected, setSelected] = useState<Task | null>(null);
  const [detailState, setDetailState] = useState<LoadState>('ready'); const [progress, setProgress] = useState(''); const [nextStatus, setNextStatus] = useState('');
  const [comment, setComment] = useState(''); const [busy, setBusy] = useState(false); const [actionError, setActionError] = useState(''); const [success, setSuccess] = useState('');
  const canView = identity?.eligible === true && identity.employee.status === 'ACTIVE' && identity.capabilities['tasks.view']?.includes('OWN') === true;
  const canUpdate = identity?.eligible === true && identity.employee.status === 'ACTIVE' && identity.capabilities['tasks.update_assigned']?.includes('OWN') === true;
  const load = useCallback(async () => {
    if (!canView) { setState('unavailable'); return; }
    setState('loading'); setError('');
    try { const rows = await getAssignedTasks(); setTasks(rows); setState('ready'); }
    catch (cause) { setState(cause instanceof ApiUnavailable ? 'unavailable' : 'error'); setError(cause instanceof Error ? cause.message : 'Tasks could not be loaded.'); }
  }, [canView]);
  useEffect(() => { if (authStatus === 'signed-in') void load(); }, [authStatus, load]);

  const today = getDashboardDateKey();
  const counts = useMemo(() => ({
    pending: tasks.filter((task) => !['COMPLETED', 'CANCELLED'].includes(task.status)).length,
    completed: tasks.filter((task) => task.status === 'COMPLETED').length,
    overdue: tasks.filter((task) => !['COMPLETED', 'CANCELLED'].includes(task.status) && dateKey(task.deadline) < today).length,
  }), [tasks, today]);
  const shown = useMemo(() => tasks.filter((task) => {
    const textMatch = !search.trim() || `${task.taskId} ${task.title} ${task.description}`.toLowerCase().includes(search.trim().toLowerCase());
    return textMatch && (filter === 'ALL' || (filter === 'PENDING' ? !['COMPLETED', 'CANCELLED'].includes(task.status) : task.status === filter));
  }), [filter, search, tasks]);
  const openDetails = async (task: Task) => {
    setSelected(task); setDetailState('loading'); setActionError('');
    try { const detail = await api<Task>(`/api/tasks/${encodeURIComponent(task.id)}`); setSelected(detail); setProgress(String(detail.progressPercentage)); setNextStatus(''); setDetailState('ready'); }
    catch (cause) { setDetailState(cause instanceof ApiUnavailable ? 'unavailable' : 'error'); setActionError(cause instanceof Error ? cause.message : 'Task details could not be loaded.'); }
  };
  const updateTask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!selected || !canUpdate || busy) return;
    const progressValue = Number(progress); if (!Number.isInteger(progressValue) || progressValue < 0 || progressValue > 100) { setActionError('Progress must be a whole number from 0 to 100.'); return; }
    const body: { progressPercentage?: number; status?: string } = {};
    if (progressValue !== selected.progressPercentage) body.progressPercentage = progressValue;
    if (nextStatus) body.status = nextStatus;
    if (!Object.keys(body).length) { setActionError('Choose a new status or progress value.'); return; }
    setBusy(true); setActionError(''); setSuccess('');
    try { const saved = await api<Task>(`/api/tasks/${encodeURIComponent(selected.id)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); setSelected(saved); setNextStatus(''); setProgress(String(saved.progressPercentage)); setSuccess('Task progress was updated.'); window.dispatchEvent(new Event(EMPLOYEE_DASHBOARD_REFRESH_EVENT)); await load(); }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Task progress could not be updated.'); }
    finally { setBusy(false); }
  };
  const addComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!selected || busy || !comment.trim()) return;
    setBusy(true); setActionError(''); setSuccess('');
    try { await api<Comment>(`/api/tasks/${encodeURIComponent(selected.id)}/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: comment.trim() }) }); setComment(''); await openDetails(selected); setSuccess('Comment added.'); }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Comment could not be added.'); }
    finally { setBusy(false); }
  };

  if (authStatus === 'loading') return <p role="status" className={card}>Verifying task access…</p>;
  if (!identity?.eligible || identity.employee.status !== 'ACTIVE') return <section role="alert" className={card}><h1 className="font-semibold">Tasks unavailable</h1><p className="mt-2 text-sm text-muted-foreground">An active verified employee identity is required.</p></section>;
  return <div className="space-y-5"><PageHeader title="My Tasks" subtitle="Track assigned work and submit progress for review." icon={ListTodo} actions={<button type="button" onClick={() => void load()} disabled={state === 'loading'} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${state === 'loading' ? 'animate-spin' : ''}`} />Refresh</button>} />
    <div className="grid gap-3 sm:grid-cols-3"><Metric label="Pending" value={counts.pending} /><Metric label="Completed" value={counts.completed} /><Metric label="Overdue" value={counts.overdue} /></div>
    <section className={card}><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-sm font-bold">Assigned tasks</h2><p className="mt-1 text-xs text-muted-foreground">Only tasks assigned to your authenticated employee account are listed.</p></div><div className="flex gap-2"><label className="text-xs font-semibold">Status<select value={filter} onChange={(event) => setFilter(event.target.value)} className={input}><option value="ALL">All</option><option value="PENDING">Pending</option>{['NOT_STARTED', 'IN_PROGRESS', 'ON_HOLD', 'SUBMITTED_FOR_REVIEW', 'CHANGES_REQUESTED', 'COMPLETED', 'CANCELLED'].map((status) => <option key={status} value={status}>{label(status)}</option>)}</select></label></div></div>
      <label className="relative mt-3 block"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><input aria-label="Search tasks" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title, description, or task ID" className={`${input} pl-9`} /></label>
      {state === 'loading' ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading assigned tasks…</p> : state === 'error' || state === 'unavailable' ? <p role={state === 'error' ? 'alert' : 'status'} className="mt-4 text-sm text-muted-foreground">{error || 'Assigned tasks are unavailable because tasks.view:OWN is not assigned.'}</p> : !shown.length ? <div className="mt-4 rounded-xl border border-dashed border-border p-6 text-center"><p className="text-sm font-semibold">No tasks found</p><p className="mt-1 text-xs text-muted-foreground">No assigned tasks match this search or status.</p></div> : <div className="mt-3 overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Task', 'Priority', 'Deadline', 'Status', 'Progress', ''].map((title) => <th key={title} className="px-4 py-3">{title}</th>)}</tr></thead><tbody className="divide-y divide-border">{shown.map((task) => <tr key={task.id}><td className="px-4 py-3"><p className="font-semibold">{task.title}</p><p className="text-xs text-muted-foreground">{task.taskId}</p></td><td className="px-4 py-3">{label(task.priority)}</td><td className="px-4 py-3">{dateText(task.deadline)}</td><td className="px-4 py-3"><StatusBadge label={label(task.status)} variant={task.status === 'COMPLETED' ? 'success' : task.status === 'CANCELLED' ? 'default' : task.status === 'CHANGES_REQUESTED' ? 'warning' : 'info'} /></td><td className="px-4 py-3">{task.progressPercentage}%</td><td className="px-4 py-3"><button type="button" onClick={() => void openDetails(task)} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold">Details</button></td></tr>)}</tbody></table></div>}
    </section>
    {selected && <section className={card}><div className="flex items-start justify-between gap-2"><div><p className="text-xs text-muted-foreground">{selected.taskId}</p><h2 className="mt-1 text-base font-bold">{selected.title}</h2></div><button type="button" onClick={() => setSelected(null)} className="rounded-lg border border-border px-3 py-1.5 text-xs">Close</button></div>
      {detailState === 'loading' ? <p role="status" className="mt-3 text-sm text-muted-foreground">Loading task details…</p> : detailState !== 'ready' ? <p role={detailState === 'error' ? 'alert' : 'status'} className="mt-3 text-sm text-muted-foreground">{actionError || 'Task details are unavailable.'}</p> : <><div className="mt-3 grid gap-3 text-sm md:grid-cols-3"><Info label="Description" value={selected.description || 'No description provided.'} /><Info label="Assigned by" value={selected.assignedBy.name} /><Info label="Deadline" value={dateText(selected.deadline)} /></div>{selected.approvalComments && <p className="mt-3 rounded-lg bg-muted/40 p-3 text-sm"><strong>Reviewer comment:</strong> {selected.approvalComments}</p>}
        {canUpdate && !['COMPLETED', 'CANCELLED'].includes(selected.status) ? <form onSubmit={(event) => void updateTask(event)} className="mt-4 flex flex-wrap items-end gap-3"><label className="text-xs font-semibold">Progress (%)<input type="number" min="0" max="100" step="1" value={progress} onChange={(event) => setProgress(event.target.value)} className={input} /></label><label className="text-xs font-semibold">Move status<select value={nextStatus} onChange={(event) => setNextStatus(event.target.value)} className={input}><option value="">Keep current status</option>{(transitions[selected.status] ?? []).map((status) => <option key={status} value={status}>{label(status)}</option>)}</select></label><button disabled={busy} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy ? 'Saving…' : 'Save progress'}</button></form> : <p className="mt-3 text-xs text-muted-foreground">Progress updates are unavailable because tasks.update_assigned:OWN is not assigned, or this task is closed.</p>}
        <div className="mt-5 border-t border-border pt-4"><h3 className="text-sm font-bold">Comments</h3>{selected.comments?.length ? <ul className="mt-2 space-y-2">{selected.comments.map((item) => <li key={item.id} className="rounded-lg bg-muted/30 p-3"><p className="text-xs font-semibold">{item.author.name} · {dateText(item.createdAt)}</p><p className="mt-1 whitespace-pre-wrap text-sm">{item.content}</p></li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">No comments yet.</p>}{canView && <form onSubmit={(event) => void addComment(event)} className="mt-3 flex gap-2"><input aria-label="Add a comment" maxLength={2000} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Add a comment" className={input} /><button disabled={busy || !comment.trim()} className="shrink-0 rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50">Comment</button></form>}</div>
      </>}{actionError && detailState === 'ready' && <p role="alert" className="mt-3 text-sm text-destructive">{actionError}</p>}{success && <p role="status" className="mt-3 text-sm text-emerald-700">{success}</p>}</section>}
  </div>;
}
function Metric({ label, value }: { label: string; value: number }) { return <div className={`${card} py-4`}><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-bold">{value}</p></div>; }
function Info({ label, value }: { label: string; value: string }) { return <div className="rounded-xl border border-border p-3"><p className="text-xs font-semibold text-muted-foreground">{label}</p><p className="mt-1 whitespace-pre-wrap text-sm">{value}</p></div>; }
