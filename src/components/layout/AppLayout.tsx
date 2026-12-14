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
  const [adminCollapsed, setAdminCollapsed] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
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
    adminWorkspace,
    hrWorkspace,
    accountsSidebar: canAccessAccountsSidebar,
    mode,
    resolution,
  } = useDashboardPresentation();
  const { refresh, isFounder } = useAuth();
  const isOperationalAdmin = adminWorkspace && mode === 'real';
  // M14: persona workflow routes render only inside an active, eligible demo preview (see demo-persona-routes).
  const personaRouteBlocked = mode !== 'demo' && !isFounder && requiresDemoPersona(pathname);
  const blockedStateKind =
    resolution.kind === 'mapped' || resolution.kind === 'unsupported' ? 'preview-required' : resolution.kind;
  const isEducationView = pathname === '/education/overview';

  const isFounderLanding =
    isChairperson &&
    (pathname === '/' || pathname === '/dashboard' || pathname.toLowerCase() === '/overview');
  // The Founder home is a focused landing page without the Education workspace sidebar. Module routes such as
  // /education/overview keep the sidebar so navigation remains available after leaving the home page.
  const isImmersiveFounderLanding = isFounderLanding && !adminConsole && (mode !== 'demo' || founderExperience);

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
  const hideGeneralSidebarForSection = isBusinessPillarsModule && !hrWorkspace && !isChairperson;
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

  // Close the Admin mobile drawer on navigation, or when returning to desktop.
  useEffect(() => {
    if (!isOperationalAdmin) return;
    setMobileOpen(false);
  }, [pathname, isOperationalAdmin]);

  useEffect(() => {
    if (!isOperationalAdmin) return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const onResize = () => { if (desktop.matches) setMobileOpen(false); };
    desktop.addEventListener('change', onResize);
    return () => desktop.removeEventListener('change', onResize);
  }, [isOperationalAdmin]);

  // Admin-only mobile drawer: remove background controls from the tab order,
  // trap focus inside the drawer, and restore the menu trigger on close.
  useEffect(() => {
    if (!isOperationalAdmin || !mobileOpen || window.matchMedia('(min-width: 1024px)').matches) return;
    const drawer = document.getElementById('admin-workspace-sidebar');
    const content = contentRef.current;
    const trigger = document.getElementById('admin-mobile-menu-trigger');
    if (!drawer || !content) return;
    const wasInert = content.hasAttribute('inert');
    const previousOverflow = document.body.style.overflow;
    content.setAttribute('inert', '');
    document.body.style.overflow = 'hidden';
    const focusable = () => Array.from(drawer.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter((element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden');
    (drawer.querySelector<HTMLElement>('[data-admin-drawer-close]') ?? focusable()[0] ?? drawer).focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileOpen(false);
      } else if (event.key === 'Tab') {
        const items = focusable();
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) { event.preventDefault(); drawer.focus(); return; }
        const current = document.activeElement;
        if (!drawer.contains(current) || current === drawer || (event.shiftKey && current === first) || (!event.shiftKey && current === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (!wasInert) content.removeAttribute('inert');
      document.body.style.overflow = previousOverflow;
      if (!window.matchMedia('(min-width: 1024px)').matches && trigger?.isConnected) trigger.focus();
    };
  }, [isOperationalAdmin, mobileOpen]);

  return (
      <MotionConfig reducedMotion="user">
        <DashboardEntranceProvider value={playDashboardEntrance}>
        <div className={`relative z-10 min-h-screen flex${isImmersiveFounderLanding ? ' founder-immersive-layout' : ''}`}>
          {!isImmersiveFounderLanding && !hideGeneralSidebarForSection && (
            <Sidebar
              collapsed={isOperationalAdmin ? adminCollapsed : collapsed}
              setCollapsed={isOperationalAdmin ? setAdminCollapsed : setCollapsed}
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
              ref={contentRef}
              className={`flex-1 flex flex-col min-w-0 transition-[margin-left] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isImmersiveFounderLanding ? '' : (isOperationalAdmin ? adminCollapsed : collapsed && !sidebarHovered) ? 'lg:ml-[72px]' : 'lg:ml-[248px]'
              }`}
            >
              <Navbar
                onMenuClick={() => setMobileOpen((open) => !open)}
                mobileOpen={mobileOpen}
                founderLanding={isImmersiveFounderLanding}
                showVerticalNav={founderExperience && isEducationView}
                hideAppearanceControls={hideAppearanceControls}
              />

              <main
                className={`flex-1 w-full ${
                  isFounderLanding
                    ? 'max-w-none mx-0 px-0 py-0'
                    : isOperationalAdmin
                      ? 'max-w-[1280px] mx-auto min-w-0 px-3 sm:px-6 lg:px-8 py-6 lg:py-8'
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
