'use client';

import { useCallback, useEffect, useState } from 'react';

type Batch = { id: string; code: string; name: string };
type Result = { id: string | null; enrollmentId: string; marksObtained: string | number | null; feedback: string | null; status: string; releasedAt: string | null; enrollment: { student: { studentCode: string; fullName: string } } };
type Assessment = { id: string; batchId: string; title: string; description: string | null; status: string; assessmentAt: string; maxMarks: string; topic?: { title: string } | null; batch: { code: string; name: string; course: { title: string } }; _count: { results: number } };
type AssessmentDraft = { title: string; description: string; maxMarks: string; date: string };
const field = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';
const indiaDateInput = (value: string) => { const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value)); const date = Object.fromEntries(parts.map((part) => [part.type, part.value])); return `${date.year}-${date.month}-${date.day}`; };

export default function TrainerAssessments() {
  const [items, setItems] = useState<Assessment[]>([]);
  const [editors, setEditors] = useState<Record<string, AssessmentDraft>>({});
  const [batches, setBatches] = useState<Batch[]>([]);
  const [results, setResults] = useState<Record<string, Result[]>>({});
  const [drafts, setDrafts] = useState<Record<string, Record<string, { marks: string; feedback: string }>>>({});
  const [batchId, setBatch] = useState(''); const [title, setTitle] = useState(''); const [description, setDescription] = useState(''); const [date, setDate] = useState(''); const [max, setMax] = useState('100');
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [assessmentResponse, batchResponse] = await Promise.all([fetch('/api/academic/assessments', { credentials: 'same-origin', cache: 'no-store' }), fetch('/api/academic/batches', { credentials: 'same-origin', cache: 'no-store' })]);
      const [assessmentPayload, batchPayload] = await Promise.all([assessmentResponse.json(), batchResponse.json()]);
      if (!assessmentResponse.ok) throw new Error(assessmentPayload.error ?? 'Assessment data is unavailable.');
      setItems(assessmentPayload.items ?? []); setBatches(batchPayload.items ?? []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Assessment data is unavailable.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function request(url: string, method = 'GET', body?: unknown) {
    const response = await fetch(url, { method, credentials: 'same-origin', cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    const payload = await response.json(); if (!response.ok) throw new Error(payload.error ?? 'Request failed.'); return payload;
  }
  async function run(key: string, action: () => Promise<void>) {
    setBusy(key); setError(''); setNotice('');
    try { await action(); await load(); setNotice('Assessment changes saved.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Assessment operation failed.'); }
    finally { setBusy(''); }
  }
  async function create(event: React.FormEvent) {
    event.preventDefault();
    await run('create', async () => { await request('/api/academic/assessments', 'POST', { batchId, title, description, maxMarks: Number(max), assessmentAt: new Date(`${date}T00:00:00+05:30`).toISOString() }); setTitle(''); setDescription(''); });
  }
  async function openResults(item: Assessment) {
    setBusy(item.id); setError('');
    try {
      const payload = await request(`/api/academic/assessments/${item.id}/results`);
      const rows: Result[] = payload.items ?? []; setResults((prev) => ({ ...prev, [item.id]: rows }));
      setDrafts((prev) => ({ ...prev, [item.id]: Object.fromEntries(rows.map((row) => [row.enrollmentId, { marks: row.marksObtained == null ? '' : String(row.marksObtained), feedback: row.feedback ?? '' }])) }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load result roster.'); }
    finally { setBusy(''); }
  }

  return <section className="space-y-5">
    <header><h1 className="text-2xl font-bold">Assessments</h1><p className="text-sm text-muted-foreground">Manage assigned-batch assessments. Released results are read-only to Trainers.</p></header>
    {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}{notice && <p role="status" className="rounded-lg bg-primary/10 p-3 text-sm text-primary">{notice}</p>}
    <form onSubmit={create} className="grid gap-3 rounded-xl border p-4 md:grid-cols-3">
      <select required className={field} value={batchId} onChange={(e) => setBatch(e.target.value)} aria-label="Assigned batch"><option value="">Choose assigned batch</option>{batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.code} · {batch.name}</option>)}</select>
      <input required className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Assessment title" aria-label="Assessment title" />
      <input className={field} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Instructions (optional)" aria-label="Assessment instructions" />
      <input required className={field} type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Assessment date" />
      <input required className={field} type="number" min="0.01" step="0.01" value={max} onChange={(e) => setMax(e.target.value)} aria-label="Maximum marks" />
      <button disabled={busy === 'create'} className="rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50">{busy === 'create' ? 'Creating…' : 'Create draft'}</button>
    </form>
    {loading ? <p role="status">Loading authorized assessments…</p> : !items.length ? <p className="rounded-xl border p-5 text-sm text-muted-foreground">No assessments exist for accessible batches.</p> : <div className="space-y-4">{items.map((item) => {
      const rows = results[item.id]; const complete = rows?.length ? rows.filter((row) => row.marksObtained !== null).length : 0; const pending = rows ? rows.length - complete : null; const released = rows?.filter((row) => row.releasedAt).length ?? 0;
      return <article key={item.id} className="space-y-4 rounded-xl border p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">{item.title}</h2><p className="text-sm text-muted-foreground">{item.batch.code} · {item.batch.course.title}{item.topic ? ` · ${item.topic.title}` : ''} · {item.status} · Max {String(item.maxMarks)}</p><p className="text-xs text-muted-foreground">{new Date(item.assessmentAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}{item.description ? ` · ${item.description}` : ''}</p></div><div className="flex flex-wrap gap-2">
          {item.status === 'DRAFT' && <button className="rounded border px-3 py-2 text-xs" onClick={() => setEditors((prev) => ({ ...prev, [item.id]: prev[item.id] ?? { title: item.title, description: item.description ?? '', maxMarks: String(item.maxMarks), date: indiaDateInput(item.assessmentAt) } }))}>{editors[item.id] ? 'Editing draft' : 'Edit draft details'}</button>}
          {item.status === 'DRAFT' && <button className="rounded border px-3 py-2 text-xs" onClick={() => void run(item.id, async () => { await request(`/api/academic/assessments/${item.id}`, 'PATCH', { status: 'PUBLISHED' }); })}>Publish</button>}
          {item.status === 'PUBLISHED' && <button className="rounded border px-3 py-2 text-xs" onClick={() => void run(item.id, async () => { await request(`/api/academic/assessments/${item.id}`, 'PATCH', { status: 'CLOSED' }); })}>Close</button>}
          {item.status === 'CLOSED' && <button className="rounded border px-3 py-2 text-xs" onClick={() => void run(item.id, async () => { await request(`/api/academic/assessments/${item.id}`, 'PATCH', { status: 'ARCHIVED' }); })}>Archive</button>}
          <button className="rounded border px-3 py-2 text-xs" onClick={() => void openResults(item)}>{rows ? 'Refresh student results' : 'Open student results'}</button>
        </div></div>
        {editors[item.id] && item.status === 'DRAFT' && <form className="grid gap-2 border-t pt-3 md:grid-cols-2" onSubmit={(event) => { event.preventDefault(); const draft = editors[item.id]; void run(item.id, async () => { await request(`/api/academic/assessments/${item.id}`, 'PATCH', { title: draft.title, description: draft.description, maxMarks: Number(draft.maxMarks), assessmentAt: new Date(`${draft.date}T00:00:00+05:30`).toISOString() }); setEditors((prev) => { const next = { ...prev }; delete next[item.id]; return next; }); }); }}><input required className={field} aria-label={`Edit assessment title ${item.title}`} value={editors[item.id].title} onChange={(e) => setEditors((prev) => ({ ...prev, [item.id]: { ...editors[item.id], title: e.target.value } }))} /><input className={field} aria-label={`Edit assessment instructions ${item.title}`} value={editors[item.id].description} onChange={(e) => setEditors((prev) => ({ ...prev, [item.id]: { ...editors[item.id], description: e.target.value } }))} placeholder="Instructions" /><input required type="number" min="0.01" step="0.01" className={field} aria-label={`Edit maximum marks ${item.title}`} value={editors[item.id].maxMarks} onChange={(e) => setEditors((prev) => ({ ...prev, [item.id]: { ...editors[item.id], maxMarks: e.target.value } }))} /><input required type="date" className={field} aria-label={`Edit assessment date ${item.title}`} value={editors[item.id].date} onChange={(e) => setEditors((prev) => ({ ...prev, [item.id]: { ...editors[item.id], date: e.target.value } }))} /><div className="flex gap-2"><button disabled={busy === item.id} className="rounded bg-primary px-3 py-2 text-xs text-primary-foreground">Save draft</button><button type="button" className="rounded border px-3 py-2 text-xs" onClick={() => setEditors((prev) => { const next = { ...prev }; delete next[item.id]; return next; })}>Cancel</button></div></form>}
        {rows && <div className="space-y-2 border-t pt-3"><p className="text-xs text-muted-foreground">{complete} marked · {pending ?? 0} awaiting marks · {released} released</p>{rows.length === 0 ? <p className="text-sm text-muted-foreground">No currently enrolled students in this batch.</p> : rows.map((row) => {
          const draft = drafts[item.id]?.[row.enrollmentId] ?? { marks: '', feedback: '' }; const isReleased = row.releasedAt !== null;
          return <div key={row.enrollmentId} className="grid gap-2 border-t py-3 md:grid-cols-[1.4fr_120px_2fr_auto] md:items-center"><div><p className="text-sm font-medium">{row.enrollment.student.fullName}</p><p className="text-xs text-muted-foreground">{row.enrollment.student.studentCode} · {isReleased ? 'Released' : row.status === 'GRADED' ? 'Graded, not released' : 'Pending grading'}</p></div><input aria-label={`Marks for ${row.enrollment.student.studentCode}`} className={field} type="number" min="0" max={Number(item.maxMarks)} step="0.01" disabled={isReleased || item.status !== 'PUBLISHED'} value={isReleased ? String(row.marksObtained ?? '') : draft.marks} onChange={(e) => setDrafts((prev) => ({ ...prev, [item.id]: { ...prev[item.id], [row.enrollmentId]: { ...draft, marks: e.target.value } } }))} placeholder={`/${String(item.maxMarks)}`} /><input aria-label={`Feedback for ${row.enrollment.student.studentCode}`} className={field} disabled={isReleased || item.status !== 'PUBLISHED'} value={isReleased ? row.feedback ?? '' : draft.feedback} onChange={(e) => setDrafts((prev) => ({ ...prev, [item.id]: { ...prev[item.id], [row.enrollmentId]: { ...draft, feedback: e.target.value } } }))} placeholder="Feedback" />{!isReleased && item.status === 'PUBLISHED' && <button disabled={busy === item.id || draft.marks === ''} className="rounded border px-3 py-2 text-xs disabled:opacity-50" onClick={() => void run(item.id, async () => { await request(`/api/academic/assessments/${item.id}/results`, 'POST', { results: [{ enrollmentId: row.enrollmentId, marksObtained: Number(draft.marks), feedback: draft.feedback }] }); await openResults(item); })}>Save mark</button>}</div>;
        })}{['PUBLISHED', 'CLOSED'].includes(item.status) && <button disabled={busy === item.id || pending !== 0 || !rows.length} className="rounded bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50" onClick={() => { if (!window.confirm('Release all graded results to students? Released results become read-only to Trainers.')) return; void run(item.id, async () => { await request(`/api/academic/assessments/${item.id}/release`, 'POST', {}); await openResults(item); }); }}>Release results</button>}</div>}
      </article>;
    })}</div>}
  </section>;
}
