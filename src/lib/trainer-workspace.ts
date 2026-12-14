export const TRAINER_WORKSPACE_ROOT = '/trainer/workspace';

/** RouteShell selection only. TrainerWorkspaceLayout verifies the authenticated identity. */
export function isTrainerRoute(pathname: string): boolean {
  return pathname === '/trainer'
    || pathname === TRAINER_WORKSPACE_ROOT
    || pathname.startsWith(`${TRAINER_WORKSPACE_ROOT}/`);
}

export const TRAINER_WORKSPACE_NAVIGATION = [
  { label: 'Dashboard', href: TRAINER_WORKSPACE_ROOT, section: 'training' },
  { label: 'My Profile', href: `${TRAINER_WORKSPACE_ROOT}/profile`, section: 'training' },
  { label: 'My Batches', href: `${TRAINER_WORKSPACE_ROOT}/batches`, section: 'training' },
  { label: 'Students', href: `${TRAINER_WORKSPACE_ROOT}/students`, section: 'training' },
  { label: 'Training Schedule', href: `${TRAINER_WORKSPACE_ROOT}/schedule`, section: 'training' },
  { label: 'Student Attendance', href: `${TRAINER_WORKSPACE_ROOT}/student-attendance`, section: 'training' },
  { label: 'Course Progress', href: `${TRAINER_WORKSPACE_ROOT}/course-progress`, section: 'training' },
  { label: 'Assessments', href: `${TRAINER_WORKSPACE_ROOT}/assessments`, section: 'training' },
  { label: 'Training Reports', href: `${TRAINER_WORKSPACE_ROOT}/training-reports`, section: 'training' },
  { label: 'My Attendance', href: `${TRAINER_WORKSPACE_ROOT}/attendance`, section: 'personal' },
  { label: 'Leave Management', href: `${TRAINER_WORKSPACE_ROOT}/leave`, section: 'personal' },
  { label: 'Daily Work Reports', href: `${TRAINER_WORKSPACE_ROOT}/reports`, section: 'personal' },
  { label: 'My Tasks', href: `${TRAINER_WORKSPACE_ROOT}/tasks`, section: 'personal' },
  { label: 'Meetings', href: `${TRAINER_WORKSPACE_ROOT}/meetings`, section: 'personal' },
  { label: 'Notifications', href: `${TRAINER_WORKSPACE_ROOT}/notifications`, section: 'personal' },
] as const;

export function isTrainerWorkspaceNavActive(pathname: string, href: string): boolean {
  return href === TRAINER_WORKSPACE_ROOT
    ? pathname === TRAINER_WORKSPACE_ROOT
    : pathname === href || pathname.startsWith(`${href}/`);
}
