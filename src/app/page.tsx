'use client';

import dynamic from 'next/dynamic';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import PermissionScopedPreview from '@/components/permissions/PermissionScopedPreview';
import { MODULES, canViewModule, usePermissionStore } from '@/lib/permissions';

const FounderDashboard = dynamic(
  () => import('@/modules/founder-dashboard/FounderDashboard'),
  { ssr: false }
);

const AdminDashboard = dynamic(
  () => import('@/components/admin/AdminDashboard'),
  { ssr: false }
);

export default function MasterDashboardPage() {
  const { currentEmployee, currentRole } = useApp();
  const { store, ready, error } = usePermissionStore();
  const isAdmin = currentEmployee.id === 'ADMIN-001';

  if (isAdmin) {
    return <AdminDashboard />;
  }
  if (currentRole === 'CHAIRPERSON') {
    return <FounderDashboard />;
  }

  const permission = store.permissions[currentEmployee.id];
  const authorizedModules =
    ready && permission?.status === 'Active'
      ? MODULES.filter((module) => canViewModule(permission, module))
      : [];

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary">
            Employee Workspace
          </p>
          <h1 className="mt-1 text-2xl font-bold text-foreground">
            Welcome, {currentEmployee.name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {currentEmployee.designation} · {currentEmployee.department}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {permission?.verticals.length ? (
            permission.verticals.map((vertical) => (
              <span
                key={vertical}
                className="rounded-lg border border-primary/25 bg-accent px-2.5 py-1 text-[11px] font-bold text-accent-foreground"
              >
                {vertical}
              </span>
            ))
          ) : (
            <span className="rounded-lg border border-border bg-muted px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
              No Verticals Assigned
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
            {permission?.roleTemplate ?? 'Custom Role'} (Managed by Admin)
          </span>
        </div>
      </header>

      {ready && error && (
        <p
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          Saved permission data could not be read: {error}
        </p>
      )}

      {authorizedModules.length ? (
        <PermissionScopedPreview
          modules={authorizedModules}
          permission={permission}
          title="My Authorized Modules"
          description="You see only the modules, company verticals, features, and action permissions granted by Administrator."
        />
      ) : (
        <section className="rounded-2xl border border-border bg-card p-5">
          <div className="rounded-xl border border-dashed border-border px-5 py-12 text-center">
            <LockKeyhole className="mx-auto h-7 w-7 text-muted-foreground" />
            <h2 className="mt-3 text-base font-bold text-foreground">
              {permission?.status === 'Revoked'
                ? 'Your workspace access has been revoked'
                : 'No modules are currently assigned'}
            </h2>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
              {permission?.status === 'Revoked'
                ? 'Administrator revoked access for your account. Contact Administrator to restore permissions.'
                : 'Your account is pending permission assignment from Administrator. Assigned modules will appear here automatically once saved.'}
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
