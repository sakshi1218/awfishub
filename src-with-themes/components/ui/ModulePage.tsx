import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRight, CircleDot, Layers3, LayoutGrid } from 'lucide-react';
import { flatNavigation, getNavigationAncestors, getNavigationEntry } from '@/lib/navigation';

interface ModulePageProps {
  pathname: string;
  title?: string;
  description?: string;
  children?: ReactNode;
  hideQuickLinks?: boolean;
}

export default function ModulePage({
  pathname,
  title,
  description,
  children,
  hideQuickLinks = false,
}: ModulePageProps) {
  const entry = getNavigationEntry(pathname);
  const resolvedTitle = title ?? entry?.label ?? pathname.split('/').pop()?.replace(/-/g, ' ') ?? 'Module';
  const resolvedDescription =
    description ??
    entry?.description ??
    'This page establishes the module structure for future workflow development.';
  const ancestors = getNavigationAncestors(pathname);
  const sectionName = entry?.section ?? ancestors[ancestors.length - 1]?.section ?? 'AWfisHub';
  const parentName = entry?.parent;
  const quickLinks = flatNavigation
    .filter((candidate) =>
      candidate.href !== pathname &&
      candidate.section === sectionName &&
      (parentName ? candidate.parent === parentName : !candidate.parent)
    )
    .slice(0, 4);

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-3xl border shadow-sm border-border bg-surface">
        <div className="relative isolate overflow-hidden bg-gradient-to-br px-5 py-6 from-accent/10 via-surface to-info/10 sm:px-7">
          <div className="pointer-events-none absolute -right-10 -top-20 -z-10 h-64 w-64 rounded-full border-[28px] border-accent/20" />
          <div className="pointer-events-none absolute right-28 top-12 -z-10 h-20 w-20 rounded-full border border-dashed border-info/30" />
          <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-2 text-[11px] font-medium text-muted">
            <Link href="/" className="hover:text-accent">
              Home
            </Link>
            <span aria-hidden="true">/</span>
            <span>{sectionName}</span>
            {parentName && (
              <>
                <span aria-hidden="true">/</span>
                <span>{parentName}</span>
              </>
            )}
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="text-text">{resolvedTitle}</span>
          </nav>

          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div className="max-w-3xl">
              <span className="mb-3 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.1em] border-accent/30 bg-surface/70 text-accent">
                <CircleDot className="h-3 w-3" />
                UI structure · Demo preview
              </span>
              <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">
                {resolvedTitle}
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-text">
                {resolvedDescription}
              </p>
            </div>
            <span className="inline-flex w-fit items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-semibold border-border bg-surface/80 text-text">
              <Layers3 className="h-4 w-4 text-accent" />
              Initial module layout
            </span>
          </div>
        </div>

        <div className="grid gap-3 border-t p-4 border-border sm:grid-cols-3 sm:p-5">
          {[
            { label: 'Module structure', value: 'Ready for review', icon: LayoutGrid },
            { label: 'Interaction state', value: 'Prototype only', icon: CircleDot },
            { label: 'Data source', value: 'No live records', icon: Layers3 },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="flex items-center gap-3 rounded-xl p-3 bg-surface-2/60">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg shadow-sm bg-surface text-accent">
                  <Icon className="h-4 w-4" />
                </span>
                <span>
                  <span className="block text-[10px] font-medium text-muted">{item.label}</span>
                  <span className="block text-xs font-semibold text-text">{item.value}</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {children ?? (
        <section className="rounded-2xl border border-dashed p-6 border-border bg-surface sm:p-8">
          <div className="mx-auto max-w-xl text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <LayoutGrid className="h-5 w-5" />
            </span>
            <h2 className="mt-4 text-base font-semibold text-text">
              Module layout is in place
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              Detailed workflows will be added in a later phase. This prototype does not save or process real records.
            </p>
          </div>
        </section>
      )}

      {!hideQuickLinks && quickLinks.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-text">Explore this area</h2>
              <p className="mt-0.5 text-xs text-muted">Related AWfisHub module pages</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {quickLinks.map((quickLink) => (
              <Link
                key={quickLink.href}
                href={quickLink.href ?? '/'}
                className="group rounded-xl border p-4 transition hover:-translate-y-0.5 hover:shadow-md border-border bg-surface hover:border-accent/30"
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-text">{quickLink.label}</span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" />
                </span>
                <span className="mt-2 block text-[11px] leading-5 text-muted">
                  {quickLink.description}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
