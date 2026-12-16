export const COUNSELOR_WORKSPACE_ROOT = '/counselor/workspace';

export type CounselorWorkspaceItem =
  | { kind: 'route'; label: string; href: string; section: 'overview' | 'admissions' | 'performance' | 'personal' }
  | { kind: 'future'; label: string; section: 'admissions' | 'performance'; batch: 'Batch 2' };

export function isCounselorRoute(pathname: string): boolean {
  return pathname === COUNSELOR_WORKSPACE_ROOT || pathname.startsWith(`${COUNSELOR_WORKSPACE_ROOT}/`);
}

export const COUNSELOR_WORKSPACE_NAVIGATION: readonly CounselorWorkspaceItem[] = [
  { kind: 'route', label: 'Dashboard', href: COUNSELOR_WORKSPACE_ROOT, section: 'overview' },
  { kind: 'route', label: 'My Inquiries', href: `${COUNSELOR_WORKSPACE_ROOT}/inquiries`, section: 'admissions' },
  { kind: 'route', label: 'Counseling Pipeline', href: `${COUNSELOR_WORKSPACE_ROOT}/pipeline`, section: 'admissions' },
  { kind: 'route', label: 'Counseling Sessions', href: `${COUNSELOR_WORKSPACE_ROOT}/sessions`, section: 'admissions' },
  { kind: 'route', label: 'Follow-ups', href: `${COUNSELOR_WORKSPACE_ROOT}/follow-ups`, section: 'admissions' },
  { kind: 'route', label: 'Admissions', href: `${COUNSELOR_WORKSPACE_ROOT}/admissions`, section: 'admissions' },
  { kind: 'future', label: 'Course Catalogue', section: 'admissions', batch: 'Batch 2' },
  { kind: 'route', label: 'Reports & Analytics', href: `${COUNSELOR_WORKSPACE_ROOT}/reports`, section: 'performance' },
  { kind: 'route', label: 'My Tasks', href: `${COUNSELOR_WORKSPACE_ROOT}/tasks`, section: 'personal' },
  { kind: 'route', label: 'Attendance', href: `${COUNSELOR_WORKSPACE_ROOT}/attendance`, section: 'personal' },
  { kind: 'route', label: 'Leave', href: `${COUNSELOR_WORKSPACE_ROOT}/leave`, section: 'personal' },
  { kind: 'route', label: 'Work Reports', href: `${COUNSELOR_WORKSPACE_ROOT}/work-reports`, section: 'personal' },
  { kind: 'route', label: 'Notifications', href: `${COUNSELOR_WORKSPACE_ROOT}/notifications`, section: 'personal' },
  { kind: 'route', label: 'My Profile', href: `${COUNSELOR_WORKSPACE_ROOT}/my-profile`, section: 'personal' },
];

export function isCounselorWorkspaceNavActive(pathname: string, href: string): boolean {
  return href === COUNSELOR_WORKSPACE_ROOT
    ? pathname === COUNSELOR_WORKSPACE_ROOT
    : pathname === href || pathname.startsWith(`${href}/`);
}
