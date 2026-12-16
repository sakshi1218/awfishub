'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { errorText, salesRequest } from './sales-api';

type Lead = { id: string; clientName: string; currentStage: string; pillar: string | null; updatedAt: string; estimatedDealAmount: string | null; currency: string | null };
export default function SalesOverview() {
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { let live = true; void salesRequest<{ leads: Lead[] }>('/api/sales/leads?page=1&pageSize=8').then((r) => { if (live) setLeads(r.leads); }).catch((e) => { if (live) setError(errorText(e)); }); return () => { live = false; }; }, []);
  const stages = leads?.reduce<Record<string, number>>((acc, lead) => ({ ...acc, [lead.currentStage]: (acc[lead.currentStage] ?? 0) + 1 }), {}) ?? {};
  return <div className="space-y-6"><header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-primary">Sales CRM</p><h1 className="mt-1 text-2xl font-semibold">Sales overview</h1><p className="mt-1 text-sm text-muted-foreground">Commercial opportunities across Education, Innovation, and AI & IT Solutions.</p></div><Link className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" href="/sales/leads?new=1">Create lead</Link></header>
    {error && <p role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm">Could not retrieve Sales data: {error} <button className="ml-2 underline" onClick={() => { setError(''); setLeads(null); void salesRequest<{leads:Lead[]}>('/api/sales/leads?page=1&pageSize=8').then((r)=>setLeads(r.leads)).catch((e)=>setError(errorText(e))); }}>Retry</button></p>}
    {leads === null && !error ? <p role="status" className="rounded-lg border p-5 text-sm text-muted-foreground">Loading Sales records…</p> : null}
    {leads && <><section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[['Visible leads', leads.length], ['New', stages.NEW_LEAD ?? 0], ['Meetings', stages.MEETING_SCHEDULED ?? 0], ['Negotiation', stages.NEGOTIATION ?? 0]].map(([label, value]) => <article key={label} className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p></article>)}</section>
      <section className="rounded-xl border bg-card"><div className="flex items-center justify-between border-b p-4"><h2 className="font-semibold">Recent opportunities</h2><Link className="text-sm text-primary underline" href="/sales/leads">All leads</Link></div>{leads.length ? <ul className="divide-y">{leads.map((lead)=><li key={lead.id} className="flex flex-wrap items-center justify-between gap-2 p-4"><div><Link href={`/sales/leads?lead=${lead.id}`} className="font-medium hover:underline">{lead.clientName}</Link><p className="text-xs text-muted-foreground">{lead.pillar ?? 'Pillar pending review'} · {lead.currentStage}</p></div><p className="text-sm">{lead.estimatedDealAmount ? `${lead.currency ?? 'Currency pending'} ${lead.estimatedDealAmount}` : 'No qualified amount'}</p></li>)}</ul> : <p className="p-5 text-sm text-muted-foreground">No leads are assigned to your scope yet.</p>}</section></>}
  </div>;
}
