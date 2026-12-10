export type AdminEmployeeRecord = { id: string; employeeId: string; name: string; designation: string; status: string; department: { id: string; name?: string } | null };

export function calculateAdminEmployeeMetrics(rows: { status: string; department: { id: string } | null }[]) {
  const distribution = new Map<string, number>();
  rows.forEach((row) => { const status = row.status || 'Unknown'; distribution.set(status, (distribution.get(status) ?? 0) + 1); });
  return {
    total: rows.length,
    active: rows.filter((row) => row.status.toUpperCase() === 'ACTIVE').length,
    inactive: rows.filter((row) => row.status.toUpperCase() === 'INACTIVE').length,
    departments: new Set(rows.flatMap((row) => row.department ? [row.department.id] : [])).size,
    distribution: Array.from(distribution.entries()),
  };
}

export function filterSortAdminEmployees<T extends AdminEmployeeRecord>(rows: T[], options: { query?: string; department?: string; status?: string; sortBy?: 'name' | 'employeeId'; direction?: 'asc' | 'desc' }) {
  const q = (options.query ?? '').trim().toLocaleLowerCase();
  return rows.filter((e) => (!q || [e.name, e.employeeId, e.designation].some((v) => v.toLocaleLowerCase().includes(q))) &&
    (!options.department || options.department === 'all' || e.department?.id === options.department) &&
    (!options.status || options.status === 'all' || e.status === options.status))
    .sort((a, b) => a[options.sortBy ?? 'name'].localeCompare(b[options.sortBy ?? 'name'], undefined, { sensitivity: 'base' }) * (options.direction === 'desc' ? -1 : 1));
}

export function paginateAdminEmployees<T>(rows: T[], page: number, pageSize: number) {
  return { rows: rows.slice((page - 1) * pageSize, page * pageSize), pageCount: Math.max(1, Math.ceil(rows.length / pageSize)) };
}
