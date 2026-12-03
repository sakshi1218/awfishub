import Link from 'next/link';
import { ChevronRight, ShieldCheck } from 'lucide-react';
import {
  ACTIONS,
  EmployeePermission,
  MODULE_ROUTES,
  PermissionModule,
  canViewModule,
} from '@/lib/permissions';

interface PermissionScopedPreviewProps {
  modules: PermissionModule[];
  permission?: EmployeePermission;
  title?: string;
  description?: string;
}

export default function PermissionScopedPreview({
  modules,
  permission,
  title = 'Authorized modules',
  description = 'Only modules, features, and actions assigned to your account are shown here.',
}: PermissionScopedPreviewProps) {
  const visibleModules = modules.filter((module) => canViewModule(permission, module));

  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary">
            Assigned Access
          </p>
          <h2 className="mt-1 text-lg font-bold text-foreground">{title}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
        </div>
        <span className="rounded-lg bg-accent px-2.5 py-1 text-[11px] font-bold text-accent-foreground">
          {visibleModules.length} {visibleModules.length === 1 ? 'module' : 'modules'} enabled
        </span>
      </header>
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
        {visibleModules.map((module) => {
          const features = (permission?.features[module] ?? []).filter(
            (feature) => feature.enabled && ACTIONS.some((action) => feature.actions[action])
          );
          return (
            <article
              key={module}
              className="flex flex-col justify-between rounded-xl border border-border bg-background/60 p-4 transition hover:border-primary/40"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
                    <h3 className="truncate text-sm font-bold text-foreground">{module}</h3>
                  </div>
                  <Link
                    href={MODULE_ROUTES[module]}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-[11px] font-bold text-accent-foreground transition hover:bg-primary hover:text-primary-foreground"
                  >
                    Open
                    <ChevronRight className="h-3 w-3" />
                  </Link>
                </div>
                <div className="mt-3 space-y-2 border-t border-border pt-3">
                  {features.length ? (
                    features.map((feature) => (
                      <div key={feature.id} className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-foreground">{feature.name}</p>
                        <p className="shrink-0 text-right text-[10px] font-semibold capitalize text-primary">
                          {ACTIONS.filter((action) => feature.actions[action]).join(', ')}
                        </p>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-muted-foreground">No feature actions assigned.</p>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
