'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { AppProvider } from '@/context/AppContext';
import { AuthProvider } from '@/context/AuthContext';
import AppLayout from '@/components/layout/AppLayout';
import { isAuthPath } from '@/lib/auth-paths';
import AuthLayout from './AuthLayout';

// Chooses the page shell (Milestone 6H). Authentication pages get AuthLayout and do NOT mount
// AppProvider, so no mock identity or mock data is loaded there. Every other route keeps the
// existing dashboard shell exactly as before (AppProvider > AppLayout).
// M14: AuthProvider (the real /api/me identity) wraps the demo AppProvider so the shell can choose the dashboard from
// the verified identity. The two contexts stay independent: neither reads or writes the other.
export default function RouteShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (isAuthPath(pathname)) return <AuthLayout>{children}</AuthLayout>;
  // The root page owns its auth loading and redirect state so it can render login directly
  // for signed-out visitors without mounting the authenticated workspace shell.
  if (pathname === '/') return children;
  return (
    <AuthProvider>
      <AppProvider>
        <AppLayout>{children}</AppLayout>
      </AppProvider>
    </AuthProvider>
  );
}
