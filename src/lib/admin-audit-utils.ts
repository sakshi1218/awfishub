export type AdminAuditEntry = { id: string; action: string; entity?: string | null; entityId?: string | null; userId?: string | null; details?: unknown; createdAt?: string | null };

export function searchAdminAuditPage<T extends AdminAuditEntry>(entries: T[], query: string): T[] {
  const q = query.trim().toLocaleLowerCase();
  return entries.filter((entry) => !q || JSON.stringify(entry).toLocaleLowerCase().includes(q));
}

/** Action filtering is performed by the server endpoint; this constructs its query without client-side scope changes. */
export function buildAdminAuditQuery(page: number, pageSize: number, action: string): URLSearchParams {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (action) params.set('action', action);
  return params;
}

export function hasPreviousAdminAuditPage(page: number): boolean { return page > 1; }
export function hasNextAdminAuditPage(page: number, pageSize: number, total: number): boolean { return page * pageSize < total; }

export function summarizeAdminAuditEntry(entry: AdminAuditEntry): string {
  return entry.details == null ? 'No change details supplied' : typeof entry.details === 'string' ? entry.details : JSON.stringify(entry.details);
}
