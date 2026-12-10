'use client';

import { useAuth } from '@/context/AuthContext';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { UsersRound, KeyRound, ScrollText } from 'lucide-react';
import { calculateAdminEmployeeMetrics } from '@/lib/admin-employee-utils';

/** Minimal real ADMIN landing. Operational directory and governance screens remain unavailable until integrated. */
export default function AdminWorkspaceOverview() {
  const { identity } = useAuth();
  const [employees, setEmployees] = useState<Array<{ status: string; department: { id: string } | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'denied' | 'failure' | null>(null);
  useEffect(() => {
    let active = true;
    fetch('/api/employees', { cache: 'no-store' }).then(async (response) => {
      if (response.status === 401 || response.status === 403) { if (active) setError('denied'); return null; }
      if (!response.ok) throw new Error();
      const rows: unknown = await response.json();
      if (!Array.isArray(rows)) throw new Error();
      if (active) setEmployees(rows);
    }).catch(() => { if (active) setError('failure'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const metrics = useMemo(() => {
    return calculateAdminEmployeeMetrics(employees);
  }, [employees]);

  return (
    <section className="mx-auto max-w-6xl space-y-6" data-testid="admin-workspace-overview">
      <header className="space-y-1"><p className="text-xs font-semibold uppercase tracking-wide text-primary">Administration</p><h1 className="text-2xl font-semibold tracking-tight text-foreground">Overview</h1><p className="text-sm text-muted-foreground">Identity and access governance for {identity?.employee.name ?? 'your workspace'}.</p></header>
      <section aria-label="Employee metrics" className="space-y-3">
        <p className="text-xs text-muted-foreground">Counts reflect employee records returned within your authorized scope, not necessarily the whole organization. Employment status does not indicate account eligibility or an active session.</p>
        {loading ? <p role="status" className="text-sm text-muted-foreground">Loading metrics…</p> : error === 'denied' ? <p role="alert" className="text-sm text-destructive">You are not authorized to view employee metrics.</p> : error === 'failure' ? <p role="alert" className="text-sm text-destructive">Employee metrics could not be loaded.</p> : employees.length === 0 ? <p className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">No employee records are available in your authorized results.</p> : <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[['Employee records', metrics.total], ['Active employees', metrics.active], ['Inactive employees', metrics.inactive], ['Departments represented', metrics.departments]].map(([label, value]) => <div key={label} className="min-w-0 rounded-lg border border-border bg-card p-3 sm:p-4"><p className="text-xs font-medium text-muted-foreground sm:text-sm">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums text-foreground sm:text-2xl">{value}</p></div>)}</div>
          <div aria-label="Employment status distribution" className="space-y-3 rounded-lg border border-border bg-card p-4"><h2 className="text-sm font-medium">Employment status distribution</h2>{metrics.distribution.map(([status, count]) => <div key={status} className="grid grid-cols-[6rem_1fr_2rem] items-center gap-3 text-xs sm:grid-cols-[9rem_1fr_3rem] sm:text-sm"><span className="truncate text-muted-foreground">{status}</span><div className="h-2.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(count / employees.length) * 100}%` }} /></div><span className="text-right tabular-nums">{count}</span></div>)}</div>
        </>}
      </section>
      <nav aria-label="Administration tools" className="grid gap-3 sm:grid-cols-3">{[
        { href: '/admin/users', title: 'User Directory', description: 'Find employee records in your authorized scope.', Icon: UsersRound },
        { href: '/admin/roles', title: 'Roles & Access', description: 'Inspect role definitions and permissions.', Icon: KeyRound },
        { href: '/admin/audit', title: 'Audit History', description: 'Review recorded RBAC changes.', Icon: ScrollText },
      ].map(({ href, title, description, Icon }) => <Link key={href} href={href} className="group flex min-h-20 items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Icon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary" /><span><span className="block text-sm font-semibold text-foreground">{title}</span><span className="mt-1 block text-xs leading-5 text-muted-foreground">{description}</span></span></Link>)}</nav>
    </section>
  );
}
