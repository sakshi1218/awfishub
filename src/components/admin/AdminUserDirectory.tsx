'use client';

import { useEffect, useMemo, useState } from 'react';
import AdminEmployeeAccess from './AdminEmployeeAccess';
import { filterSortAdminEmployees, paginateAdminEmployees } from '@/lib/admin-employee-utils';

type DirectoryEmployee = {
  id: string;
  employeeId: string;
  name: string;
  designation: string;
  status: string;
  department: { id: string; name: string } | null;
};

const controlClass = 'mt-1 block h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card';
const buttonClass = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:cursor-not-allowed disabled:opacity-50';

function EmployeeIdentity({ employee }: { employee: DirectoryEmployee }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="font-medium text-foreground [overflow-wrap:anywhere]">{employee.name}</p>
      <p className="text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{employee.employeeId}</p>
    </div>
  );
}

function EmploymentStatus({ status }: { status: string }) {
  const label = status === 'ACTIVE' ? 'Active' : status === 'INACTIVE' ? 'Inactive' : status || 'Unknown';
  const dotClass = status === 'ACTIVE' ? 'bg-primary' : status === 'INACTIVE' ? 'bg-muted-foreground' : 'border border-muted-foreground';
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground">
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
      <span className="[overflow-wrap:anywhere]">{label}</span>
    </span>
  );
}

function ViewAccessButton({ employee, onClick }: { employee: DirectoryEmployee; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`View Access for ${employee.name} (${employee.employeeId})`}
      className={`${buttonClass} whitespace-nowrap border-primary/30 text-primary hover:bg-primary/10`}
    >
      View Access
    </button>
  );
}

export default function AdminUserDirectory() {
  const [employees, setEmployees] = useState<DirectoryEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'denied' | 'load' | null>(null);
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState('all');
  const [status, setStatus] = useState('all');
  const [sortBy, setSortBy] = useState<'name' | 'employeeId'>('name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/employees', { cache: 'no-store' })
      .then(async (response) => {
        if (response.status === 401 || response.status === 403) {
          if (active) setError('denied');
          return;
        }
        if (!response.ok) throw new Error('Directory request failed');
        const data: unknown = await response.json();
        if (!Array.isArray(data)) throw new Error('Unexpected directory response');
        if (active) setEmployees(data as DirectoryEmployee[]);
      })
      .catch(() => { if (active) setError('load'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const departments = useMemo(() => Array.from(new Map(employees.flatMap((e) => e.department ? [[e.department.id, e.department.name] as const] : [])).entries()), [employees]);
  const statuses = useMemo(() => Array.from(new Set(employees.map((e) => e.status).filter(Boolean))).sort((a, b) => a.localeCompare(b)), [employees]);
  const filtered = useMemo(() => filterSortAdminEmployees(employees, { query, department, status, sortBy, direction: sortDirection }), [employees, query, department, status, sortBy, sortDirection]);
  const { pageCount, rows: visible } = paginateAdminEmployees(filtered, page, pageSize);
  const clear = () => { setQuery(''); setDepartment('all'); setStatus('all'); setPage(1); };

  return (
    <section aria-labelledby="admin-directory-title" className="min-w-0 space-y-5">
      <header>
        <h2 id="admin-directory-title" className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">User Directory</h2>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">Review employee identities and access information available to your account.</p>
      </header>

      <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
        {!loading && !error && employees.length > 0 && (
          <div className="space-y-3 border-b border-border p-4 sm:p-5">
            <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))]">
              <label className="min-w-0 text-sm font-medium text-foreground">
                Search
                <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder="Name, code or designation" className={controlClass} />
              </label>
              <label className="min-w-0 text-sm font-medium text-foreground">
                Department
                <select value={department} onChange={(e) => { setDepartment(e.target.value); setPage(1); }} className={controlClass}>
                  <option value="all">All departments</option>
                  {departments.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
              <label className="min-w-0 text-sm font-medium text-foreground">
                Employment status
                <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={controlClass}>
                  <option value="all">All statuses</option>
                  {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label className="min-w-0 text-sm font-medium text-foreground">
                Sort
                <select value={`${sortBy}:${sortDirection}`} onChange={(e) => { const [field, direction] = e.target.value.split(':') as ['name' | 'employeeId', 'asc' | 'desc']; setSortBy(field); setSortDirection(direction); }} className={controlClass}>
                  <option value="name:asc">Name A–Z</option>
                  <option value="name:desc">Name Z–A</option>
                  <option value="employeeId:asc">Code ascending</option>
                  <option value="employeeId:desc">Code descending</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span aria-live="polite" className="text-muted-foreground">{filtered.length} matching {filtered.length === 1 ? 'record' : 'records'} in your authorized results</span>
              <button type="button" onClick={clear} className={`${buttonClass} text-primary`}>Clear filters</button>
            </div>
          </div>
        )}

        {loading ? (
          <p role="status" className="p-6 text-sm text-muted-foreground">Loading employee directory…</p>
        ) : error ? (
          <div role="alert" className="space-y-1 p-6 text-sm">
            <p className="font-medium text-destructive">{error === 'denied' ? 'Access denied' : 'Unable to load the directory'}</p>
            <p className="text-muted-foreground">{error === 'denied' ? 'Your session or permissions do not allow this directory to be loaded. Sign in again if your session has expired.' : 'The employee directory could not be loaded. Refresh the page to try again.'}</p>
          </div>
        ) : employees.length === 0 ? (
          <div className="space-y-1 p-6 text-sm">
            <p className="font-medium text-foreground">No employee records</p>
            <p className="text-muted-foreground">No employees are available in your authorized directory.</p>
          </div>
        ) : filtered.length === 0 ? (
          <div role="status" className="space-y-1 p-6 text-sm">
            <p className="font-medium text-foreground">No matching employees</p>
            <p className="text-muted-foreground">Try another search or clear the filters above.</p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[720px] table-fixed text-left text-sm">
                <caption className="sr-only">Authorized employee records and access inspection actions</caption>
                <thead className="border-b border-border bg-muted/60 text-xs font-medium text-muted-foreground">
                  <tr>
                    <th scope="col" className="w-[30%] px-4 py-3">Employee</th>
                    <th scope="col" className="w-[20%] px-3 py-3">Designation</th>
                    <th scope="col" className="w-[16%] px-3 py-3">Department</th>
                    <th scope="col" className="w-[16%] px-3 py-3">Employment status</th>
                    <th scope="col" className="w-[18%] px-3 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visible.map((employee) => (
                    <tr key={employee.id} className="align-middle transition-colors hover:bg-muted/30">
                      <th scope="row" className="px-4 py-3 text-left font-normal"><EmployeeIdentity employee={employee} /></th>
                      <td className="px-3 py-3 text-muted-foreground [overflow-wrap:anywhere]">{employee.designation || '—'}</td>
                      <td className="px-3 py-3 text-muted-foreground [overflow-wrap:anywhere]">{employee.department?.name ?? 'Unassigned'}</td>
                      <td className="px-3 py-3"><EmploymentStatus status={employee.status} /></td>
                      <td className="px-3 py-3 text-right"><ViewAccessButton employee={employee} onClick={() => setSelectedEmployeeId(employee.id)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul aria-label="Authorized employee records" className="divide-y divide-border md:hidden">
              {visible.map((employee) => (
                <li key={employee.id} className="min-w-0 space-y-3 p-4 text-sm">
                  <EmployeeIdentity employee={employee} />
                  <dl className="grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <dt className="text-xs text-muted-foreground">Designation</dt>
                      <dd className="mt-1 text-foreground [overflow-wrap:anywhere]">{employee.designation || '—'}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs text-muted-foreground">Department</dt>
                      <dd className="mt-1 text-foreground [overflow-wrap:anywhere]">{employee.department?.name ?? 'Unassigned'}</dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs text-muted-foreground">Employment status</p>
                      <EmploymentStatus status={employee.status} />
                    </div>
                    <ViewAccessButton employee={employee} onClick={() => setSelectedEmployeeId(employee.id)} />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 text-sm sm:px-5">
            <label className="flex items-center gap-2 text-muted-foreground">
              Rows per page
              <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} className="h-11 rounded-lg border border-input bg-background px-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card">
                <option>10</option><option>25</option><option>50</option>
              </select>
            </label>
            <nav aria-label="Employee directory pagination" className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
              <span aria-live="polite" className="text-muted-foreground">Page {page} of {pageCount}</span>
              <div className="flex items-center gap-2">
                <button type="button" className={buttonClass} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <button type="button" className={buttonClass} disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            </nav>
          </div>
        )}
      </div>
      {selectedEmployeeId && <AdminEmployeeAccess key={selectedEmployeeId} employeeId={selectedEmployeeId} onClose={() => setSelectedEmployeeId(null)} />}
    </section>
  );
}
