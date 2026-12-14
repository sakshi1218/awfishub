'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Download, Eye, FileText, RefreshCw, Upload } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { identityHolds } from '@/lib/session-identity-client';
import { DOCUMENT_CATEGORIES, DOCUMENT_MAX_BYTES } from '@/lib/hr-document-shared';

type OwnDocument = { id: string; name: string; category: string; mimeType: string; fileSize: number; uploadedAt: string; verificationStatus: string; reviewReason: string | null };
async function errorMessage(response: Response) {
  try { return (await response.json() as { error?: string }).error || `Request failed (${response.status}).`; }
  catch { return `Request failed (${response.status}).`; }
}

export default function DocumentsPage() {
  const { status, identity } = useAuth();
  const [documents, setDocuments] = useState<OwnDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<(typeof DOCUMENT_CATEGORIES)[number]>('OTHER');
  const [file, setFile] = useState<File | null>(null);
  const canReadOwn = false;
  const canUploadOwn = identityHolds(identity, 'documents.upload_own');
  const orgDocumentManager = identity?.roles.includes('HR') === true || identity?.isFounder === true;

  const refresh = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const response = await fetch('/api/documents?page=1&pageSize=100', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error(await errorMessage(response));
      const body = await response.json() as { items: OwnDocument[] };
      setDocuments(body.items);
    } catch (e) { setError(e instanceof Error ? e.message : 'Documents could not be loaded.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (status === 'signed-in' && canReadOwn) void refresh();
    else if (status !== 'loading') setLoading(false);
  }, [status, canReadOwn, refresh]);

  const upload = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(null); setNotice(null);
    if (!identity?.employee.id || !file) { setError('Choose a document to upload.'); return; }
    if (file.size > DOCUMENT_MAX_BYTES) { setError('File size must be 10 MB or less.'); return; }
    setBusy(true);
    try {
      const form = new FormData(); form.set('employeeId', identity.employee.id); form.set('name', name); form.set('category', category); form.set('file', file);
      const response = await fetch('/api/documents', { method: 'POST', credentials: 'same-origin', body: form });
      if (!response.ok) throw new Error(await errorMessage(response));
      setNotice('Your document was uploaded and is pending verification.'); setName(''); setFile(null); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Document upload failed.'); }
    finally { setBusy(false); }
  };

  const access = async (doc: OwnDocument, download: boolean) => {
    setBusy(true); setError(null);
    try {
      const response = await fetch(`/api/documents/${encodeURIComponent(doc.id)}/access${download ? '?download=1' : ''}`, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error(await errorMessage(response));
      const result = await response.json() as { url?: string };
      if (!result.url) throw new Error('A secure document link was not returned.');
      const link = document.createElement('a'); link.href = result.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.click();
    } catch (e) { setError(e instanceof Error ? e.message : 'Document could not be opened.'); }
    finally { setBusy(false); }
  };

  if (status === 'loading') return <main className="p-8"><p role="status">Verifying document access…</p></main>;
  if (orgDocumentManager) return <main className="space-y-6"><PageHeader title="My Documents" subtitle="Founder and HR document oversight is available in the HR workspace." icon={FileText} /><Link className="inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" href="/hr/workspace/documents">Open employee document directory</Link></main>;
  return <main role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">Employee self-service document viewing is not available yet. Contact HR for access to your documents.</main>;

  return <main className="space-y-6">
    <PageHeader title="My Documents" subtitle="View and upload documents associated with your employee profile." icon={FileText} actions={<button type="button" onClick={() => void refresh()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"><RefreshCw className="h-4 w-4" />Refresh</button>} />
    {error && <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle className="h-4 w-4" />{error}</div>}
    {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {canUploadOwn && <section className="rounded-xl border border-border bg-card p-5"><h2 className="mb-2 font-semibold">Upload a document</h2><p className="mb-4 text-xs text-muted-foreground">Demo testing must use synthetic documents only. Do not upload real identity or financial documents. Supported: PDF, JPEG, PNG, or plain text; 10 MB maximum.</p><form onSubmit={upload} className="grid gap-3 lg:grid-cols-4"><label className="space-y-1 text-xs"><span>Document name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} required className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" /></label><label className="space-y-1 text-xs"><span>Category</span><select value={category} onChange={(e) => setCategory(e.target.value as (typeof DOCUMENT_CATEGORIES)[number])} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm">{DOCUMENT_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label className="space-y-1 text-xs"><span>File</span><input type="file" accept="application/pdf,image/jpeg,image/png,text/plain" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs" /></label><button type="submit" disabled={busy || !file} className="self-end inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Upload className="h-4 w-4" />{busy ? 'Uploading…' : 'Upload securely'}</button></form></section>}
    <section className="overflow-hidden rounded-xl border border-border bg-card"><div className="border-b border-border px-5 py-4"><h2 className="font-semibold">Your documents</h2></div>{loading ? <p role="status" className="p-8 text-center text-sm text-muted-foreground">Loading documents…</p> : documents.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">No documents have been uploaded for your profile.</p> : <div className="divide-y divide-border">{documents.map((doc) => <article key={doc.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div><p className="font-medium">{doc.name}</p><p className="mt-1 text-xs text-muted-foreground">{doc.category} · {doc.verificationStatus} · {new Date(doc.uploadedAt).toLocaleDateString()}</p>{doc.reviewReason && <p className="mt-1 text-xs text-muted-foreground">Review note: {doc.reviewReason}</p>}</div><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => void access(doc, false)} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs"><Eye className="h-4 w-4" />Preview</button><button type="button" disabled={busy} onClick={() => void access(doc, true)} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs"><Download className="h-4 w-4" />Download</button></div></article>)}</div>}</section>
  </main>;
}
