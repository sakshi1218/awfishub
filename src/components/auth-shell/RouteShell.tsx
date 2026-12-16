'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { AppProvider } from '@/context/AppContext';
import { AuthProvider } from '@/context/AuthContext';
import AppLayout from '@/components/layout/AppLayout';
import { isAuthPath } from '@/lib/auth-paths';
import { isEmployeeWorkspacePath } from '@/lib/employee-shell-selection';
import { isTrainerRoute } from '@/lib/trainer-workspace';
import { isCounselorRoute } from '@/lib/counselor-workspace';
import { isSalesRoute } from '@/lib/sales-workspace';
import AuthLayout from './AuthLayout';

// Chooses the page shell (Milestone 6H). Authentication pages get AuthLayout and do NOT mount
// AppProvider, so no mock identity or mock data is loaded there. Employee and Trainer operational
// workspace routes also skip the prototype AppProvider/AppLayout; protected workspace layouts own
// those shells. Founder department overview routes remain in the normal application shell.
// Every other app route keeps the existing dashboard shell (AuthProvider > AppProvider > AppLayout).
// M14: AuthProvider (the real /api/me identity) wraps the demo AppProvider so the shell can choose the dashboard from
// the verified identity. The two contexts stay independent: neither reads or writes the other.
export default function RouteShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // `/` is also listed as an auth entry path for middleware purposes, but authenticated visits
  // render the real dashboard there and need the application providers.
  if (isAuthPath(pathname) && pathname !== '/') return <AuthLayout>{children}</AuthLayout>;
  return (
    <AuthProvider>
      {isEmployeeWorkspacePath(pathname) || isTrainerRoute(pathname) || isCounselorRoute(pathname) || isSalesRoute(pathname)
        ? children
        : <AppProvider><AppLayout>{children}</AppLayout></AppProvider>}
    </AuthProvider>
  );
}
