'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { ActivityList, type CounselorAnalytics } from './CounselorInquiryWorkspace';

const card = 'rounded-2xl border border-border bg-card p-5 shadow-sm';
const input = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';
const statuses = ['NEW_INQUIRY', 'CONTACTED', 'COUNSELING_SCHEDULED', 'COUNSELED', 'INTERESTED', 'ADMISSION_PENDING', 'ADMITTED', 'NOT_INTERESTED', 'CLOSED', 'SCHEDULED', 'COMPLETED', 'PENDING', 'CANCELLED', 'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'];

export default function CounselorReports() {
  const { identity } = useAuth();
  const [data, setData] = useState<CounselorAnalytics | null>(null);
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [course, setCourse] = useState(''); const [status, setStatus] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const q = new URLSearchParams(); if (from) q.set('from', from); if (to) q.set('to', to); if (course) q.set('course', course); if (status) q.set('status', status);
      const response = await fetch(`/api/counselor/analytics?${q}`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      const body = await response.json().catch(() => null); if (!response.ok) throw new Error(body?.error || 'Counselor reports could not be loaded.');
      setData(body as CounselorAnalytics);
    } catch (e) { setError(e instanceof Error ? e.message : 'Counselor reports could not be loaded.'); } finally { setBusy(false); }
  }, [from, to, course, status]);
  useEffect(() => { if (identity) void load(); }, [identity, load]);
  const exportCsv = () => {
    const q = new URLSearchParams({ format: 'csv' }); if (from) q.set('from', from); if (to) q.set('to', to); if (course) q.set('course', course); if (status) q.set('status', status);
    window.location.assign(`/api/counselor/analytics?${q}`);
  };
  return <div className="space-y-5"><PageHeader title="Counselor Reports & Analytics" subtitle="Inquiry, counseling, follow-up and admission performance for records in your authorized scope." icon={RefreshCw} actions={<><button type="button" onClick={() => void load()} disabled={busy} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"><RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />Refresh</button><button type="button" onClick={exportCsv} className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"><Download className="h-4 w-4" />Export CSV</button></>} />
    <section className={`${card} grid gap-3 sm:grid-cols-2 xl:grid-cols-4`}><label className="text-xs font-semibold">From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={input} /></label><label className="text-xs font-semibold">To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={input} /></label><label className="text-xs font-semibold">Course<select value={course} onChange={(e) => setCourse(e.target.value)} className={input}><option value="">All courses</option>{data?.courses.map((item) => <option key={item.id} value={item.title}>{item.title}</option>)}</select></label><label className="text-xs font-semibold">Status<select value={status} onChange={(e) => setStatus(e.target.value)} className={input}><option value="">All statuses</option>{statuses.map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}</select></label></section>
    {error && <p role="alert" className={card}>{error}</p>}{data && <><section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{[['Inquiries', data.metrics.inquiries], ['Counseling sessions', data.metrics.sessions], ['Follow-ups', data.metrics.followUps], ['Admissions', data.metrics.admissions], ['Inquiry to admission', `${data.metrics.inquiryToAdmissionRate}%`]].map(([title, value]) => <article key={String(title)} className={card}><p className="text-xs text-muted-foreground">{title}</p><p className="mt-2 text-2xl font-bold">{value}</p></article>)}</section><ActivityList items={data.activity} /></>}{!data && !error && <p role="status" className={card}>Loading reports…</p>}
  </div>;
}
