'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, Loader2, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { identityHolds } from '@/lib/session-identity-client';
import { EMPLOYEE_DIRECTORY_CHANGED_EVENT } from '@/lib/employee-management';
import { employeeManagementBase } from '@/lib/employee-management-paths';

type Department = { id: string; name: string; isActive: boolean };
type LoadState = 'loading' | 'ready' | 'error';
const fieldClass = 'mt-1 block w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm';

async function jsonResponse(response: Response) {
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(typeof body?.error === 'string' ? body.error : `Request failed (${response.status}).`) as Error & { fields?: Record<string, string> };
    if (body?.fields && typeof body.fields === 'object') error.fields = body.fields as Record<string, string>;
    throw error;
  }
  return body;
}

export default function AddEmployeePage() {
  const router = useRouter();
  const employeeBase = employeeManagementBase(usePathname());
  const { identity, status } = useAuth();
  const canManage = identityHolds(identity, 'employees.manage');
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState('');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [designations, setDesignations] = useState<string[]>([]);
  const [designation, setDesignation] = useState('');
  const [form, setForm] = useState({ name: '', email: '', departmentId: '', joiningDate: '' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const options = await jsonResponse(await fetch('/api/employees/form-options', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })) as { departments: Department[]; designations: string[] };
        if (cancelled) return;
        if (!options || !Array.isArray(options.departments) || !Array.isArray(options.designations)) throw new Error('Authorized employee options returned an unexpected response.');
        setDepartments(options.departments.filter((item) => item.isActive));
        setDesignations(options.designations);
        setLoadState('ready');
      } catch (cause) {
        if (!cancelled) { setLoadError(cause instanceof Error ? cause.message : 'Authorized form options could not be loaded.'); setLoadState('error'); }
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || loadState !== 'ready') return;
    setSaving(true); setFormError(''); setFieldErrors({}); setSuccess('');
    try {
      const data = await jsonResponse(await fetch('/api/employees', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ...form, designation: designation.trim() }),
      }));
      if (!data || typeof data.id !== 'string' || typeof data.employeeId !== 'string') throw new Error('Employee was created, but the response did not include its record identifier.');
      window.dispatchEvent(new Event(EMPLOYEE_DIRECTORY_CHANGED_EVENT));
      router.push(`${employeeBase}/${encodeURIComponent(data.id)}`);
    } catch (cause) {
      if (cause instanceof Error && 'fields' in cause && cause.fields && typeof cause.fields === 'object') setFieldErrors(cause.fields as Record<string, string>);
      setFormError(cause instanceof Error ? cause.message : 'Employee could not be created.');
    } finally { setSaving(false); }
  };

  if (status === 'loading') return <main className="p-8"><p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin"/>Verifying your accessâ€¦</p></main>;
  if (!canManage) return <main className="mx-auto max-w-3xl space-y-4 p-6"><Link href={employeeBase} className="inline-flex items-center gap-2 text-sm font-semibold"><ArrowLeft className="h-4 w-4"/>Employee directory</Link><section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900"><AlertCircle className="mb-2 h-5 w-5"/><h1 className="font-semibold">Employee creation unavailable</h1><p className="mt-1">Your account does not have effective employees.manage permission.</p></section></main>;

  return <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <PageHeader title="Add employee" subtitle="Create an employee profile. Identity verification and account access are handled separately." icon={UserPlus} badge="Employee management" actions={<Link href={employeeBase} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold"><ArrowLeft className="h-4 w-4"/>Directory</Link>}/>
    {success && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</p>}
    {loadState === 'loading' && <p className="flex items-center gap-2 rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin"/>Loading authorized departments and designationsâ€¦</p>}
    {loadState === 'error' && <section role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"><AlertCircle className="mb-2 h-5 w-5"/><h2 className="font-semibold">Form options unavailable</h2><p className="mt-1">{loadError}</p><p className="mt-1">Your account needs effective employees.manage permission for the selected destination scope.</p></section>}
    {loadState === 'ready' && <form onSubmit={submit} className="space-y-5 rounded-2xl border border-border bg-card p-5 sm:p-7">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium">Employee name <span className="text-rose-600">Required</span><input required maxLength={120} autoComplete="name" aria-invalid={!!fieldErrors.name} className={fieldClass} value={form.name} onChange={(event) => setForm((state) => ({ ...state, name: event.target.value }))}/>{fieldErrors.name && <span className="mt-1 block text-xs text-rose-700">{fieldErrors.name}</span>}</label>
        <label className="text-sm font-medium">Work email <span className="text-rose-600">Required</span><input required maxLength={254} type="email" autoComplete="email" aria-invalid={!!fieldErrors.email} className={fieldClass} value={form.email} onChange={(event) => setForm((state) => ({ ...state, email: event.target.value }))}/>{fieldErrors.email && <span className="mt-1 block text-xs text-rose-700">{fieldErrors.email}</span>}</label>
        <label className="text-sm font-medium">Designation <span className="text-rose-600">Required</span><input required list="authorized-designations" maxLength={120} aria-invalid={!!fieldErrors.designation} className={fieldClass} placeholder="Select or enter a designation" value={designation} onChange={(event) => setDesignation(event.target.value)}/><datalist id="authorized-designations">{designations.map((item) => <option key={item} value={item}/>)}</datalist><span className="mt-1 block text-xs text-muted-foreground">Suggestions come from employee records in your authorized directory.</span>{fieldErrors.designation && <span className="mt-1 block text-xs text-rose-700">{fieldErrors.designation}</span>}</label>
        <label className="text-sm font-medium">Department <span className="text-muted-foreground">Optional</span><select aria-invalid={!!fieldErrors.departmentId} className={fieldClass} value={form.departmentId} onChange={(event) => setForm((state) => ({ ...state, departmentId: event.target.value }))}><option value="">Unassigned</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><span className="mt-1 block text-xs text-muted-foreground">Choose an active department within your management scope, or leave unassigned.</span>{fieldErrors.departmentId && <span className="mt-1 block text-xs text-rose-700">{fieldErrors.departmentId}</span>}</label>
        <label className="text-sm font-medium">Joining date <span className="text-rose-600">Required</span><input required type="date" min="1950-01-01" max="2100-12-31" aria-invalid={!!fieldErrors.joiningDate} className={fieldClass} value={form.joiningDate} onChange={(event) => setForm((state) => ({ ...state, joiningDate: event.target.value }))}/>{fieldErrors.joiningDate && <span className="mt-1 block text-xs text-rose-700">{fieldErrors.joiningDate}</span>}</label>
      </div>
      <p className="rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground">The server assigns the next employee number. New profiles remain unverified and have no linked sign-in account or role assignment.</p>
      {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
      <div className="flex gap-2"><button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin"/> : <UserPlus className="h-4 w-4"/>}{saving ? 'Creatingâ€¦' : 'Create employee'}</button><Link href={employeeBase} className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold">Employee directory</Link></div>
      {departments.length === 0 && <p role="status" className="text-sm text-amber-800">No active departments are available in your management scope. You can create this employee as unassigned.</p>}
    </form>}
  </main>;
}
