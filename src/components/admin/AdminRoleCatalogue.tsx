'use client';

import { useEffect, useMemo, useState } from 'react';
import { filterAdminRolePermissions, groupAdminPermissionsByNamespace, searchAdminRoles, summarizeAdminRolePermissions } from '@/lib/admin-rbac-utils';

type Role = { id: string; code: string; name: string; description: string | null; isActive: boolean; isProtected: boolean; systemAssignOnly: boolean; permissions: { code: string; scope: string }[] };

export default function AdminRoleCatalogue() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'denied' | 'failed' | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [permissionQuery, setPermissionQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState('all');
  useEffect(() => {
    let active = true;
    fetch('/api/rbac/roles', { cache: 'no-store' }).then(async (r) => {
      if (r.status === 401 || r.status === 403) {
        if (active) setError('denied');
        return;
      }
      if (!r.ok) throw new Error();
      const body = await r.json();
      if (!Array.isArray(body.roles)) throw new Error();
      if (active) setRoles(body.roles);
    }).catch(() => { if (active) setError('failed'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const filtered = useMemo(() => {
    return searchAdminRoles(roles, query);
  }, [roles, query]);
  const selected = roles.find((role) => role.id === selectedId) ?? null;
  const summary = selected ? summarizeAdminRolePermissions(selected.permissions) : { permissionCount: 0, scopes: [] as string[], scopeCount: 0 };
  const scopes = summary.scopes;
  const detailPermissions = selected ? filterAdminRolePermissions(selected.permissions, permissionQuery, scopeFilter) : [];
  const permissionGroups = groupAdminPermissionsByNamespace(detailPermissions);
  const fieldClass = 'mt-1.5 block min-h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';
  const buttonClass = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

  return (
    <section className="mx-auto w-full min-w-0 max-w-6xl space-y-5" aria-labelledby="role-catalogue-title">
      <header className="space-y-1">
        <h1 id="role-catalogue-title" className="text-2xl font-semibold tracking-tight text-foreground">Roles &amp; Access</h1>
        <p className="text-sm leading-6 text-muted-foreground">Inspect role definitions, permission scopes and assignment restrictions. Read-only catalogue from the authorized RBAC service.</p>
      </header>

      {!loading && !error && roles.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            { label: 'Returned roles', value: roles.length },
            { label: 'Active roles', value: roles.filter((role) => role.isActive).length },
            { label: 'Protected or system-assigned', value: roles.filter((role) => role.isProtected || role.systemAssignOnly).length },
          ].map(({ label, value }, index) => (
            <div key={label} className={`min-w-0 rounded-lg border border-border bg-card p-3 sm:p-4 ${index === 2 ? 'col-span-2 sm:col-span-1' : ''}`}>
              <p className="text-sm leading-5 text-muted-foreground">{label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{value}</p>
            </div>
          ))}
        </div>
      )}

      <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
        {!loading && !error && roles.length > 0 && (
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border p-4 sm:p-5">
            <label className="block min-w-0 flex-1 text-sm font-medium sm:max-w-sm">
              Search roles
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} className={fieldClass} placeholder="Role name or code" />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <p aria-live="polite" className="text-sm tabular-nums text-muted-foreground">{filtered.length} of {roles.length} returned roles</p>
              {query && <button type="button" className={buttonClass} onClick={() => setQuery('')}>Clear search</button>}
            </div>
          </div>
        )}

        {loading ? (
          <p role="status" className="p-6 text-sm text-muted-foreground">Loading role catalogue…</p>
        ) : error === 'denied' ? (
          <p role="alert" className="p-6 text-sm text-destructive">Your session is not authorized to view the role catalogue. Sign in with an authorized account.</p>
        ) : error ? (
          <p role="alert" className="p-6 text-sm text-destructive">The role catalogue could not be loaded. Please try again.</p>
        ) : roles.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">No roles are available in the authorized catalogue.</p>
        ) : filtered.length === 0 ? (
          <p role="status" className="p-6 text-sm text-muted-foreground">No roles match your search.</p>
        ) : (
          <ul className="divide-y divide-border">
            {filtered.map((r) => {
              const expanded = selectedId === r.id;
              const detailsId = `admin-role-details-${r.id}`;
              return (
                <li key={r.id} className="min-w-0 p-4 sm:p-5">
                  <div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-5">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <h2 className="min-w-0 break-words text-base font-semibold text-foreground">{r.name}</h2>
                        <code className="min-w-0 break-all text-xs text-muted-foreground">{r.code}</code>
                      </div>
                      {r.description && <p className="break-words text-sm leading-5 text-muted-foreground">{r.description}</p>}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${r.isActive ? 'bg-primary' : 'bg-muted-foreground'}`} />
                          {r.isActive ? 'Active' : 'Inactive'}
                        </span>
                        {r.isProtected && <span className="rounded-md border border-border bg-muted/50 px-2 py-1 font-medium text-foreground">Protected</span>}
                        {r.systemAssignOnly && <span className="rounded-md border border-border bg-muted/50 px-2 py-1 font-medium text-foreground">System-assigned</span>}
                        <span className="tabular-nums text-muted-foreground">{r.permissions.length} {r.permissions.length === 1 ? 'permission' : 'permissions'}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-controls={detailsId}
                      aria-label={`${expanded ? 'Hide Details' : 'View Details'} for ${r.name}`}
                      onClick={() => { setSelectedId(expanded ? null : r.id); setPermissionQuery(''); setScopeFilter('all'); }}
                      className={`${buttonClass} w-full md:w-36`}
                    >
                      {expanded ? 'Hide Details' : 'View Details'}
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 shrink-0 ${expanded ? 'rotate-180' : ''}`}><path d="m6 9 6 6 6-6" /></svg>
                    </button>
                  </div>

                  <div id={detailsId} hidden={!expanded}>
                    {expanded && selected && (
                      <section aria-label={`${r.name} role details`} className="mt-4 min-w-0 space-y-4 rounded-lg border border-border bg-muted/20 p-3 sm:p-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h3 className="text-sm font-semibold text-foreground">Role details</h3>
                          <p className="text-xs text-muted-foreground">Read only</p>
                        </div>
                        <dl className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                          {[
                            ['Name', r.name], ['Code', r.code], ['Status', r.isActive ? 'Active' : 'Inactive'],
                            ['Protected', r.isProtected ? 'Yes' : 'No'], ['System-assigned', r.systemAssignOnly ? 'Yes' : 'No'],
                          ].map(([label, value]) => (
                            <div key={label} className="min-w-0">
                              <dt className="text-xs text-muted-foreground">{label}</dt>
                              <dd className="mt-0.5 break-words font-medium text-foreground">{value}</dd>
                            </div>
                          ))}
                          {r.description && <div className="min-w-0 sm:col-span-2 lg:col-span-3"><dt className="text-xs text-muted-foreground">Description</dt><dd className="mt-0.5 break-words text-foreground">{r.description}</dd></div>}
                        </dl>
                        {(r.isProtected || r.systemAssignOnly) && (
                          <div className="space-y-1 rounded-md border border-border bg-card p-3 text-sm leading-5">
                            <p className="font-medium text-foreground">Assignment restrictions</p>
                            {r.isProtected && <p className="text-muted-foreground">Protected-role changes follow owner-controlled procedures.</p>}
                            {r.systemAssignOnly && <p className="text-muted-foreground">This role is assigned or revoked only through the owner-run system procedure with recorded Founder approval.</p>}
                          </div>
                        )}

                        <div className="space-y-3 border-t border-border pt-4">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h3 className="text-sm font-semibold text-foreground">Permissions</h3>
                            <p className="text-xs tabular-nums text-muted-foreground">{summary.permissionCount} permissions across {summary.scopeCount} scopes</p>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="block min-w-0 text-sm font-medium">Search permissions
                              <input type="search" value={permissionQuery} onChange={(e) => setPermissionQuery(e.target.value)} className={fieldClass} placeholder="Permission code" />
                            </label>
                            <label className="block min-w-0 text-sm font-medium">Authorization scope
                              <select value={scopeFilter} onChange={(e) => setScopeFilter(e.target.value)} className={fieldClass}>
                                <option value="all">All scopes</option>
                                {scopes.map((scope) => <option key={scope} value={scope}>{scope}</option>)}
                              </select>
                            </label>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p aria-live="polite" className="text-sm tabular-nums text-muted-foreground">{detailPermissions.length} of {summary.permissionCount} permissions</p>
                            {(permissionQuery || scopeFilter !== 'all') && <button type="button" className={buttonClass} onClick={() => { setPermissionQuery(''); setScopeFilter('all'); }}>Clear filters</button>}
                          </div>
                          {summary.permissionCount === 0 ? (
                            <p role="status" className="rounded-md border border-border bg-card p-3 text-sm text-muted-foreground">No permission entries were returned for this role.</p>
                          ) : detailPermissions.length === 0 ? (
                            <p role="status" className="rounded-md border border-border bg-card p-3 text-sm text-muted-foreground">No permissions match these filters.</p>
                          ) : (
                            <div className="space-y-3">
                              {permissionGroups.map(([group, entries]) => (
                                <div key={group} className="min-w-0 overflow-hidden rounded-md border border-border bg-card">
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2">
                                    <h4 className="min-w-0 break-words text-sm font-semibold text-foreground">{group}</h4>
                                    <span className="text-xs tabular-nums text-muted-foreground">{entries.length}</span>
                                  </div>
                                  <ul className="divide-y divide-border">
                                    {entries.map((p, i) => (
                                      <li key={p.code + p.scope + i} className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm">
                                        <code className="min-w-0 break-all text-foreground">{p.code}</code>
                                        <span className="max-w-full break-all rounded border border-border bg-muted/40 px-2 py-0.5 text-xs text-foreground" aria-label={`Scope: ${p.scope}`}>{p.scope}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </section>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
