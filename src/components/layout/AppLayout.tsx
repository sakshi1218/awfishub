'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useDashboardPresentation } from '@/context/useDashboardPresentation';
import { useAuth } from '@/context/AuthContext';
import { requiresDemoPersona } from '@/lib/demo-persona-routes';
import DashboardAccessState from '@/components/dashboard/DashboardAccessState';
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
  // M14: real identity (verified mapping) by default; the demo persona only during an explicit demo preview.
  // M2: the Final_Theme_UI shell reads these presentation flags instead of the theme's mock persona record.
  const {
    founderDashboard: isChairperson,
    founderExperience,
    adminConsole,
    accountsSidebar: canAccessAccountsSidebar,
    mode,
    resolution,
  } = useDashboardPresentation();
  const { refresh, isFounder } = useAuth();
  // M14: persona workflow routes render only inside an active, eligible demo preview (see demo-persona-routes).
  const personaRouteBlocked = mode !== 'demo' && !isFounder && requiresDemoPersona(pathname);
  const blockedStateKind =
    resolution.kind === 'mapped' || resolution.kind === 'unsupported' ? 'preview-required' : resolution.kind;
  const isEducationView = pathname === '/education/overview';

  const isFounderLanding =
    isChairperson &&
    (pathname === '/' || pathname === '/dashboard' || pathname.toLowerCase() === '/overview');
  // M2: the immersive landing hides the sidebar and relies on the Chairperson pillar dock in the Navbar, which M14
  // shows only in the demo preview. A real Founder therefore keeps the sidebar (no landing without navigation).
  const isImmersiveFounderLanding = mode === 'demo' && isFounderLanding && founderExperience && !adminConsole;

  const isDashboardEntry =
    isChairperson &&
    !adminConsole &&
    (pathname === '/' || pathname === '/dashboard' || pathname.toLowerCase() === '/overview');
  const isAccountsPage = pathname === '/accounts' || pathname.startsWith('/accounts/');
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
  const showBusinessPillarsSidebar = mode === 'demo' && (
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
    (isChairperson && (pathname === '/' || pathname === '/dashboard' || isBusinessPillarsModule)));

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
                showVerticalNav={founderExperience && isEducationView}
                hideAppearanceControls={hideAppearanceControls}
              />

              <main
                className={`flex-1 w-full ${
                  isFounderLanding
                    ? 'max-w-none mx-0 px-0 py-0'
                  : 'max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12'
                }`}
              >
                {personaRouteBlocked ? (
                  <DashboardAccessState kind={blockedStateKind} onRetry={() => void refresh()} />
                ) : (
                  children
                )}
              </main>
            </div>
          </WorkspaceHeaderProvider>
        </div>
        </DashboardEntranceProvider>
      </MotionConfig>
  );
}
