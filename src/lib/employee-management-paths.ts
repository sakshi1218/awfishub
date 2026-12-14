export function employeeManagementBase(pathname: string | null | undefined): string {
  return pathname === '/hr/workspace/employees' || pathname?.startsWith('/hr/workspace/employees/')
    ? '/hr/workspace/employees'
    : '/employees';
}

export function isHrWorkspacePath(pathname: string | null | undefined): boolean {
  return pathname === '/hr/workspace' || pathname?.startsWith('/hr/workspace/') === true;
}
