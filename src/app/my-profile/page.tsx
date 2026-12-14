'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, Mail, Phone, ShieldCheck, UserRound } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { formatEmployeeTenure } from '@/lib/employee-profile';

type ProfileIdentity = {
  authenticated: true;
  eligible: boolean;
  employee: {
    employeeId: string;
    name: string;
    designation: string;
    departmentName: string | null;
    email: string | null;
    phone: string | null;
    joiningDate: string | null;
    status: string;
    reportingManagerName: string | null;
    identityVerified: boolean;
    accountLinked: boolean;
  };
  roles: string[];
  capabilities: Record<string, string[]>;
};
type LoadState = 'loading' | 'ready' | 'empty' | 'error';

const card = 'rounded-2xl border border-border bg-card p-5 shadow-sm';

function dateLabel(value: string | null) {
  if (!value) return 'Not provided';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(date);
}
function readable(value: string) { return value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()); }

export default function MyProfilePage() {
  const [state, setState] = useState<LoadState>('loading');
  const [identity, setIdentity] = useState<ProfileIdentity | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/me', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(async (response) => {
        if (response.status === 401 || response.status === 403 || response.status === 404) {
          if (active) setState('empty');
          return null;
        }
        if (!response.ok) throw new Error('Profile could not be loaded.');
        return response.json() as Promise<ProfileIdentity>;
      })
      .then((result) => {
        if (!active || !result) return;
        if (!result.employee?.employeeId || !result.employee.name) {
          setState('empty');
          return;
        }
        setIdentity(result);
        setState('ready');
      })
      .catch(() => { if (active) setState('error'); });
    return () => { active = false; };
  }, []);

  if (state === 'loading') return <p role="status" className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Loading your profile…</p>;
  if (state === 'empty') return <section className={card}><h1 className="text-lg font-semibold">Employee profile unavailable</h1><p className="mt-2 text-sm text-muted-foreground">A current employee profile is not available for this signed-in account. Contact HR if you believe this is incorrect.</p></section>;
  if (state === 'error' || !identity) return <section role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-5 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-100"><h1 className="font-semibold">Profile could not be loaded</h1><p className="mt-1">Refresh the page and try again. If this continues, contact HR.</p></section>;

  const { employee } = identity;
  const canViewAssignedRoles = identity.capabilities['rbac.view']?.includes('ORG') === true;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="My Profile" subtitle="Your employee record and account status." icon={UserRound} />

      <section className="flex flex-wrap items-start justify-between gap-4 rounded-2xl bg-gradient-to-r from-violet-700 via-purple-600 to-blue-600 p-5 text-white shadow-lg shadow-violet-700/15 sm:p-6">
        <div className="flex min-w-0 items-center gap-4">
          <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-white/30 bg-white/15"><UserRound className="h-7 w-7" /></div>
          <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-violet-100">Employee profile</p><h2 className="mt-1 truncate text-xl font-black">{employee.name}</h2><p className="mt-1 text-xs text-violet-100">Employee ID {employee.employeeId}</p></div>
        </div>
        <StatusBadge label={readable(employee.status)} variant={employee.status === 'ACTIVE' ? 'success' : employee.status === 'INACTIVE' ? 'danger' : 'warning'} />
      </section>

      <section className={card} aria-labelledby="employment-details-heading">
        <h2 id="employment-details-heading" className="text-sm font-bold">Employment details</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <ProfileField label="Designation" value={employee.designation || 'Not provided'} />
          <ProfileField label="Department" value={identity.employee.departmentName ?? 'Unassigned'} />
          <ProfileField label="Reporting manager" value={employee.reportingManagerName ?? 'Not assigned'} />
          <ProfileField label="Joining date" value={dateLabel(employee.joiningDate)} />
          <ProfileField label="Employment tenure" value={formatEmployeeTenure(employee.joiningDate)} />
          <ProfileField label="Employment status" value={readable(employee.status)} />
        </div>
      </section>

      <section className={card} aria-labelledby="contact-details-heading">
        <h2 id="contact-details-heading" className="text-sm font-bold">Contact information</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <ProfileField icon={Mail} label="Work email" value={employee.email ?? 'Not provided'} />
          <ProfileField icon={Phone} label="Phone" value={employee.phone ?? 'Not provided'} />
        </div>
      </section>

      <section className={card} aria-labelledby="account-status-heading">
        <h2 id="account-status-heading" className="text-sm font-bold">Identity and account</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <ProfileField icon={ShieldCheck} label="Identity verification" value={employee.identityVerified ? 'Verified' : 'Not verified'} />
          <ProfileField icon={UserRound} label="Employee account link" value={employee.accountLinked ? 'Linked' : 'Not linked'} />
        </div>
      </section>

      {canViewAssignedRoles && <section className={card} aria-labelledby="assigned-roles-heading"><div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" /><h2 id="assigned-roles-heading" className="text-sm font-bold">Assigned roles</h2></div>{identity.roles.length ? <ul className="mt-3 flex flex-wrap gap-2">{identity.roles.map((role) => <li key={role} className="rounded-lg border border-border bg-muted/50 px-3 py-1.5 text-xs font-medium">{readable(role)}</li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No active roles are assigned.</p>}</section>}

      <aside className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
        <div className="flex items-start gap-2"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0" /><div><h2 className="font-semibold">Need a profile correction?</h2><p className="mt-1 text-xs leading-5">Employee ID, work email, department, designation, employment status, reporting structure, roles, and identity verification are managed by authorized staff. Contact HR to request a change. This page does not edit your employee record.</p></div></div>
      </aside>
    </div>
  );
}

function ProfileField({ label, value, icon: Icon }: { label: string; value: string; icon?: typeof Mail }) {
  return <div className="min-w-0 rounded-xl border border-border bg-muted/20 p-3"><p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{Icon && <Icon className="h-3.5 w-3.5" />}{label}</p><p className="mt-1.5 break-words text-sm font-medium text-foreground">{value}</p></div>;
}