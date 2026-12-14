'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, Loader2, Plus, RefreshCw, Search, Users } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { usePathname } from 'next/navigation';
import { identityHolds } from '@/lib/session-identity-client';
import { employeeManagementBase } from '@/lib/employee-management-paths';
import { EMPLOYEE_DIRECTORY_CHANGED_EVENT, filterDirectory, paginateDirectory, sortDirectory, type DirectorySortKey, type EmployeeDirectoryRow } from '@/lib/employee-management';

const PAGE_SIZE = 15;
type DirectoryState = 'loading' | 'ready' | 'error' | 'denied';

export default function EmployeesPage() {
  const pathname = usePathname();
  const employeeBase = employeeManagementBase(pathname);
  const { identity, status: authStatus } = useAuth();
  const canManage = identityHolds(identity, 'employees.manage');
  const [employees, setEmployees] = useState<EmployeeDirectoryRow[]>([]);
  const [state, setState] = useState<DirectoryState>('loading');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('ALL');
  const [designation, setDesignation] = useState('ALL');
  const [employmentStatus, setEmploymentStatus] = useState('ALL');
  const [sortKey, setSortKey] = useState<DirectorySortKey>('name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const refresh = useCallback(async (quiet = false) => {
    if (!quiet) setState('loading');
    setError('');
    try {
      const response = await fetch('/api/employees', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 403) { setState('denied'); return; }
        throw new Error(typeof body?.error === 'string' ? body.error : 'The employee directory could not be loaded.');
      }
      if (!Array.isArray(body)) throw new Error('The employee directory returned an unexpected response.');
      setEmployees(body as EmployeeDirectoryRow[]);
      setState('ready');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The employee directory could not be loaded.');
      setState('error');
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const handler = () => { void refresh(true); };
    window.addEventListener(EMPLOYEE_DIRECTORY_CHANGED_EVENT, handler);
    return () => window.removeEventListener(EMPLOYEE_DIRECTORY_CHANGED_EVENT, handler);
  }, [refresh]);

  const designations = useMemo(() => Array.from(new Set(employees.map((employee) => employee.designation).filter(Boolean))).sort(), [employees]);
  const departments = useMemo(() => {
    const unique = new Map<string, string>();
    for (const employee of employees) if (employee.department) unique.set(employee.department.id, employee.department.name);
    return Array.from(unique, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [employees]);
  const filtered = useMemo(() => filterDirectory(employees, { query: search, departmentId: department, designation, status: employmentStatus }), [employees, search, department, designation, employmentStatus]);
  const sorted = useMemo(() => sortDirectory(filtered, sortKey, sortDirection), [filtered, sortKey, sortDirection]);
  const pageData = useMemo(() => paginateDirectory(sorted, page, PAGE_SIZE), [sorted, page]);
  const statusCounts = useMemo(() => ({
    active: employees.filter((employee) => employee.status === 'ACTIVE').length,
    inactive: employees.filter((employee) => employee.status === 'INACTIVE').length,
    onLeave: employees.filter((employee) => employee.status === 'ON_LEAVE').length,
  }), [employees]);
  useEffect(() => { setPage(1); }, [search, department, designation, employmentStatus]);
  useEffect(() => { if (page !== pageData.page) setPage(pageData.page); }, [page, pageData.page]);

  const changeSort = (key: DirectorySortKey) => {
    if (sortKey === key) setSortDirection((direction) => direction === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDirection('asc'); }
  };
  const sortLabel = (key: DirectorySortKey, label: string) => <button type="button" onClick={() => changeSort(key)} className="inline-flex items-center gap-1 font-semibold hover:text-lime-800 dark:hover:text-lime-300" aria-label={`Sort by ${label}`}>{label}{sortKey === key && <span aria-hidden="true">{sortDirection === 'asc' ? '↑' : '↓'}</span>}</button>;

  if (authStatus === 'loading') return <main className="p-8"><p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin"/>Verifying your access…</p></main>;
  return <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <PageHeader title="Employee Management" subtitle="Search, review, and update employee profile information." icon={Users} badge={state === 'ready' ? `${employees.length} employees` : 'Employee directory'} actions={<div className="flex gap-2"><button type="button" onClick={() => void refresh()} disabled={state === 'loading'} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${state === 'loading' ? 'animate-spin' : ''}`}/>Refresh</button>{canManage && <Link href={`${employeeBase}/new`} className="inline-flex items-center gap-2 rounded-xl bg-primary px-3.5 py-2.5 text-sm font-semibold text-primary-foreground"><Plus className="h-4 w-4"/>Add employee</Link>}</div>} />
    {!canManage && state === 'ready' && <p className="text-sm text-muted-foreground">This directory is read-only for your account. Profile editing requires effective employees.manage permission.</p>}
    {state === 'ready' && <section className="grid gap-3 sm:grid-cols-3" aria-label="Employment status statistics">
      {[['Active', statusCounts.active], ['Inactive', statusCounts.inactive], ['On leave', statusCounts.onLeave]].map(([label, count]) => <article key={label} className="rounded-2xl border border-border bg-card p-4"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{count}</p></article>)}
    </section>}
    {state === 'denied' && <section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900"><AlertCircle className="mb-2 h-5 w-5"/><h2 className="font-semibold">Directory access denied</h2><p className="mt-1">Your account does not have effective employees.view permission.</p></section>}
    {state === 'error' && <section role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"><AlertCircle className="mb-2 h-5 w-5"/><h2 className="font-semibold">Employee directory unavailable</h2><p className="mt-1">{error}</p><button type="button" onClick={() => void refresh()} className="mt-3 rounded-lg border border-rose-300 px-3 py-2 font-semibold">Try again</button></section>}
    {state !== 'denied' && state !== 'error' && <>
      <section className="rounded-2xl border border-border bg-card p-4" aria-label="Directory filters"><div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4"><label className="relative"><span className="sr-only">Search employees</span><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground"/><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email, ID, manager…" className="w-full rounded-xl border border-input bg-background py-2.5 pl-9 pr-3 text-sm"/></label><label className="sr-only" htmlFor="employee-department-filter">Department</label><select id="employee-department-filter" value={department} onChange={(event) => setDepartment(event.target.value)} className="rounded-xl border border-input bg-background px-3 py-2.5 text-sm"><option value="ALL">All departments</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><label className="sr-only" htmlFor="employee-designation-filter">Designation</label><select id="employee-designation-filter" value={designation} onChange={(event) => setDesignation(event.target.value)} className="rounded-xl border border-input bg-background px-3 py-2.5 text-sm"><option value="ALL">All designations</option>{designations.map((item) => <option key={item}>{item}</option>)}</select><label className="sr-only" htmlFor="employee-status-filter">Employment status</label><select id="employee-status-filter" value={employmentStatus} onChange={(event) => setEmploymentStatus(event.target.value)} className="rounded-xl border border-input bg-background px-3 py-2.5 text-sm"><option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="ON_LEAVE">On leave</option></select></div></section>
      <section className="overflow-hidden rounded-2xl border border-border bg-card" aria-label="Employee directory"><div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4"><div><h2 className="font-semibold text-foreground">Directory</h2><p className="mt-1 text-xs text-muted-foreground">Showing employees within your authorized directory scope.</p></div><span className="text-sm tabular-nums text-muted-foreground">{filtered.length} result{filtered.length === 1 ? '' : 's'}</span></div>
        {state === 'loading' ? <p className="flex items-center gap-2 p-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin"/>Loading employees…</p> : !employees.length ? <div className="p-10 text-center"><Users className="mx-auto h-8 w-8 text-muted-foreground"/><p className="mt-3 font-semibold">No employees found</p><p className="mt-1 text-sm text-muted-foreground">No employee records are available in your directory scope.</p></div> : !filtered.length ? <p className="p-10 text-center text-sm text-muted-foreground">No employees match these filters. Adjust your search or clear filters.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-5 py-3">{sortLabel('name', 'Employee')}</th><th className="px-4 py-3">{sortLabel('department', 'Department')}</th><th className="px-4 py-3">{sortLabel('designation', 'Designation')}</th><th className="px-4 py-3">{sortLabel('joiningDate', 'Joining date')}</th><th className="px-4 py-3">{sortLabel('status', 'Status')}</th><th className="px-4 py-3">Actions</th></tr></thead><tbody className="divide-y divide-border">{pageData.items.map((employee) => <tr key={employee.id} className="hover:bg-muted/30"><td className="px-5 py-4"><Link href={`${employeeBase}/${encodeURIComponent(employee.id)}`} className="font-semibold text-foreground hover:text-lime-800 dark:hover:text-lime-300">{employee.name}</Link><p className="mt-0.5 text-xs text-muted-foreground">{employee.employeeId}{employee.email ? ` · ${employee.email}` : ''}</p></td><td className="px-4 py-4">{employee.department?.name ?? 'Unassigned'}</td><td className="px-4 py-4">{employee.designation || '—'}</td><td className="px-4 py-4">{employee.joiningDate ? new Date(employee.joiningDate).toLocaleDateString() : '—'}</td><td className="px-4 py-4"><StatusBadge label={employee.status.replace(/_/g, ' ')} variant={employee.status === 'ACTIVE' ? 'success' : employee.status === 'INACTIVE' ? 'danger' : 'default'}/></td><td className="px-4 py-4"><Link href={`${employeeBase}/${encodeURIComponent(employee.id)}`} className="font-semibold text-primary hover:underline">View details</Link></td></tr>)}</tbody></table></div>}
        {state === 'ready' && filtered.length > 0 && <nav aria-label="Employee directory pagination" className="flex items-center justify-between border-t border-border px-5 py-3"><p className="text-xs text-muted-foreground">Page {pageData.page} of {pageData.pageCount}</p><div className="flex items-center gap-2"><button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={pageData.page <= 1} className="rounded-lg border border-border p-2 disabled:opacity-40" aria-label="Previous page"><ChevronLeft className="h-4 w-4"/></button><button type="button" onClick={() => setPage((current) => Math.min(pageData.pageCount, current + 1))} disabled={pageData.page >= pageData.pageCount} className="rounded-lg border border-border p-2 disabled:opacity-40" aria-label="Next page"><ChevronRight className="h-4 w-4"/></button></div></nav>}
      </section>
    </>}
  </main>;
}
