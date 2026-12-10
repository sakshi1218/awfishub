'use client';

import { useEffect, useState } from 'react';
import { buildAdminAuditQuery, hasNextAdminAuditPage, hasPreviousAdminAuditPage, searchAdminAuditPage, summarizeAdminAuditEntry } from '@/lib/admin-audit-utils';
import type { AdminAuditEntry } from '@/lib/admin-audit-utils';

type Entry = AdminAuditEntry;
type AuditResponse = { entries: Entry[]; page: number; pageSize: number; total: number };
const actions = ['RBAC_ROLE_ASSIGN','RBAC_ROLE_REVOKE','RBAC_DEPARTMENT_GRANT','RBAC_DEPARTMENT_REVOKE','RBAC_SYSTEM_ASSIGN','RBAC_SYSTEM_REVOKE','EMPLOYEE_IDENTITY_VERIFY'];

// Presentation labels only: the original action codes remain the API filter values.
const actionLabels: Record<string, string> = {
  RBAC_ROLE_ASSIGN: 'Role assigned',
  RBAC_ROLE_REVOKE: 'Role revoked',
  RBAC_DEPARTMENT_GRANT: 'Department access granted',
  RBAC_DEPARTMENT_REVOKE: 'Department access revoked',
  RBAC_SYSTEM_ASSIGN: 'System role assigned',
  RBAC_SYSTEM_REVOKE: 'System role revoked',
  EMPLOYEE_IDENTITY_VERIFY: 'Employee identity verified',
};

const actionLabel = (code: string) => actionLabels[code] ?? code;

function formatAuditSummary(value: ReturnType<typeof summarizeAdminAuditEntry>): string {
  const summary = value == null ? '' : String(value);
  // Format JSON only when the existing helper actually returns JSON text.
  // Preserve all other summaries verbatim, without inferring missing fields.
  if (!/^[\s]*[\[{]/.test(summary)) return summary;
  try {
    return JSON.stringify(JSON.parse(summary), null, 2) ?? summary;
  } catch {
    return summary;
  }
}

const controlClass = 'mt-1.5 block h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const buttonClass = 'inline-flex min-h-10 items-center justify-center rounded-md border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';

export default function AdminAuditHistory() {
  const [action, setAction] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<AuditResponse | null>(null);
  const [state, setState] = useState<'loading'|'ready'|'denied'|'error'>('loading');
  useEffect(() => {
    const controller = new AbortController();
    setState('loading'); setResult(null);
    const params = buildAdminAuditQuery(page, 25, action);
    fetch(`/api/rbac/audit?${params}`, { cache: 'no-store', signal: controller.signal })
      .then(async (r) => { if (r.status === 401 || r.status === 403) { setState('denied'); return null; } if (!r.ok) throw new Error(); return r.json(); })
      .then((data) => { if (data) { setResult(data); setState('ready'); } })
      .catch((e: unknown) => { if (e instanceof Error && e.name !== 'AbortError') setState('error'); });
    return () => controller.abort();
  }, [page, action]);
  const entries = searchAdminAuditPage(result?.entries ?? [], search);
  const pageCount = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  const isSearching = search.trim().length > 0;

  return (
    <section className="mx-auto max-w-6xl min-w-0 space-y-5" aria-labelledby="audit-title">
      <header className="space-y-1">
        <h1 id="audit-title" className="text-2xl font-semibold tracking-tight text-foreground">Audit History</h1>
        <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
          Review recorded role, permission and identity changes returned by the authorized RBAC service.
          This is not a complete system security-event feed.
        </p>
      </header>

      {state === 'ready' && result && (
        <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 sm:grid-cols-3" aria-label="Audit record summary">
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="text-sm font-medium text-muted-foreground">Records for selected action</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{result.total}</p>
            <p className="mt-1 text-xs text-muted-foreground">Server-reported total</p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="text-sm font-medium text-muted-foreground">Records on this page</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{result.entries.length}</p>
            <p className="mt-1 text-xs text-muted-foreground">Before current-page search</p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4 min-[480px]:col-span-2 sm:col-span-1">
            <p className="text-sm font-medium text-muted-foreground">Visible records</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{entries.length}</p>
            <p className="mt-1 text-xs text-muted-foreground">After current-page search</p>
          </div>
        </div>
      )}

      <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
        <div className="space-y-4 border-b border-border p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-foreground">Recorded activity</h2>
            <button
              type="button"
              className={buttonClass}
              disabled={!search && !action}
              onClick={() => { setSearch(''); setAction(''); setPage(1); }}
            >
              Clear filters
            </button>
          </div>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-sm font-medium text-foreground">
              Search this page
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={controlClass}
                placeholder="Search loaded audit records"
                aria-describedby="audit-search-scope"
              />
            </label>
            <label className="min-w-0 text-sm font-medium text-foreground">
              Action
              <select
                value={action}
                onChange={(e) => { setAction(e.target.value); setPage(1); }}
                className={controlClass}
              >
                <option value="">All RBAC actions</option>
                {actions.map((a) => <option key={a} value={a}>{actionLabel(a)}</option>)}
              </select>
            </label>
          </div>
          <p id="audit-search-scope" className="text-xs leading-5 text-muted-foreground">
            Search applies only to the currently loaded page. The action filter applies to the server results across pages.
          </p>
        </div>

        {state === 'loading' ? (
          <p role="status" className="p-6 text-sm text-muted-foreground">Loading audit records…</p>
        ) : state === 'denied' ? (
          <div role="alert" className="space-y-1 p-6">
            <p className="font-medium text-destructive">Access denied</p>
            <p className="text-sm text-muted-foreground">Your current session is not authorized to read RBAC audit history.</p>
          </div>
        ) : state === 'error' ? (
          <div role="alert" className="space-y-1 p-6">
            <p className="font-medium text-destructive">Unable to load audit history</p>
            <p className="text-sm text-muted-foreground">The audit service did not return usable records.</p>
          </div>
        ) : !result?.total ? (
          <div className="space-y-1 p-6">
            <p className="font-medium text-foreground">No audit records</p>
            <p className="text-sm text-muted-foreground">{action ? 'No RBAC audit records are available for this action.' : 'No RBAC audit records are available.'}</p>
          </div>
        ) : !entries.length ? (
          <div role="status" className="space-y-1 p-6">
            <p className="font-medium text-foreground">{isSearching ? 'No matching records on this page' : 'No records on this page'}</p>
            <p className="text-sm text-muted-foreground">{isSearching ? 'Try clearing your search or visiting another page.' : 'Use the pagination controls to review other pages.'}</p>
          </div>
        ) : (
          <ul className="divide-y divide-border" aria-label="RBAC audit entries">
            {entries.map((e) => {
              const summary = formatAuditSummary(summarizeAdminAuditEntry(e));
              return (
                <li key={e.id} className="min-w-0 space-y-3 p-4 sm:px-5">
                  <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="min-w-0 space-y-1">
                      <h3 className="break-words text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{actionLabel(e.action)}</h3>
                      <p className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{e.action}</p>
                      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">Entity: <span className="text-foreground">{e.entity || 'Not provided'}</span></p>
                    </div>
                    {e.createdAt && (
                      <time dateTime={e.createdAt} className="shrink-0 text-xs leading-5 text-muted-foreground sm:text-right">
                        {new Date(e.createdAt).toLocaleString()}
                      </time>
                    )}
                  </div>

                  <details className="group min-w-0 rounded-md border border-border bg-muted/20">
                    <summary className="cursor-pointer rounded-md px-3 py-2.5 text-sm font-medium text-foreground hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      View record details
                    </summary>
                    <div className="min-w-0 space-y-3 border-t border-border p-3">
                      <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">
                        <div className="min-w-0">
                          <dt className="text-xs font-medium text-muted-foreground">Entity ID</dt>
                          <dd className="mt-1 select-text font-mono text-xs leading-5 text-foreground [overflow-wrap:anywhere]">{e.entityId || 'Not provided'}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-xs font-medium text-muted-foreground">Actor ID</dt>
                          <dd className="mt-1 select-text font-mono text-xs leading-5 text-foreground [overflow-wrap:anywhere]">{e.userId || 'Not provided'}</dd>
                        </div>
                      </dl>
                      <div className="min-w-0 space-y-1.5">
                        <h4 className="text-xs font-medium text-muted-foreground">Recorded change details</h4>
                        <pre className="min-w-0 select-text whitespace-pre-wrap rounded-md border border-border bg-background p-3 font-mono text-xs leading-5 text-foreground [overflow-wrap:anywhere]">{summary}</pre>
                      </div>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}

        {state === 'ready' && result && result.total > 0 && (
          <footer className="flex flex-col gap-3 border-t border-border p-4 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="space-y-1 text-muted-foreground">
              <p aria-live="polite" className="font-medium text-foreground">Page {result.page} of {pageCount}</p>
              <p className="text-xs">Showing {entries.length} of {result.entries.length} loaded records · {result.total} server results</p>
            </div>
            <nav aria-label="Audit history pagination" className="flex flex-wrap gap-2">
              <button type="button" disabled={!hasPreviousAdminAuditPage(page)} onClick={() => setPage(page - 1)} className={buttonClass}>Previous</button>
              <button type="button" disabled={!hasNextAdminAuditPage(page, result.pageSize, result.total)} onClick={() => setPage(page + 1)} className={buttonClass}>Next</button>
            </nav>
          </footer>
        )}
      </div>
      <p className="text-xs leading-5 text-muted-foreground">Actor and entity identifiers are shown as returned by the service. Names are not supplied by this endpoint.</p>
    </section>
  );
}
