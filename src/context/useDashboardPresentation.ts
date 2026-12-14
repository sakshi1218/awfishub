'use client';

// M14: the single place that decides what the dashboard shell presents (dashboard, sidebar variant, landing layout).
//
// - Real mode (default): driven only by the verified identity from AuthContext (/api/me) through the explicit
//   mappings in '@/lib/dashboard-mapping'. Unknown or unmapped roles get no privileged experience.
// - Demo mode: only while a signed-in, ELIGIBLE user has explicitly chosen a demo persona. It changes presentation of
//   mock data only. It is ignored for signed-out, unlinked, unverified, loading or failed sessions, so a demo persona
//   is never a fallback.
//
// Nothing here grants or checks permissions: the APIs authorize every request on the server.
import { useApp } from './AppContext';
import { useAuth } from './AuthContext';
import { resolveVerifiedDashboard, type DashboardResolution } from '@/lib/dashboard-mapping';

export interface DashboardPresentation {
  mode: 'real' | 'demo';
  /** Always computed from the real identity, in both modes. */
  resolution: DashboardResolution;
  /** Founder dashboard landing layout: the approved FOUNDER -> FounderDashboard mapping, or the demo Founder persona. */
  founderDashboard: boolean;
  /** Demo Founder navigation presentation. Real-mode navigation is kept unchanged. */
  founderExperience: boolean;
  directorExperience: boolean;
  operationHeadExperience: boolean;
  adminConsole: boolean;
  /** Minimal workspace selected from the verified real role, or the separately selected demo Admin persona. */
  adminWorkspace: boolean;
  hrWorkspace: boolean;
  trainerWorkspace: boolean;
  employeeWorkspace: boolean;
  staffWorkspace: boolean;
  accountsSidebar: boolean;
  /** Whose mock notifications are listed: the demo persona in demo mode, the real employee otherwise. */
  notificationOwnerId: string | null;
}

export function useDashboardPresentation(): DashboardPresentation {
  const app = useApp();
  const auth = useAuth();
  const resolution = resolveVerifiedDashboard(auth.status, auth.identity);

  if (app.demoPreview && auth.status === 'signed-in' && auth.identity?.eligible === true) {
    return {
      mode: 'demo',
      resolution,
      founderDashboard: app.isChairperson,
      founderExperience: app.isChairperson,
      directorExperience: app.isDirector,
      operationHeadExperience: app.isOperationHead,
      adminConsole: app.currentEmployee.id === 'ADMIN-001',
      adminWorkspace: app.currentEmployee.id === 'ADMIN-001',
      hrWorkspace: false,
      trainerWorkspace: false,
      employeeWorkspace: false,
      staffWorkspace: app.currentEmployee.role === 'STAFF',
      accountsSidebar: app.isChairperson || app.currentEmployee.id === 'AWF-EMP-004',
      notificationOwnerId: app.currentEmployee.id,
    };
  }

  // Real FOUNDER is mapped from RBAC, not a demo persona. The shared UI uses the Chairperson presentation while
  // API requests continue to authorize from the verified session and database RBAC context.
  const founder = resolution.kind === 'mapped' && resolution.dashboard === 'FOUNDER';
  return {
    mode: 'real',
    resolution,
    founderDashboard: founder,
    founderExperience: false,
    directorExperience: false,
    operationHeadExperience: false,
    adminConsole: false,
    adminWorkspace: resolution.kind === 'mapped' && resolution.dashboard === 'ADMIN',
    hrWorkspace: resolution.kind === 'mapped' && resolution.dashboard === 'HR',
    trainerWorkspace: resolution.kind === 'mapped' && resolution.dashboard === 'TRAINER',
    employeeWorkspace: resolution.kind === 'mapped' && resolution.dashboard === 'EMPLOYEE',
    staffWorkspace: false,
    accountsSidebar: founder,
    notificationOwnerId: auth.identity?.employee.id ?? null,
  };
}
