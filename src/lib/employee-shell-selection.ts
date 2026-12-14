export const EMPLOYEE_WORKSPACE_ROOT = '/employee/workspace';

/** Presentation selection only. EmployeeWorkspaceLayout still verifies the authenticated identity. */
export function isEmployeeWorkspacePath(pathname: string): boolean {
  return pathname === EMPLOYEE_WORKSPACE_ROOT || pathname.startsWith(`${EMPLOYEE_WORKSPACE_ROOT}/`);
}

export const EMPLOYEE_WORKSPACE_NAVIGATION = [
  { label: 'Dashboard', href: EMPLOYEE_WORKSPACE_ROOT },
  { label: 'My Profile', href: `${EMPLOYEE_WORKSPACE_ROOT}/profile` },
  { label: 'Attendance', href: `${EMPLOYEE_WORKSPACE_ROOT}/attendance` },
  { label: 'Leave Management', href: `${EMPLOYEE_WORKSPACE_ROOT}/leave` },
  { label: 'Daily Work Reports', href: `${EMPLOYEE_WORKSPACE_ROOT}/reports` },
  { label: 'My Tasks', href: `${EMPLOYEE_WORKSPACE_ROOT}/tasks` },
  { label: 'Meetings', href: `${EMPLOYEE_WORKSPACE_ROOT}/meetings` },
  { label: 'Notifications', href: `${EMPLOYEE_WORKSPACE_ROOT}/notifications` },
] as const;

export function isEmployeeWorkspaceNavActive(pathname: string, href: string): boolean {
  return href === EMPLOYEE_WORKSPACE_ROOT
    ? pathname === EMPLOYEE_WORKSPACE_ROOT
    : pathname === href || pathname.startsWith(`${href}/`);
}
