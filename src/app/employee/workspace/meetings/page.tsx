'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { useAuth } from '@/context/AuthContext';

type Person = { id: string; employeeId: string; name: string };
type Meeting = {
  id: string; title: string; meetingType: string; agenda: string; scheduledAt: string; durationMinutes: number;
  locationOrLink: string | null; status: string; host: Person; participants: { employeeId: string; attendanceStatus: string | null; employee: Person }[];
  notes?: string | null; decisions?: string | null;
};
type Page<T> = { items: T[]; total: number; pageSize: number };
type LoadState = 'loading' | 'ready' | 'error' | 'unavailable';
const card = 'rounded-2xl border border-border bg-card p-5 shadow-sm';
const input = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';
class ApiUnavailable extends Error {}
async function api<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
  const body = await response.json().catch(() => null);
  if (response.status === 403 || response.status === 404) throw new ApiUnavailable('Meeting details are unavailable for this account.');
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Meetings could not be loaded.');
  return body as T;
}
const formatDate = (value: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(value));
const label = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
function safeMeetingLink(value: string | null): string | null {
  if (!value) return null;
  try { const url = new URL(value); return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null; }
  catch { return null; }
}

export default function EmployeeMeetingsPage() {
  const { identity, status: authStatus } = useAuth();
  const [meetings, setMeetings] = useState<Meeting[]>([]); const [state, setState] = useState<LoadState>('loading'); const [error, setError] = useState('');
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [statusFilter, setStatusFilter] = useState('ALL'); const [selected, setSelected] = useState<Meeting | null>(null); const [detailState, setDetailState] = useState<LoadState>('ready');
  const canView = identity?.eligible === true && identity.employee.status === 'ACTIVE' && (identity.capabilities['meetings.view']?.includes('OWN') === true || identity.capabilities['meetings.view']?.some((scope) => scope !== 'OWN') === true || (identity.departmentGrants['meetings.view']?.length ?? 0) > 0);
  const load = useCallback(async () => {
    if (!canView) { setState('unavailable'); return; }
    setState('loading'); setError('');
    try {
      const query = new URLSearchParams({ page: '1', pageSize: '100' }); if (from) query.set('from', from); if (to) query.set('to', to); if (statusFilter !== 'ALL') query.set('status', statusFilter);
      const first = await api<Page<Meeting>>(`/api/meetings?${query.toString()}`);
      if (!Array.isArray(first.items) || !Number.isInteger(first.pageSize) || first.pageSize < 1) throw new Error('The meeting response was invalid.');
      const items = [...first.items];
      for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page += 1) { query.set('page', String(page)); items.push(...(await api<Page<Meeting>>(`/api/meetings?${query.toString()}`)).items); }
      setMeetings(items); setState('ready');
    } catch (cause) { setState(cause instanceof ApiUnavailable ? 'unavailable' : 'error'); setError(cause instanceof Error ? cause.message : 'Meetings could not be loaded.'); }
  }, [canView, from, statusFilter, to]);
  useEffect(() => { if (authStatus === 'signed-in') void load(); }, [authStatus, load]);
  const now = Date.now();
  const upcoming = useMemo(() => meetings.filter((row) => new Date(row.scheduledAt).getTime() >= now && !['CANCELLED', 'COMPLETED'].includes(row.status)), [meetings, now]);
  const previous = useMemo(() => meetings.filter((row) => new Date(row.scheduledAt).getTime() < now || row.status === 'COMPLETED'), [meetings, now]);
  const openDetails = async (meeting: Meeting) => { setSelected(meeting); setDetailState('loading'); try { setSelected(await api<Meeting>(`/api/meetings/${encodeURIComponent(meeting.id)}`)); setDetailState('ready'); } catch (cause) { setDetailState(cause instanceof ApiUnavailable ? 'unavailable' : 'error'); setError(cause instanceof Error ? cause.message : 'Meeting details could not be loaded.'); } };

  if (authStatus === 'loading') return <p role="status" className={card}>Verifying meeting access…</p>;
  if (!identity?.eligible || identity.employee.status !== 'ACTIVE') return <section role="alert" className={card}><h1 className="font-semibold">Meetings unavailable</h1><p className="mt-2 text-sm text-muted-foreground">An active verified employee identity is required.</p></section>;
  return <div className="space-y-5"><PageHeader title="Meetings" subtitle="View meetings you are authorized to attend or host." icon={CalendarDays} actions={<button type="button" onClick={() => void load()} disabled={state === 'loading'} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${state === 'loading' ? 'animate-spin' : ''}`} />Refresh</button>} />
    <section className={card}><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-sm font-bold">Meeting schedule</h2><p className="mt-1 text-xs text-muted-foreground">Only meetings returned by your meetings.view scope appear here.</p></div><div className="grid grid-cols-3 gap-2"><label className="text-xs font-semibold">From<input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} className={input} /></label><label className="text-xs font-semibold">To<input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className={input} /></label><label className="text-xs font-semibold">Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className={input}><option value="ALL">All statuses</option>{['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'].map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label></div></div>
      {state === 'loading' ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading authorized meetings…</p> : state === 'error' || state === 'unavailable' ? <p role={state === 'error' ? 'alert' : 'status'} className="mt-4 text-sm text-muted-foreground">{error || 'Meetings are unavailable because meetings.view is not assigned.'}</p> : !meetings.length ? <div className="mt-4 rounded-xl border border-dashed border-border p-6 text-center"><p className="text-sm font-semibold">No meetings found</p><p className="mt-1 text-xs text-muted-foreground">No authorized meetings match these filters.</p></div> : <div className="mt-4 grid gap-5 lg:grid-cols-2"><MeetingGroup title="Upcoming meetings" items={upcoming} onOpen={openDetails} /><MeetingGroup title="Previous meetings" items={previous} onOpen={openDetails} /></div>}
    </section>
    {selected && <section className={card}><div className="flex items-start justify-between gap-3"><div><p className="text-xs text-muted-foreground">{label(selected.meetingType)}</p><h2 className="mt-1 text-base font-bold">{selected.title}</h2></div><button type="button" onClick={() => setSelected(null)} className="rounded-lg border border-border px-3 py-1.5 text-xs">Close</button></div>{detailState === 'loading' ? <p role="status" className="mt-3 text-sm text-muted-foreground">Loading meeting details…</p> : detailState !== 'ready' ? <p role={detailState === 'error' ? 'alert' : 'status'} className="mt-3 text-sm text-muted-foreground">{error || 'Meeting details are unavailable.'}</p> : <div className="mt-4 grid gap-3 md:grid-cols-2"><Info label="Date and time" value={formatDate(selected.scheduledAt)} /><Info label="Organizer" value={selected.host.name} /><Info label="Duration" value={`${selected.durationMinutes} minutes`} /><Info label="Status" value={label(selected.status)} /><Info label="Agenda" value={selected.agenda || 'No agenda provided.'} /><Info label="Attendees" value={selected.participants.map((person) => person.employee.name).join(', ') || 'No participants listed.'} />{selected.notes && <Info label="Notes" value={selected.notes} />}{selected.decisions && <Info label="Decisions" value={selected.decisions} />}{selected.locationOrLink && <div className="rounded-xl border border-border p-3"><p className="text-xs font-semibold text-muted-foreground">Location or meeting link</p>{safeMeetingLink(selected.locationOrLink) ? <a href={safeMeetingLink(selected.locationOrLink)!} target="_blank" rel="noreferrer" className="mt-1 inline-block break-all text-sm text-primary underline">Open meeting link</a> : <p className="mt-1 whitespace-pre-wrap text-sm">{selected.locationOrLink}</p>}</div>}</div>}</section>}
  </div>;
}
function MeetingGroup({ title, items, onOpen }: { title: string; items: Meeting[]; onOpen: (meeting: Meeting) => void }) { return <div><h3 className="text-sm font-bold">{title}</h3>{!items.length ? <p className="mt-2 rounded-lg bg-muted/30 p-3 text-xs text-muted-foreground">No meetings in this group.</p> : <ul className="mt-2 space-y-2">{items.map((meeting) => <li key={meeting.id} className="flex items-center justify-between gap-3 rounded-xl border border-border p-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{meeting.title}</p><p className="mt-1 text-xs text-muted-foreground">{formatDate(meeting.scheduledAt)} · {meeting.host.name}</p><div className="mt-1"><StatusBadge label={label(meeting.status)} variant={meeting.status === 'COMPLETED' ? 'success' : meeting.status === 'CANCELLED' ? 'default' : 'info'} /></div></div><button type="button" onClick={() => void onOpen(meeting)} className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold">Details</button></li>)}</ul>}</div>; }
function Info({ label, value }: { label: string; value: string }) { return <div className="rounded-xl border border-border p-3"><p className="text-xs font-semibold text-muted-foreground">{label}</p><p className="mt-1 whitespace-pre-wrap text-sm">{value}</p></div>; }
