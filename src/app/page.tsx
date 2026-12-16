'use client';

import dynamic from 'next/dynamic';
import React from 'react';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { useDashboardPresentation } from '@/context/useDashboardPresentation';
import DashboardAccessState from '@/components/dashboard/DashboardAccessState';
import FounderDashboard from '@/modules/founder-dashboard/FounderDashboard';
import DirectorDashboard from '@/components/dashboard/DirectorDashboard';
import OperationHeadDashboard from '@/components/dashboard/OperationHeadDashboard';
import TeamLeadDashboard from '@/components/dashboard/TeamLeadDashboard';
import FacultyDashboard from '@/components/dashboard/FacultyDashboard';
import StaffDashboard from '@/components/dashboard/StaffDashboard';
import InternDashboard from '@/components/dashboard/InternDashboard';
import DashboardModuleLauncher from '@/components/dashboard/DashboardModuleLauncher';
import AdminWorkspaceOverview from '@/components/admin/AdminWorkspaceOverview';
import HRWorkspaceEntry from '@/components/hr/HRWorkspaceEntry';
import TrainerWorkspaceRedirect from '@/components/trainer/TrainerWorkspaceRedirect';
import EmployeeWorkspaceRedirect from '@/components/employee/EmployeeWorkspaceRedirect';
import CounselorWorkspaceRedirect from '@/components/counselor/CounselorWorkspaceRedirect';
import SalesWorkspaceRedirect from '@/components/sales/SalesWorkspaceRedirect';

const AdminDashboard = dynamic(
  () => import('@/components/admin/AdminDashboard'),
  { ssr: false }
);

// M14: the real /api/me identity chooses the dashboard through verified mappings only. A demo persona is used
// solely while a signed-in user has explicitly opened the demo preview; it is never a fallback.
export default function MasterDashboardPage() {
  const { refresh } = useAuth();
  const { currentRole, currentEmployee } = useApp();
  const { mode, resolution } = useDashboardPresentation();

  if (mode === 'real') {
    if (resolution.kind === 'mapped' && resolution.dashboard === 'FOUNDER') {
      return <FounderDashboard />;
    }
    if (resolution.kind === 'mapped' && resolution.dashboard === 'ADMIN') {
      return <AdminWorkspaceOverview />;
    }
    if (resolution.kind === 'mapped' && resolution.dashboard === 'HR') {
      return <HRWorkspaceEntry />;
    }
    if (resolution.kind === 'mapped' && resolution.dashboard === 'TRAINER') {
      return <TrainerWorkspaceRedirect />;
    }
    if (resolution.kind === 'mapped' && resolution.dashboard === 'COUNSELOR') {
      return <CounselorWorkspaceRedirect />;
    }
    if (resolution.kind === 'mapped' && resolution.dashboard === 'SALES') {
      return <SalesWorkspaceRedirect />;
    }
    if (resolution.kind === 'mapped' && resolution.dashboard === 'EMPLOYEE') {
      return <EmployeeWorkspaceRedirect />;
    }
    if (resolution.kind === 'mapped') {
      return <DashboardAccessState kind="unsupported" roles={[]} />;
    }
    return (
      <DashboardAccessState
        kind={resolution.kind}
        roles={resolution.kind === 'unsupported' ? resolution.roles : undefined}
        onRetry={() => void refresh()}
      />
    );
  }

  // Demo preview (mock data only).
  if (currentEmployee.id === 'ADMIN-001') {
    return <AdminDashboard />;
  }
  if (currentRole === 'CHAIRPERSON') {
    return <FounderDashboard />;
  }

  const renderRoleOverview = () => {
    switch (currentRole) {
      case 'DIRECTOR':
        return <DirectorDashboard />;
      case 'OPERATION_HEAD':
        return <OperationHeadDashboard />;
      case 'TEAM_LEAD':
        return <TeamLeadDashboard />;
      case 'FACULTY':
        return <FacultyDashboard />;
      case 'STAFF':
        return <StaffDashboard />;
      case 'INTERN':
        return <InternDashboard />;
      default:
        return null;
    }
  };

  const roleOverview = renderRoleOverview();
  if (!roleOverview) {
    return <DashboardAccessState kind="unsupported" roles={[currentRole]} />;
  }

  return (
    <div className="space-y-8">
      {roleOverview}
      {currentRole !== 'STAFF' && <DashboardModuleLauncher />}
    </div>
  );
}
