'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

type Props = { mode: 'targets' | 'analytics' | 'acceptance' };
type Payload = Record<string, unknown>;

function format(value: unknown): string { return typeof value === 'string' || typeof value === 'number' ? String(value) : '—'; }

export default function SalesBatch3Workspace({ mode }: Props) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [ownerId, setOwnerId] = useState('');
  const [pillar, setPillar] = useState('');
  const [source, setSource] = useState('');
  const [stage, setStage] = useState('');
  const [employees, setEmployees] = useState<{ id: string; name: string; employeeId: string }[]>([]);
  const [form, setForm] = useState({ employeeId: '', pillar: 'ALL', currency: 'INR', targetValue: '' });
  const refresh = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const query = new URLSearchParams({ year: String(year), month: String(month) });
      if (ownerId) query.set('ownerId', ownerId);
      if (pillar) query.set('pillar', pillar);
      if (source) query.set('source', source);
      if (stage) query.set('stage', stage);
      const path = mode === 'targets' ? `/api/sales/targets?${query}` : mode === 'analytics' ? `/api/sales/analytics?${query}` : '/api/sales/acceptance';
      const response = await fetch(path, { cache: 'no-store' });
      const result = await response.json() as Payload;
      if (!response.ok) throw new Error(format(result.error) || `Request failed (${response.status}).`);
      setData(result);
      if (mode === 'targets') setEmployees(Array.isArray(result.employees) ? result.employees as typeof employees : []);
    } catch (cause) { setData(null); setError(cause instanceof Error ? cause.message : 'Sales data could not be retrieved.'); }
    finally { setBusy(false); }
  }, [mode, year, month, ownerId, pillar, source, stage]);
  useEffect(() => { void refresh(); }, [refresh]);

  const setField = (key: keyof typeof form, value: string) => setForm((old) => ({ ...old, [key]: value }));
  const createTarget = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch('/api/sales/targets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, year, month }) });
      const result = await response.json() as Payload;
      if (!response.ok) throw new Error(format(result.error) || `Request failed (${response.status}).`);
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Target could not be saved.'); setBusy(false); }
  };

  const title = mode === 'targets' ? 'Targets & performance' : mode === 'analytics' ? 'Sales analytics' : 'Sales acceptance review';
  const targets = Array.isArray(data?.targets) ? data.targets as Record<string, unknown>[] : [];
  const measures = data?.measures as Record<string, unknown> | undefined;
  const inventory = data?.inventory as Record<string, unknown> | undefined;

  return <section className="space-y-6">
    <header><p className="text-sm text-muted-foreground">Sales workspace</p><h1 className="text-2xl font-semibold">{title}</h1><p className="mt-1 text-sm text-muted-foreground">Values retain their currency. Closed value comes from current won opportunities; Finance owns invoice and payment totals.</p></header>
    {mode !== 'acceptance' && <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
      <label className="text-sm">Year<input className="mt-1 block w-28 rounded-md border bg-background px-3 py-2" type="number" min="2000" max="9999" value={year} onChange={(e) => setYear(Number(e.target.value))}/></label>
      <label className="text-sm">Month<input className="mt-1 block w-24 rounded-md border bg-background px-3 py-2" type="number" min="1" max="12" value={month} onChange={(e) => setMonth(Number(e.target.value))}/></label>
      {mode === 'analytics' && <>
        <label className="text-sm">Pillar<select className="mt-1 block rounded-md border bg-background px-3 py-2" value={pillar} onChange={(e) => setPillar(e.target.value)}><option value="">All pillars</option><option value="EDUCATION">Education</option><option value="INNOVATION">Innovation</option><option value="AI_IT_SOLUTIONS">AI & IT Solutions</option></select></label>
        <label className="text-sm">Source<select className="mt-1 block rounded-md border bg-background px-3 py-2" value={source} onChange={(e) => setSource(e.target.value)}><option value="">All sources</option>{['COLLEGE_VISIT','REFERRAL','COLD_CALL','WEBSITE','EVENT'].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label className="text-sm">Stage<select className="mt-1 block rounded-md border bg-background px-3 py-2" value={stage} onChange={(e) => setStage(e.target.value)}><option value="">All stages</option>{['NEW_LEAD','CONTACTED','INTERESTED','MEETING_SCHEDULED','PROPOSAL_SENT','NEGOTIATION','CONVERTED','LOST'].map((value) => <option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}</select></label>
        {Array.isArray(data?.employees) && <label className="text-sm">Owner<select className="mt-1 block rounded-md border bg-background px-3 py-2" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}><option value="">All owners</option>{(data.employees as typeof employees).map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>}
      </>}
      <button className="rounded-md border px-4 py-2 text-sm" type="button" onClick={() => void refresh()} disabled={busy}>{busy ? 'Loading…' : 'Refresh'}</button>
    </div>}
    {mode === 'targets' && data?.canManage === true && <form className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-6" onSubmit={(e) => void createTarget(e)}>
      <label className="text-sm sm:col-span-2">Sales employee<select required className="mt-1 block w-full rounded-md border bg-background px-3 py-2" value={form.employeeId} onChange={(e) => setField('employeeId', e.target.value)}><option value="">Choose owner</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} ({employee.employeeId})</option>)}</select></label>
      <label className="text-sm">Pillar<select className="mt-1 block w-full rounded-md border bg-background px-3 py-2" value={form.pillar} onChange={(e) => setField('pillar', e.target.value)}><option value="ALL">All pillars</option><option value="EDUCATION">Education</option><option value="INNOVATION">Innovation</option><option value="AI_IT_SOLUTIONS">AI & IT Solutions</option></select></label>
      <label className="text-sm">Currency<select className="mt-1 block w-full rounded-md border bg-background px-3 py-2" value={form.currency} onChange={(e) => setField('currency', e.target.value)}>{['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'].map((v) => <option key={v}>{v}</option>)}</select></label>
      <label className="text-sm">Closed value target<input required min="0" step="0.0001" className="mt-1 block w-full rounded-md border bg-background px-3 py-2" type="number" value={form.targetValue} onChange={(e) => setField('targetValue', e.target.value)}/></label>
      <button disabled={busy || !form.employeeId} className="self-end rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50">Set target</button>
    </form>}
    {error && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">{error}</p>}
    {busy && !data && <p role="status" className="text-sm text-muted-foreground">Loading Sales data…</p>}
    {data && mode === 'targets' && <div className="overflow-x-auto rounded-xl border"><table className="w-full text-left text-sm"><thead className="bg-muted"><tr>{['Owner', 'Period', 'Pillar', 'Currency', 'Target', 'Closed value', 'Closed deals', 'Attainment'].map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr></thead><tbody>{targets.map((t) => <tr className="border-t" key={format(t.id)}>{['employee', 'periodMonth', 'pillar', 'currency', 'targetValue'].map((key) => <td key={key} className="px-4 py-3">{format(key === 'periodMonth' ? `${format(t.periodYear)}-${String(t.periodMonth).padStart(2, '0')}` : key === 'employee' ? (t.employee as Record<string, unknown>)?.name : t[key])}</td>)}<td className="px-4 py-3">{format((t.attainment as Record<string, unknown>)?.closedValue ?? '0.0000')}</td><td className="px-4 py-3">{format((t.attainment as Record<string, unknown>)?.closedDeals ?? 0)}</td><td className="px-4 py-3">{format((t.attainment as Record<string, unknown>)?.attainmentPercent ?? '0')}%</td></tr>)}{targets.length === 0 && <tr><td className="px-4 py-4 text-muted-foreground" colSpan={8}>No targets are set for this period.</td></tr>}</tbody></table></div>}
    {data && mode === 'analytics' && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
        ['Pipeline opportunities', format((data.pipeline as Record<string, unknown>)?.total)], ['Estimated deal value', JSON.stringify(measures?.estimatedDealValue ?? {})], ['Latest sent quotation value', JSON.stringify(measures?.latestSentQuotationValue ?? {})], ['Closed deal value', JSON.stringify(measures?.closedDealValue ?? {})],
      ].map(([label, value]) => <article key={label} className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 break-words text-lg font-semibold">{value}</p></article>)}</div>
      <div className="rounded-xl border bg-card p-4"><h2 className="font-semibold">Pipeline by current stage</h2><div className="mt-3 flex flex-wrap gap-2">{Object.entries(((data.pipeline as Record<string, unknown>)?.stages ?? {}) as Record<string, number>).map(([stage, count]) => <span key={stage} className="rounded-full bg-muted px-3 py-1 text-sm">{stage.replaceAll('_', ' ')}: {count}</span>)}</div></div>
      <div className="overflow-x-auto rounded-xl border"><table className="w-full text-left text-sm"><thead className="bg-muted"><tr>{['Opportunity', 'Pillar', 'Source', 'Stage', 'Owner'].map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr></thead><tbody>{((data.leads as Record<string, unknown>[]) ?? []).map((lead) => <tr className="border-t" key={format(lead.id)}><td className="px-4 py-3"><Link className="underline" href={`/sales/pipeline?leadId=${encodeURIComponent(format(lead.id))}`}>{format(lead.clientName)}</Link></td>{['pillar', 'leadSource', 'currentStage', 'owner'].map((key) => <td className="px-4 py-3" key={key}>{format(lead[key])}</td>)}</tr>)}</tbody></table></div>
      <p className="text-xs text-muted-foreground">Invoiced revenue and collected payments: not connected to Finance. Currency values are not converted or combined.</p>
    </>}
    {data && mode === 'acceptance' && <>
      <p className="inline-flex rounded-full bg-muted px-3 py-1 text-sm font-medium">Status: {format(data.status)}</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Object.entries(inventory ?? {}).map(([label, value]) => <article key={label} className="rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">{label.replaceAll(/([A-Z])/g, ' $1')}</p><p className="mt-2 text-xl font-semibold">{format(value)}</p></article>)}</div>
      <div className="rounded-xl border bg-card p-4"><h2 className="font-semibold">Acceptance checks</h2><ul className="mt-3 list-inside list-disc space-y-1 text-sm">{(data.criteria as string[]).map((item) => <li key={item}>{item}</li>)}</ul><p className="mt-4 text-xs text-muted-foreground">Telemetry values reflect current database records. Ambiguous legacy pillar and currency values remain visible for review.</p></div>
    </>}
  </section>;
}
