'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { LockKeyhole } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { canViewModule, modulesForRoute, usePermissionStore } from '@/lib/permissions';
import Sidebar from './Sidebar';
import Navbar from './Navbar';

const PermissionScopedWorkspace = dynamic(
  () => import('@/components/permissions/PermissionScopedWorkspace'),
  {
    ssr: false,
    loading: () => (
      <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
        Loading workspace…
      </div>
    ),
  }
);

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const { isChairperson, currentEmployee } = useApp();
  const { store, ready } = usePermissionStore();

  const isAdmin = currentEmployee.id === 'ADMIN-001';
  const isFounder = isChairperson && !isAdmin;
  const hasFullAccess = isAdmin || isFounder;

  const routeModules = modulesForRoute(pathname);
  const employeePermission = store.permissions[currentEmployee.id];
  const authorizedRouteModules =
    routeModules?.filter((module) => canViewModule(employeePermission, module)) ?? [];

  const isFounderLanding =
    isFounder && (pathname === '/' || pathname === '/dashboard' || pathname === '/overview');
  const isAccountsPage = pathname === '/accounts' || pathname.startsWith('/accounts/');
  const canAccessAccountsSidebar = isFounder || currentEmployee.id === 'AWF-EMP-004';
  const showAccountsSidebar = canAccessAccountsSidebar && isAccountsPage;
  const isBusinessPillarsModule =
    pathname === '/media' ||
    pathname.startsWith('/media/') ||
    pathname === '/sales' ||
    pathname.startsWith('/sales/') ||
    pathname === '/overall-employees' ||
    pathname.startsWith('/overall-employees/') ||
    pathname === '/technical' ||
    pathname.startsWith('/technical/') ||
    pathname === '/hr' ||
    pathname.startsWith('/hr/');
  const isPodcastModule = pathname === '/podcast' || pathname.startsWith('/podcast/');
  const showBusinessPillarsSidebar =
    !isAdmin &&
    (pathname === '/overview' ||
      pathname === '/media' ||
      pathname.startsWith('/media/') ||
      pathname === '/sales' ||
      pathname.startsWith('/sales/') ||
      pathname === '/overall-employees' ||
      pathname.startsWith('/overall-employees/') ||
      pathname === '/technical' ||
      pathname.startsWith('/technical/') ||
      isPodcastModule ||
      (isFounder && (pathname === '/' || pathname === '/dashboard' || isBusinessPillarsModule)));

  return (
    <div className="min-h-screen bg-muted/40 dark:bg-background flex">
      <Sidebar
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
        showBusinessPillarsSidebar={showBusinessPillarsSidebar}
        showAccountsSidebar={showAccountsSidebar}
      />

      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-300 ease-in-out ${
          collapsed ? 'lg:ml-[76px]' : 'lg:ml-[264px]'
        }`}
      >
        <Navbar onMenuClick={() => setMobileOpen(!mobileOpen)} />

        <main
          className={`flex-1 w-full ${
            isFounderLanding
              ? 'max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8'
              : 'max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8'
          }`}
        >
          {!routeModules || hasFullAccess ? (
            children
          ) : !ready ? (
            <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
              Checking your assigned module permissions…
            </div>
          ) : authorizedRouteModules.length ? (
            <PermissionScopedWorkspace
              modules={authorizedRouteModules}
              permission={employeePermission}
            />
          ) : (
            <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-8 text-center">
              <LockKeyhole className="mx-auto h-8 w-8 text-primary" />
              <h1 className="mt-4 text-xl font-bold text-foreground">Module access not assigned</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Your account does not currently have access to {routeModules.join(' or ')}. Ask Administrator to update your permissions.
              </p>
              <Link
                href="/"
                className="mt-5 inline-flex rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground"
              >
                Return to my dashboard
              </Link>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
