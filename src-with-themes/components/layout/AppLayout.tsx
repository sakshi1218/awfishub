'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { MotionConfig } from 'framer-motion';
import Sidebar from './Sidebar';
import Navbar from './Navbar';
import { DashboardEntranceProvider } from './DashboardEntranceContext';
import { WorkspaceHeaderProvider } from './WorkspaceHeaderContext';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [playDashboardEntrance, setPlayDashboardEntrance] = useState(false);
  const [hideAppearanceControls, setHideAppearanceControls] = useState(false);
  const hasPlayedDashboardEntrance = useRef(false);
  const pathname = usePathname();
  const { isChairperson, currentEmployee } = useApp();
  // Education opens /tasks?view=education: keep the normal layout (with sidebar) but show the top vertical pill nav.
  const [isEducationView, setIsEducationView] = useState(false);

  useEffect(() => {
    setIsEducationView(
      pathname === '/tasks' && new URLSearchParams(window.location.search).get('view') === 'education',
    );
  }, [pathname]);

  const isFounderLanding =
    isChairperson &&
    (pathname === '/' || pathname === '/dashboard' || pathname.toLowerCase() === '/overview');
  const isImmersiveFounderLanding = isFounderLanding && currentEmployee.id !== 'ADMIN-001';
  const isDashboardEntry =
    isChairperson &&
    currentEmployee.id !== 'ADMIN-001' &&
    (pathname === '/' || pathname === '/dashboard' || pathname.toLowerCase() === '/overview');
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
    pathname === '/Overview' ||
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

  useEffect(() => {
    if (!isDashboardEntry) {
      setPlayDashboardEntrance(false);
      return;
    }

    if (hasPlayedDashboardEntrance.current) return;
    hasPlayedDashboardEntrance.current = true;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setPlayDashboardEntrance(true);
  }, [isDashboardEntry]);

  return (
      <MotionConfig reducedMotion="user">
        <DashboardEntranceProvider value={playDashboardEntrance}>
        <div aria-hidden="true" className="app-ambient-background">
          <div className="app-ambient-grid" />
          <span className="app-ambient-glow app-ambient-glow-primary" />
          <span className="app-ambient-glow app-ambient-glow-secondary" />
          <span className="app-ambient-particle app-ambient-particle-one" />
          <span className="app-ambient-particle app-ambient-particle-two" />
          <span className="app-ambient-particle app-ambient-particle-three" />
          <span className="app-ambient-particle app-ambient-particle-four" />
          <span className="app-ambient-particle app-ambient-particle-five" />
          <span className="app-ambient-particle app-ambient-particle-six" />
        </div>
        <div className={`relative z-10 min-h-screen flex${isImmersiveFounderLanding ? ' founder-immersive-layout' : ''}`}>
          {!isImmersiveFounderLanding && (
            <Sidebar
              collapsed={collapsed}
              setCollapsed={setCollapsed}
              hovered={sidebarHovered}
              setHovered={setSidebarHovered}
              mobileOpen={mobileOpen}
              setMobileOpen={setMobileOpen}
              showBusinessPillarsSidebar={showBusinessPillarsSidebar}
              showAccountsSidebar={showAccountsSidebar}
            />
          )}

          <WorkspaceHeaderProvider
            value={{
              hideAppearanceControls,
              isImmersiveFounderLanding,
              setHideAppearanceControls,
            }}
          >
            <div
              className={`flex-1 flex flex-col min-w-0 transition-[margin-left] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isImmersiveFounderLanding ? '' : collapsed && !sidebarHovered ? 'lg:ml-[72px]' : 'lg:ml-[248px]'
              }`}
            >
              <Navbar
                onMenuClick={() => setMobileOpen(!mobileOpen)}
                founderLanding={isImmersiveFounderLanding}
                showVerticalNav={isChairperson && isEducationView}
                hideAppearanceControls={hideAppearanceControls}
              />

              <main
                className={`flex-1 w-full ${
                  isFounderLanding
                    ? 'max-w-none mx-0 px-0 py-0'
                    : 'max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8'
                }`}
              >
                {children}
              </main>
            </div>
          </WorkspaceHeaderProvider>
        </div>
        </DashboardEntranceProvider>
      </MotionConfig>
  );
}
