'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Building2, Loader2, Plus, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { useAuth } from '@/context/AuthContext';

// The catalogue endpoint intentionally returns only ID, name and active status.
type Department = { id: string; name: string; isActive: boolean };
const fields: Array<[string, string]> = [
  ['Human Resources', 'HUMAN_RESOURCES'], ['Administration', 'ADMINISTRATION'], ['Training & Education', 'TRAINING_EDUCATION'],
  ['Counselling', 'COUNSELLING'], ['Sales', 'SALES'], ['Operations', 'OPERATIONS'], ['Finance', 'FINANCE'], ['Media & Marketing', 'MEDIA_MARKETING'],
];

export default function AdminDepartmentCatalogue() {
  const { identity } = useAuth();
  // The mutation API requires organization-wide authority. Keep this display hint
  // aligned with that scope; the API remains the authorization boundary.
  const canManage = identity?.eligible === true && (identity.isFounder || identity.capabilities['departments.manage']?.includes('ORG') === true);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyCode, setBusyCode] = useState('');
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/departments/catalogue', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      const body = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(body)) throw new Error(body?.error || 'Department catalogue could not be loaded.');
      setDepartments(body as Department[]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Department catalogue could not be loaded.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const createDepartment = async (name: string, code: string) => {
    if (!canManage || busyCode) return;
    const duplicate = departments.some((department) => department.name.trim().toLowerCase() === name.toLowerCase());
    if (duplicate) { setMessage(`${name} already exists. Existing record left unchanged.`); return; }
    setBusyCode(code); setMessage(''); setError('');
    try {
      const response = await fetch('/api/departments', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ name, code, description: 'HR-FINAL integration-test department' }) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error || 'Department could not be created.');
      await refresh();
      setMessage(`${name} created.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Department could not be created.'); }
    finally { setBusyCode(''); }
  };

  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <PageHeader title="Department Catalogue" subtitle="Create departments through the authorized, audited department API. Employee assignment stays in the HR employee profile workflow." icon={Building2} badge="Organization" actions={<button type="button" onClick={() => void refresh()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold"><RefreshCw className="h-4 w-4"/>Refresh</button>} />
    {!canManage && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Department creation requires effective organization-wide departments.manage permission.</p>}
    {message && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <section className="rounded-2xl border border-border bg-card p-5"><h2 className="font-semibold">Current departments</h2>{loading ? <p role="status" className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin"/>Loading catalogue…</p> : departments.length ? <ul className="mt-3 divide-y divide-border">{departments.map((department) => <li key={department.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><span className="font-medium">{department.name}</span><span className="text-muted-foreground">{department.isActive ? 'Active' : 'Inactive'}</span></li>)}</ul> : <p className="mt-4 text-sm text-muted-foreground">No departments are visible in your authorized catalogue.</p>}</section>
    <section className="rounded-2xl border border-border bg-card p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Proposed test departments</h2><p className="mt-1 text-sm text-muted-foreground">An existing name is skipped. The server enforces unique names and codes, including concurrent requests.</p></div><Link href="/hr/workspace/employees" className="text-sm font-semibold text-primary hover:underline">Open employee directory to assign</Link></div><div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-4">{fields.map(([name, code]) => {
      const exists = departments.some((department) => department.name.trim().toLowerCase() === name.toLowerCase());
      return <div key={code} className="flex items-center justify-between gap-2 rounded-xl border border-border p-3"><div><p className="text-sm font-medium">{name}</p><p className="font-mono text-xs text-muted-foreground">{code}</p></div><button type="button" onClick={() => void createDepartment(name, code)} disabled={!canManage || loading || !!busyCode || exists} className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{busyCode === code ? <Loader2 className="h-3 w-3 animate-spin"/> : <Plus className="h-3 w-3"/>}{exists ? 'Exists' : 'Create'}</button></div>;
    })}</div></section>
  </main>;
}
