'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, Download, Eye, FileText, RefreshCw, ShieldCheck, Upload, Users } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { canViewHrDocumentDirectory } from '@/lib/hr-document-directory';
import { DOCUMENT_CATEGORIES, DOCUMENT_MAX_BYTES, DOCUMENT_STATUSES } from '@/lib/hr-document-shared';

type DocumentRow = {
  id: string; employee: { id: string; employeeId: string; name: string; departmentId: string | null; department: { id: string; name: string } | null };
  name: string; category: string; mimeType: string; fileSize: number; uploadedAt: string;
  uploadedBy: { id: string; name: string }; verificationStatus: string; reviewedAt: string | null;
  reviewReason: string | null; reviewedBy: { id: string; name: string } | null;
};
type DirectoryEmployee = { id: string; employeeId: string; name: string; status: string; department: { id: string; name: string } | null };
type Summary = { total: number; pending: number; verified: number; rejected: number };
type ListResponse = { items: DocumentRow[]; total: number; page: number; pageSize: number; summary: Summary };
const PAGE_SIZE = 20;

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(value));
}
function formatBytes(value: number) {
  return value < 1024 * 1024 ? `${Math.max(1, Math.ceil(value / 1024))} KB` : `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
async function responseError(response: Response) {
  try { const body = await response.json() as { error?: string }; return body.error || `Request failed (${response.status}).`; }
  catch { return `Request failed (${response.status}).`; }
}

export default function HrDocumentsPage() {
  const { status, identity } = useAuth();
  const [rows, setRows] = useState<DocumentRow[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<Summary>({ total: 0, pending: 0, verified: 0, rejected: 0 });
  const [employees, setEmployees] = useState<DirectoryEmployee[]>([]);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [category, setCategory] = useState('');
  const [verificationStatus, setVerificationStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [employeesError, setEmployeesError] = useState<string | null>(null);
  const [busyDocumentId, setBusyDocumentId] = useState<string | null>(null);
  const [decisionReasons, setDecisionReasons] = useState<Record<string, string>>({});
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [targetEmployeeId, setTargetEmployeeId] = useState('');
  const [documentName, setDocumentName] = useState('');
  const [documentCategory, setDocumentCategory] = useState<(typeof DOCUMENT_CATEGORIES)[number]>('OTHER');
  const [file, setFile] = useState<File | null>(null);

  const authorized = canViewHrDocumentDirectory(identity);
  const departmentOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const employee of employees) if (employee.department) byId.set(employee.department.id, employee.department.name);
    return Array.from(byId, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [employees]);
  const query = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (search.trim()) params.set('search', search.trim());
    if (departmentId) params.set('departmentId', departmentId);
    if (category) params.set('category', category);
    if (verificationStatus) params.set('status', verificationStatus);
    return params.toString();
  }, [page, search, departmentId, category, verificationStatus]);

  const loadDocuments = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const response = await fetch(`/api/documents?${query}`, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error(await responseError(response));
      const body = await response.json() as ListResponse;
      setRows(body.items); setTotal(body.total); setSummary(body.summary);
    } catch (e) { setError(e instanceof Error ? e.message : 'Documents could not be loaded.'); }
    finally { setLoading(false); }
  }, [query]);

  useEffect(() => {
    if (!authorized) { setLoading(false); return; }
    void loadDocuments();
  }, [authorized, loadDocuments]);

  useEffect(() => {
    if (!authorized) return;
    let active = true;
    void fetch('/api/employees', { credentials: 'same-origin', cache: 'no-store' }).then(async (response) => {
      if (!response.ok) throw new Error(await responseError(response));
      return response.json() as Promise<DirectoryEmployee[]>;
    }).then((items) => { if (active) { setEmployees(items); setEmployeesError(null); } })
      .catch((e: unknown) => { if (active) setEmployeesError(e instanceof Error ? e.message : 'Employee options could not be loaded.'); });
    return () => { active = false; };
  }, [authorized]);

  useEffect(() => { if (!targetEmployeeId && identity?.employee.id) setTargetEmployeeId(identity.employee.id); }, [targetEmployeeId, identity?.employee.id]);

  const openFile = async (row: DocumentRow, download: boolean) => {
    setBusyDocumentId(row.id); setError(null);
    try {
      const response = await fetch(`/api/documents/${encodeURIComponent(row.id)}/access${download ? '?download=1' : ''}`, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error(await responseError(response));
      const body = await response.json() as { url?: string; expiresIn?: number };
      if (!body.url) throw new Error('A secure document link was not returned.');
      const anchor = document.createElement('a');
      anchor.href = body.url; anchor.target = '_blank'; anchor.rel = 'noopener noreferrer';
      if (download) anchor.download = row.name;
      anchor.click();
    } catch (e) { setError(e instanceof Error ? e.message : 'The document could not be opened.'); }
    finally { setBusyDocumentId(null); }
  };

  const submitUpload = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setUploadError(null); setSuccess(null);
    if (!file) { setUploadError('Choose a file to upload.'); return; }
    if (file.size > DOCUMENT_MAX_BYTES) { setUploadError('File size must be 10 MB or less.'); return; }
    setUploading(true);
    try {
      const form = new FormData();
      form.set('employeeId', targetEmployeeId); form.set('name', documentName); form.set('category', documentCategory); form.set('file', file);
      const response = await fetch('/api/documents', { method: 'POST', credentials: 'same-origin', body: form });
      if (!response.ok) throw new Error(await responseError(response));
      setSuccess('Document uploaded. It is pending verification.');
      setDocumentName(''); setFile(null); setUploadOpen(false); await loadDocuments();
    } catch (e) { setUploadError(e instanceof Error ? e.message : 'Document upload failed.'); }
    finally { setUploading(false); }
  };

  const decide = async (row: DocumentRow, decision: 'VERIFIED' | 'REJECTED') => {
    const reason = (decisionReasons[row.id] ?? '').trim();
    if (reason.length < 3) { setError('Enter a decision reason of at least 3 characters.'); return; }
    const verb = decision === 'VERIFIED' ? 'approve' : 'reject';
    if (!window.confirm(`Confirm ${verb} for “${row.name}”?`)) return;
    setBusyDocumentId(row.id); setError(null); setSuccess(null);
    try {
      const response = await fetch(`/api/documents/${encodeURIComponent(row.id)}/verification`, {
        method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: decision, reason }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      setSuccess(`Document ${decision === 'VERIFIED' ? 'approved' : 'rejected'}.`);
      setDecisionReasons((current) => ({ ...current, [row.id]: '' }));
      await loadDocuments();
    } catch (e) { setError(e instanceof Error ? e.message : 'The document decision could not be saved.'); }
    finally { setBusyDocumentId(null); }
  };

  if (status === 'loading') return <main className="p-8"><p role="status" className="text-sm text-muted-foreground">Verifying document access…</p></main>;
  if (!authorized) return <main className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900" role="alert">Document access requires an active, verified employee with effective organization document-view permission.</main>;

  return (
    <main className="space-y-6">
      <PageHeader title="Employee Documents" subtitle="Private employee files, available only within your effective document scope." icon={FileText}
        actions={<button type="button" onClick={() => { setUploadError(null); setSuccess(null); setUploadOpen((value) => !value); }} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"><Upload className="h-4 w-4" /> Upload document</button>} />

      {success && <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4" />{success}</div>}
      {error && <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertCircle className="h-4 w-4" />{error}</div>}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Document summary">
        {([
          ['All documents', summary.total], ['Pending verification', summary.pending], ['Verified', summary.verified], ['Rejected', summary.rejected],
        ] as const).map(([label, value]) => <article key={label} className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold text-foreground">{loading ? '—' : value}</p></article>)}
      </section>

      {uploadOpen && <section className="rounded-xl border border-border bg-card p-5">
        <div className="mb-4 flex items-center gap-2"><Upload className="h-4 w-4 text-primary" /><h2 className="font-semibold">Upload employee document</h2></div>
        <p className="mb-4 text-xs text-muted-foreground">Demo testing must use synthetic documents only. Do not upload real identity or financial documents. Files are private, limited to 10 MB, and start in pending verification.</p>
        {uploadError && <p role="alert" className="mb-3 text-sm text-rose-700">{uploadError}</p>}
        {employeesError && <p role="alert" className="mb-3 text-sm text-rose-700">Employee options unavailable: {employeesError}</p>}
        <form onSubmit={submitUpload} className="grid gap-4 lg:grid-cols-2">
          <label className="space-y-1 text-sm"><span>Employee</span><select required value={targetEmployeeId} onChange={(e) => setTargetEmployeeId(e.target.value)} className="w-full rounded-lg border border-border bg-background px-3 py-2" disabled={employees.length === 0}><option value="">Select employee</option>{employees.filter((item) => item.status === 'ACTIVE').map((item) => <option key={item.id} value={item.id}>{item.name} ({item.employeeId})</option>)}</select></label>
          <label className="space-y-1 text-sm"><span>Document name</span><input required maxLength={200} value={documentName} onChange={(e) => setDocumentName(e.target.value)} className="w-full rounded-lg border border-border bg-background px-3 py-2" /></label>
          <label className="space-y-1 text-sm"><span>Category</span><select value={documentCategory} onChange={(e) => setDocumentCategory(e.target.value as (typeof DOCUMENT_CATEGORIES)[number])} className="w-full rounded-lg border border-border bg-background px-3 py-2">{DOCUMENT_CATEGORIES.map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}</select></label>
          <label className="space-y-1 text-sm"><span>File (PDF, JPEG, PNG or plain text; max 10 MB)</span><input required type="file" accept="application/pdf,image/jpeg,image/png,text/plain" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs" /></label>
          <div className="flex items-center gap-2 lg:col-span-2"><button type="submit" disabled={uploading || !targetEmployeeId || !file || employeesError !== null} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">{uploading ? 'Uploading…' : 'Upload securely'}</button><button type="button" onClick={() => setUploadOpen(false)} className="rounded-lg border border-border px-4 py-2 text-sm">Cancel</button></div>
        </form>
      </section>}

      <section className="rounded-xl border border-border bg-card p-4">
        <div className="grid gap-3 xl:grid-cols-[minmax(220px,1fr)_220px_200px_200px_auto]">
          <label className="space-y-1 text-xs"><span>Search employee or document</span><input value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} placeholder="Name, employee ID, document" className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" /></label>
          <label className="space-y-1 text-xs"><span>Department</span><select value={departmentId} onChange={(e) => { setPage(1); setDepartmentId(e.target.value); }} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"><option value="">All departments</option>{departmentOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="space-y-1 text-xs"><span>Category</span><select value={category} onChange={(e) => { setPage(1); setCategory(e.target.value); }} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"><option value="">All categories</option>{DOCUMENT_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
          <label className="space-y-1 text-xs"><span>Verification</span><select value={verificationStatus} onChange={(e) => { setPage(1); setVerificationStatus(e.target.value); }} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"><option value="">All statuses</option>{DOCUMENT_STATUSES.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
          <button type="button" onClick={() => void loadDocuments()} disabled={loading} className="self-end inline-flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="border-b border-border px-5 py-4"><h2 className="font-semibold">Document directory</h2><p className="mt-1 text-xs text-muted-foreground">{total} matching records · secure file links expire after 60 seconds</p></div>
        {loading ? <div role="status" className="p-8 text-center text-sm text-muted-foreground">Loading employee documents…</div>
          : rows.length === 0 ? <div className="p-10 text-center"><Users className="mx-auto h-8 w-8 text-muted-foreground/60" /><p className="mt-3 font-medium">No documents found</p><p className="mt-1 text-sm text-muted-foreground">Uploaded documents matching these filters will appear here.</p></div>
          : <div className="overflow-x-auto"><table className="w-full min-w-[1120px] text-left text-sm"><thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-4 py-3">Employee</th><th className="px-4 py-3">Document</th><th className="px-4 py-3">Category</th><th className="px-4 py-3">Uploaded</th><th className="px-4 py-3">Verification</th><th className="px-4 py-3">Review</th><th className="px-4 py-3">File access</th><th className="px-4 py-3">Actions</th></tr></thead><tbody className="divide-y divide-border">
            {rows.map((row) => <tr key={row.id}>
              <td className="px-4 py-4"><Link href={`${identity?.isFounder ? '/employees' : '/hr/workspace/employees'}/${encodeURIComponent(row.employee.id)}`} className="font-semibold text-primary hover:underline">{row.employee.name}</Link><p className="mt-1 text-xs text-muted-foreground">{row.employee.employeeId} · {row.employee.department?.name ?? 'Unassigned'}</p></td>
              <td className="px-4 py-4"><p className="font-medium">{row.name}</p><p className="mt-1 text-xs text-muted-foreground">{row.mimeType} · {formatBytes(row.fileSize)}</p></td>
              <td className="px-4 py-4">{row.category}</td>
              <td className="px-4 py-4">{formatDate(row.uploadedAt)}<p className="mt-1 text-xs text-muted-foreground">by {row.uploadedBy.name}</p></td>
              <td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${row.verificationStatus === 'VERIFIED' ? 'bg-emerald-100 text-emerald-800' : row.verificationStatus === 'REJECTED' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>{row.verificationStatus}</span></td>
              <td className="max-w-[220px] px-4 py-4 text-xs text-muted-foreground">{row.reviewedBy ? <>{row.reviewedBy.name} · {row.reviewedAt ? formatDate(row.reviewedAt) : ''}<p className="mt-1 break-words">{row.reviewReason}</p></> : 'Not reviewed'}</td>
              <td className="px-4 py-4"><div className="flex gap-2"><button type="button" title="Preview" onClick={() => void openFile(row, false)} disabled={busyDocumentId === row.id} className="rounded-lg border border-border p-2 hover:bg-muted disabled:opacity-50"><Eye className="h-4 w-4" /></button><button type="button" title="Download" onClick={() => void openFile(row, true)} disabled={busyDocumentId === row.id} className="rounded-lg border border-border p-2 hover:bg-muted disabled:opacity-50"><Download className="h-4 w-4" /></button></div></td>
              <td className="px-4 py-4">{row.verificationStatus === 'PENDING' && row.employee.id !== identity?.employee.id && row.uploadedBy.id !== identity?.employee.id ? <div className="min-w-[230px] space-y-2"><textarea aria-label={`Decision reason for ${row.name}`} value={decisionReasons[row.id] ?? ''} onChange={(e) => setDecisionReasons((current) => ({ ...current, [row.id]: e.target.value }))} maxLength={1000} placeholder="Required decision reason" className="w-full rounded-lg border border-border bg-background p-2 text-xs" /><div className="flex gap-2"><button type="button" disabled={busyDocumentId === row.id} onClick={() => void decide(row, 'VERIFIED')} className="rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"><ShieldCheck className="mr-1 inline h-3.5 w-3.5" />Approve</button><button type="button" disabled={busyDocumentId === row.id} onClick={() => void decide(row, 'REJECTED')} className="rounded-md bg-rose-700 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Reject</button></div></div> : '—'}</td>
            </tr>)}
          </tbody></table></div>}
        <div className="flex items-center justify-between border-t border-border px-5 py-3 text-sm"><span className="text-muted-foreground">Page {page} of {Math.max(1, Math.ceil(total / PAGE_SIZE))}</span><div className="flex gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-40">Previous</button><button type="button" disabled={page >= Math.ceil(total / PAGE_SIZE) || loading} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-border px-3 py-1.5 disabled:opacity-40">Next</button></div></div>
      </section>
    </main>
  );
}
