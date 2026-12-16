export const SALES_WORKSPACE_ROOT = '/sales';
export function isSalesRoute(pathname: string): boolean {
  return pathname === SALES_WORKSPACE_ROOT || pathname.startsWith(`${SALES_WORKSPACE_ROOT}/`);
}

export const SALES_NAVIGATION = [
  { label: 'Overview', href: '/sales' },
  { label: 'Leads', href: '/sales/leads' },
  { label: 'Pipeline', href: '/sales/pipeline' },
  { label: 'Clients & Companies', href: '/sales/accounts' },
  { label: 'Follow-ups & Meetings', href: '/sales/activities' },
  { label: 'Proposals & Quotations', href: '/sales/proposals' },
  { label: 'Deal Closure & Handover', href: '/sales/handover' },
  { label: 'Targets & Performance', href: '/sales/targets' },
  { label: 'Analytics', href: '/sales/analytics' },
  { label: 'Acceptance Review', href: '/sales/acceptance' },
  { label: 'My Tasks', href: '/employee/workspace/tasks' },
  { label: 'My Profile', href: '/employee/workspace/profile' },
  { label: 'Attendance', href: '/employee/workspace/attendance' },
  { label: 'Leave', href: '/employee/workspace/leave' },
  { label: 'Work Reports', href: '/employee/workspace/reports' },
  { label: 'Meetings', href: '/employee/workspace/meetings' },
  { label: 'Notifications', href: '/employee/workspace/notifications' },
] as const;
