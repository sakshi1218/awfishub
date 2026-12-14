'use client';

import { useAuth } from '@/context/AuthContext';
import { useDashboardPresentation } from '@/context/useDashboardPresentation';
import { resolveAdminWorkspaceAccess } from '@/lib/admin-workspace-access';
import dynamic from 'next/dynamic';
import DashboardAccessState from '@/components/dashboard/DashboardAccessState';
import AdminWorkspaceOverview from './AdminWorkspaceOverview';
import AdminUserDirectory from './AdminUserDirectory';
import { usePathname } from 'next/navigation';
import AdminRoleCatalogue from './AdminRoleCatalogue';
import AdminAuditHistory from './AdminAuditHistory';
import AdminDepartmentCatalogue from './AdminDepartmentCatalogue';

const LegacyAdminDashboard = dynamic(() => import('./AdminDashboard'), { ssr: false });

export default function AdminWorkspaceRoute() {
  const pathname = usePathname();
  const auth = useAuth();
  const presentation = useDashboardPresentation();
  const access = resolveAdminWorkspaceAccess(
    auth.status,
    auth.identity,
    presentation.mode,
    presentation.adminConsole,
  );

  if (access.kind === 'operational') return pathname === '/admin/departments' ? <AdminDepartmentCatalogue /> : pathname === '/admin/users' ? <AdminUserDirectory /> : pathname === '/admin/roles' ? <AdminRoleCatalogue /> : pathname === '/admin/audit' ? <AdminAuditHistory /> : <AdminWorkspaceOverview />;
  if (access.kind === 'demo-preview') return <LegacyAdminDashboard />;

  return (
    <DashboardAccessState
      kind={access.kind}
      roles={access.kind === 'unsupported' ? access.roles : undefined}
      onRetry={() => void auth.refresh()}
    />
  );
}
