export type EmployeeDirectoryRow = {
  id: string;
  employeeId: string;
  name: string;
  email?: string;
  designation: string;
  status: string;
  joiningDate?: string;
  department: { id: string; name: string } | null;
  reportingManager: { id: string; name: string; designation: string } | null;
};

export type DirectoryFilters = { query: string; departmentId: string; designation: string; status: string };
export type DirectorySortKey = 'name' | 'department' | 'designation' | 'joiningDate' | 'status';

export function filterDirectory(rows: EmployeeDirectoryRow[], filters: DirectoryFilters): EmployeeDirectoryRow[] {
  const query = filters.query.trim().toLocaleLowerCase();
  return rows.filter((row) => (!query || [row.name, row.email, row.employeeId, row.designation, row.department?.name, row.reportingManager?.name]
    .some((value) => value?.toLocaleLowerCase().includes(query)))
    && (filters.departmentId === 'ALL' || row.department?.id === filters.departmentId)
    && (filters.designation === 'ALL' || row.designation === filters.designation)
    && (filters.status === 'ALL' || row.status === filters.status));
}

export function sortDirectory(rows: EmployeeDirectoryRow[], key: DirectorySortKey, direction: 'asc' | 'desc'): EmployeeDirectoryRow[] {
  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const value = (row: EmployeeDirectoryRow) => key === 'department' ? row.department?.name ?? '' : key === 'joiningDate' ? row.joiningDate ?? '' : row[key];
  const directionValue = direction === 'asc' ? 1 : -1;
  return rows.map((row, index) => ({ row, index })).sort((a, b) =>
    collator.compare(value(a.row), value(b.row)) * directionValue || a.index - b.index).map(({ row }) => row);
}

export function paginateDirectory(rows: EmployeeDirectoryRow[], requestedPage: number, pageSize: number) {
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(pageCount, Math.max(1, Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1));
  return { items: rows.slice((page - 1) * pageSize, page * pageSize), page, pageCount };
}

export const EMPLOYEE_DIRECTORY_CHANGED_EVENT = 'awfishub:employee-directory-changed';
