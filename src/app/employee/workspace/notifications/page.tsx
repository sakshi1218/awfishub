'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { useWorkspaceRoot } from '@/components/employee/WorkspaceRouteContext';
import { EMPLOYEE_DASHBOARD_REFRESH_EVENT } from '@/lib/employee-dashboard';

type Notification = { id: string; title: string; message: string; type: string; linkUrl: string | null; isRead: boolean; createdAt: string };
type Page<T> = { notifications: T[]; page: number; pageSize: number; total: number; unread: number };
type LoadState = 'loading' | 'ready' | 'error' | 'unavailable';
const card = 'rounded-2xl border border-border bg-card p-5 shadow-sm';
const input = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';
const types = ['TASK', 'REPORT', 'MEETING', 'SALES', 'AGREEMENT', 'LEAVE', 'SYSTEM'];
const formatDate = (value: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(value));
const label = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());

function workflowHref(value: string | null, workspaceRoot = '/employee/workspace'): string | null {
  if (!value) return null;
  try {
    const pathname = new URL(value, 'https://awfishub.invalid').pathname;
    if (/^\/tasks(?:\/|$)/.test(pathname)) return `${workspaceRoot}/tasks`;
    if (/^\/meetings(?:\/|$)/.test(pathname)) return `${workspaceRoot}/meetings`;
    if (/^\/leave(?:\/|$)/.test(pathname)) return `${workspaceRoot}/leave`;
    if (/^\/daily-reports(?:\/|$)/.test(pathname)) return `${workspaceRoot}/reports`;
    if (/^\/attendance(?:\/|$)/.test(pathname)) return `${workspaceRoot}/attendance`;
  } catch { return null; }
  return null;
}

export default function EmployeeNotificationsPage() {
  const workspaceRoot = useWorkspaceRoot();
  const { identity, status: authStatus } = useAuth();
  const [items, setItems] = useState<Notification[]>([]); const [unread, setUnread] = useState(0); const [total, setTotal] = useState(0);
  const [filter, setFilter] = useState('ALL'); const [type, setType] = useState('ALL'); const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState(''); const [busyId, setBusyId] = useState<string | null>(null); const [busyAll, setBusyAll] = useState(false); const [success, setSuccess] = useState('');
  const canView = identity?.eligible === true && identity.employee.status === 'ACTIVE' && identity.capabilities['notifications.view_own']?.includes('OWN') === true;
  const load = useCallback(async () => {
    if (!canView) { setState('unavailable'); return; }
    setState('loading'); setError('');
    try {
      const query = new URLSearchParams({ page: '1', pageSize: '100' }); if (filter !== 'ALL') query.set('unread', String(filter === 'UNREAD')); if (type !== 'ALL') query.set('type', type);
      const firstResponse = await fetch(`/api/notifications?${query.toString()}`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      const first = await firstResponse.json().catch(() => null) as Page<Notification> | { error?: string } | null;
      if (firstResponse.status === 403 || firstResponse.status === 404) { setState('unavailable'); return; }
      if (!firstResponse.ok || !first || !('notifications' in first)) throw new Error(first && 'error' in first && first.error ? first.error : 'Notifications could not be loaded.');
      const rows = [...first.notifications];
      for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page += 1) {
        query.set('page', String(page));
        const response = await fetch(`/api/notifications?${query.toString()}`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
        const body = await response.json().catch(() => null) as Page<Notification> | null;
        if (!response.ok || !body || !Array.isArray(body.notifications)) throw new Error('Notifications could not be loaded.');
        rows.push(...body.notifications);
      }
      setItems(rows); setUnread(first.unread); setTotal(first.total); setState('ready');
    } catch (cause) { setState('error'); setError(cause instanceof Error ? cause.message : 'Notifications could not be loaded.'); }
  }, [canView, filter, type]);
  useEffect(() => { if (authStatus === 'signed-in') void load(); }, [authStatus, load]);
  const unreadVisible = useMemo(() => items.filter((item) => !item.isRead).length, [items]);
  const markRead = async (notification?: Notification) => {
    if (!canView || (notification ? notification.isRead : unread === 0) || busyAll || busyId) return;
    if (notification) setBusyId(notification.id); else setBusyAll(true);
    setError(''); setSuccess('');
    try {
      const response = await fetch('/api/notifications', { method: 'PATCH', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(notification ? { ids: [notification.id] } : { all: true }) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Notification read state could not be updated.');
      setSuccess(notification ? 'Notification marked as read.' : 'All notifications marked as read.');
      window.dispatchEvent(new Event(EMPLOYEE_DASHBOARD_REFRESH_EVENT)); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Notification read state could not be updated.'); }
    finally { setBusyId(null); setBusyAll(false); }
  };

  if (authStatus === 'loading') return <p role="status" className={card}>Verifying notification access…</p>;
  if (!identity?.eligible || identity.employee.status !== 'ACTIVE') return <section role="alert" className={card}><h1 className="font-semibold">Notifications unavailable</h1><p className="mt-2 text-sm text-muted-foreground">An active verified employee identity is required.</p></section>;
  return <div className="space-y-5"><PageHeader title="Notifications" subtitle="Updates for your own authorized employee workflows." icon={Bell} actions={<div className="flex gap-2"><button type="button" onClick={() => void load()} disabled={state === 'loading'} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${state === 'loading' ? 'animate-spin' : ''}`} />Refresh</button>{canView && <button type="button" onClick={() => void markRead()} disabled={unread === 0 || busyAll || busyId !== null} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"><CheckCheck className="h-4 w-4" />{busyAll ? 'Updating…' : 'Mark all read'}</button>}</div>} />
    <section className={card}><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-sm font-bold">Your inbox</h2><p className="mt-1 text-xs text-muted-foreground">{unread} unread · {total} notifications in this view</p></div><div className="grid grid-cols-2 gap-2"><label className="text-xs font-semibold">Read state<select value={filter} onChange={(event) => setFilter(event.target.value)} className={input}><option value="ALL">All</option><option value="UNREAD">Unread</option><option value="READ">Read</option></select></label><label className="text-xs font-semibold">Category<select value={type} onChange={(event) => setType(event.target.value)} className={input}><option value="ALL">All categories</option>{types.map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label></div></div>
      {state === 'loading' ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading your notifications…</p> : state === 'error' || state === 'unavailable' ? <p role={state === 'error' ? 'alert' : 'status'} className="mt-4 text-sm text-muted-foreground">{error || 'Notifications are unavailable because notifications.view_own:OWN is not assigned.'}</p> : !items.length ? <div className="mt-4 rounded-xl border border-dashed border-border p-6 text-center"><p className="text-sm font-semibold">No notifications found</p><p className="mt-1 text-xs text-muted-foreground">There are no notifications matching these filters.</p></div> : <ul className="mt-3 divide-y divide-border">{items.map((item) => { const href = workflowHref(item.linkUrl, workspaceRoot); return <li key={item.id} className={`flex flex-wrap items-start justify-between gap-3 py-4 first:pt-1 ${item.isRead ? '' : 'bg-primary/[0.025]'}`}><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h3 className="text-sm font-semibold">{item.title}</h3><span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">{label(item.type)}</span>{!item.isRead && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-800">Unread</span>}</div><p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{item.message}</p><p className="mt-1 text-xs text-muted-foreground">{formatDate(item.createdAt)}</p>{href && <Link href={href} className="mt-2 inline-block text-xs font-semibold text-primary hover:underline">Open related workflow</Link>}</div>{!item.isRead && <button type="button" disabled={busyId !== null || busyAll} onClick={() => void markRead(item)} className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold disabled:opacity-50">{busyId === item.id ? 'Updating…' : 'Mark read'}</button>}</li>; })}</ul>}
      {state === 'ready' && unreadVisible > 0 && <p className="mt-3 text-xs text-muted-foreground">{unreadVisible} unread on this page{unread > unreadVisible ? ` · ${unread - unreadVisible} more across other pages` : ''}.</p>}{error && state === 'ready' && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}{success && <p role="status" className="mt-3 text-sm text-emerald-700">{success}</p>}
    </section>
  </div>;
}
