'use client';

import React, { useState } from 'react';
import { usePathname } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import Sidebar from './Sidebar';
import Navbar from './Navbar';
import CodexrEmployeeWorkspace from '@/components/employee-workspace/CodexrEmployeeWorkspace';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const { isChairperson, currentEmployee } = useApp();

  const isFounderLanding = isChairperson && (pathname === '/' || pathname === '/dashboard' || pathname === '/overview');
  const isAccountsPage = pathname === '/accounts' || pathname.startsWith('/accounts/');
  const canAccessAccountsSidebar = isChairperson || currentEmployee.id === 'AWF-EMP-004';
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
    pathname === '/overview' ||
    pathname === '/media' ||
    pathname.startsWith('/media/') ||
    pathname === '/sales' ||
    pathname.startsWith('/sales/') ||
    pathname === '/overall-employees' ||
    pathname.startsWith('/overall-employees/') ||
    pathname === '/technical' ||
    pathname.startsWith('/technical/') ||
    isPodcastModule ||
    (isChairperson && (pathname === '/' || pathname === '/dashboard' || isBusinessPillarsModule));

  const isTrainerEmployee =
    currentEmployee.department === 'Trainer' &&
    (currentEmployee.role === 'STAFF' || currentEmployee.role === 'FACULTY');
  const isCounselorEmployee =
    currentEmployee.department === 'Counselor' &&
    (currentEmployee.role === 'STAFF' || currentEmployee.role === 'TEAM_LEAD');
  const isTelecallerEmployee =
    currentEmployee.department === 'TeleCaller' &&
    (currentEmployee.role === 'STAFF' || currentEmployee.role === 'TEAM_LEAD');
  const isInternEmployee =
    currentEmployee.department === 'Interns' && currentEmployee.role === 'INTERN';

  if (
    currentEmployee.role === 'STAFF' ||
    isTrainerEmployee ||
    isCounselorEmployee ||
    isTelecallerEmployee ||
    isInternEmployee
  ) {
    return <CodexrEmployeeWorkspace />;
  }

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
        <Navbar
          onMenuClick={() => setMobileOpen(!mobileOpen)}
        />

        <main
          className={`flex-1 w-full ${
            isFounderLanding
              ? 'max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8'
              : 'max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8'
          }`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
