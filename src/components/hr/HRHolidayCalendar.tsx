'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, List, Plus, RefreshCw, Pencil, Trash2, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

type Holiday = { id: string; name: string; date: string; type: string | null; description: string | null; createdAt: string; updatedAt: string };
type View = 'calendar' | 'list';
type FormState = { id?: string; name: string; date: string; type: string; description: string };
const card = 'rounded-xl border border-border bg-card p-4';
const input = 'mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2';
const todayKey = () => {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
};

async function responseJson(response: Response) {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : `Request failed (${response.status}).`);
  return body;
}
function dateText(key: string) { return new Date(`${key}T00:00:00.000Z`).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }); }

export function HRHolidayCalendar() {
  const { identity } = useAuth();
  const canView = identity?.eligible === true && identity.employee.status === 'ACTIVE' && identity.capabilities['holidays.view']?.includes('ORG') === true;
  const canManage = identity?.eligible === true && identity.employee.status === 'ACTIVE' && identity.capabilities['holidays.manage']?.includes('ORG') === true;
  const [items, setItems] = useState<Holiday[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [month, setMonth] = useState(() => todayKey().slice(0, 7));
  const [view, setView] = useState<View>('calendar');
  const [form, setForm] = useState<FormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const refresh = useCallback(async () => {
    if (!canView) { setStatus('ready'); return; }
    setStatus('loading'); setError('');
    try {
      const body = await responseJson(await fetch('/api/holidays', { cache: 'no-store' }));
      if (!Array.isArray(body.items)) throw new Error('The holiday response was invalid.');
      setItems(body.items as Holiday[]); setStatus('ready');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Holiday calendar unavailable.'); setStatus('error'); }
  }, [canView]);
  useEffect(() => { void refresh(); }, [refresh]);

  const monthItems = useMemo(() => items.filter((item) => item.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)), [items, month]);
  const upcoming = useMemo(() => items.filter((item) => item.date >= todayKey()).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5), [items]);
  const cells = useMemo(() => {
    const [year, monthNumber] = month.split('-').map(Number);
    const first = new Date(Date.UTC(year, monthNumber - 1, 1));
    const count = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const offset = first.getUTCDay();
    const total = Math.ceil((offset + count) / 7) * 7;
    return Array.from({ length: total }, (_, index) => {
      const day = index - offset + 1;
      const key = day > 0 && day <= count ? `${month}-${String(day).padStart(2, '0')}` : null;
      return { key, day: key ? day : null, holidays: key ? monthItems.filter((item) => item.date === key) : [] };
    });
  }, [month, monthItems]);

  function startCreate() { setForm({ name: '', date: `${month}-01`, type: '', description: '' }); setFormError(''); setSuccess(''); }
  function startEdit(item: Holiday) { setForm({ id: item.id, name: item.name, date: item.date, type: item.type ?? '', description: item.description ?? '' }); setFormError(''); setSuccess(''); }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!form || busy) return;
    setBusy(true); setFormError(''); setSuccess('');
    try {
      const response = await fetch(form.id ? `/api/holidays/${form.id}` : '/api/holidays', {
        method: form.id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: form.name, date: form.date, type: form.type, description: form.description }),
      });
      await responseJson(response); setForm(null); setSuccess(form.id ? 'Holiday updated.' : 'Holiday added.'); await refresh();
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : 'Holiday could not be saved.'); }
    finally { setBusy(false); }
  }
  async function remove(item: Holiday) {
    if (!canManage || busy || !window.confirm(`Delete “${item.name}” on ${dateText(item.date)}? This action is recorded in the audit trail.`)) return;
    setBusy(true); setError(''); setSuccess('');
    try { await responseJson(await fetch(`/api/holidays/${item.id}`, { method: 'DELETE' })); setSuccess('Holiday deleted.'); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Holiday could not be deleted.'); }
    finally { setBusy(false); }
  }

  if (!canView) return <section className={card} role="alert"><h2 className="font-semibold">Holiday calendar access denied</h2><p className="mt-1 text-sm text-muted-foreground">This view requires the effective holidays.view:ORG permission.</p></section>;
  return <section className={`${card} space-y-5`}>
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">Holiday Calendar</h2><p className="mt-1 text-sm text-muted-foreground">Organization holidays stored in AWfisHub. Holiday dates do not currently change leave duration calculations.</p></div><div className="flex flex-wrap gap-2"><label className="text-sm font-medium">Month<input aria-label="Holiday month" type="month" value={month} onChange={(event) => event.target.value && setMonth(event.target.value)} className="ml-2 rounded-lg border border-input bg-background px-3 py-2"/></label><button type="button" onClick={() => void refresh()} disabled={status === 'loading'} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-semibold disabled:opacity-50"><RefreshCw className="h-4 w-4"/>Refresh</button>{canManage && <button type="button" onClick={startCreate} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"><Plus className="h-4 w-4"/>Add holiday</button>}</div></header>
    <div className="grid gap-3 md:grid-cols-3"><div className={`${card} md:col-span-2`}><div className="mb-4 flex items-center justify-between gap-2"><h3 className="font-semibold">Upcoming holidays</h3><p className="text-xs text-muted-foreground">Next 5 future dates</p></div>{status === 'loading' ? <p role="status" className="text-sm text-muted-foreground">Loading upcoming holidays…</p> : status === 'error' ? <p role="alert" className="text-sm text-rose-700">{error}</p> : upcoming.length ? <ul className="grid gap-2 sm:grid-cols-2">{upcoming.map((item) => <li key={item.id} className="rounded-lg border border-border p-3"><p className="font-medium">{item.name}</p><p className="mt-1 text-sm text-muted-foreground">{dateText(item.date)}{item.type ? ` · ${item.type}` : ''}</p></li>)}</ul> : <p className="text-sm text-muted-foreground">No upcoming holidays are configured.</p>}</div><div className={card}><h3 className="font-semibold">Selected month</h3><p className="mt-1 text-3xl font-semibold">{monthItems.length}</p><p className="text-sm text-muted-foreground">configured {monthItems.length === 1 ? 'holiday' : 'holidays'}</p></div></div>
    {success && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{success}</p>}
    {status === 'error' && <div role="alert" className="flex items-center justify-between rounded-lg bg-rose-50 p-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => void refresh()} className="font-semibold underline">Try again</button></div>}
    <div className="flex gap-2" role="tablist" aria-label="Holiday views"><button type="button" role="tab" aria-selected={view === 'calendar'} onClick={() => setView('calendar')} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${view === 'calendar' ? 'bg-primary text-primary-foreground' : 'border border-border'}`}><CalendarDays className="h-4 w-4"/>Calendar</button><button type="button" role="tab" aria-selected={view === 'list'} onClick={() => setView('list')} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${view === 'list' ? 'bg-primary text-primary-foreground' : 'border border-border'}`}><List className="h-4 w-4"/>List</button></div>
    {status === 'loading' && <p role="status" className="py-8 text-sm text-muted-foreground">Loading holiday calendar…</p>}
    {status === 'ready' && view === 'calendar' && <div className="overflow-x-auto"><div className="grid min-w-[700px] grid-cols-7 overflow-hidden rounded-lg border border-border">{['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].map((day) => <div key={day} className="border-b border-border bg-muted/50 p-2 text-xs font-semibold">{day}</div>)}{cells.map((cell, index) => <div key={cell.key ?? `empty-${index}`} className="min-h-28 border-b border-r border-border p-2"><span className="text-xs text-muted-foreground">{cell.day ?? ''}</span><div className="mt-1 space-y-1">{cell.holidays.map((item) => <div key={item.id} className="rounded-md bg-primary/10 px-2 py-1 text-xs"><p className="font-semibold">{item.name}</p>{item.type && <p className="text-muted-foreground">{item.type}</p>}<HolidayActions item={item} canManage={canManage} disabled={busy} onEdit={startEdit} onDelete={(value) => void remove(value)}/></div>)}</div></div>)}</div>{monthItems.length === 0 && <p className="py-5 text-center text-sm text-muted-foreground">No holidays are configured for this month.</p>}</div>}
    {status === 'ready' && view === 'list' && (monthItems.length === 0 ? <div className="py-10 text-center"><CalendarDays className="mx-auto h-8 w-8 text-muted-foreground"/><p className="mt-3 font-semibold">No holidays this month</p><p className="mt-1 text-sm text-muted-foreground">Choose another month or add a holiday if you have permission.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead className="bg-muted/50 text-xs uppercase text-muted-foreground"><tr>{['Date','Holiday','Type','Description','Actions'].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{monthItems.map((item) => <tr key={item.id}><td className="whitespace-nowrap px-3 py-3">{dateText(item.date)}</td><td className="px-3 py-3 font-semibold">{item.name}</td><td className="px-3 py-3">{item.type ?? '—'}</td><td className="max-w-md whitespace-normal px-3 py-3">{item.description ?? '—'}</td><td className="px-3 py-3"><HolidayActions item={item} canManage={canManage} disabled={busy} onEdit={startEdit} onDelete={(value) => void remove(value)}/></td></tr>)}</tbody></table></div>)}
    {form && canManage && <div role="presentation" className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"><form role="dialog" aria-modal="true" aria-labelledby="holiday-form-title" onSubmit={(event) => void submit(event)} className="w-full max-w-xl space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xl"><header className="flex items-center justify-between"><h3 id="holiday-form-title" className="text-lg font-semibold">{form.id ? 'Edit holiday' : 'Add holiday'}</h3><button type="button" aria-label="Close" disabled={busy} onClick={() => setForm(null)} className="rounded p-1"><X className="h-5 w-5"/></button></header><label className="block text-sm font-medium">Holiday name *<input required maxLength={200} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className={input}/></label><label className="block text-sm font-medium">Date *<input required type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} className={input}/></label><label className="block text-sm font-medium">Type <input maxLength={80} value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })} className={input} placeholder="Public, religious, optional…"/></label><label className="block text-sm font-medium">Description <textarea rows={3} maxLength={2000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className={input}/></label>{formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}<footer className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => setForm(null)} className="rounded-lg border border-border px-3 py-2 text-sm font-semibold">Cancel</button><button type="submit" disabled={busy || !form.name.trim() || !form.date} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy ? 'Saving…' : form.id ? 'Save changes' : 'Add holiday'}</button></footer></form></div>}
    {!canManage && <p className="text-xs text-muted-foreground">Changes require effective holidays.manage:ORG permission.</p>}
  </section>;
}

function HolidayActions({ item, canManage, disabled, onEdit, onDelete }: { item: Holiday; canManage: boolean; disabled: boolean; onEdit: (item: Holiday) => void; onDelete: (item: Holiday) => void }) {
  if (!canManage) return null;
  return <div className="mt-1 flex gap-1"><button type="button" aria-label={`Edit ${item.name}`} disabled={disabled} onClick={() => onEdit(item)} className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-50"><Pencil className="h-3.5 w-3.5"/></button><button type="button" aria-label={`Delete ${item.name}`} disabled={disabled} onClick={() => onDelete(item)} className="rounded p-1 text-rose-700 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5"/></button></div>;
}
