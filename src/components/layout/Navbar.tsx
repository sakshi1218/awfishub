'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Menu,
  Bell,
  ChevronDown,
  ShieldCheck,
  Check,
  Sun,
  Moon,
  X,
  Megaphone,
  TrendingUp,
  Code2,
  Wallet,
  Mic2,
  Users,
  Crown,
  LogOut,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { useDashboardPresentation } from '@/context/useDashboardPresentation';
import { getNavigationEntry } from '@/lib/navigation';
import { logoutSession } from '@/lib/session-identity-client';
import { useDashboardEntrance } from './DashboardEntranceContext';

interface NavbarProps {
  onMenuClick: () => void;
  mobileOpen?: boolean;
  founderLanding?: boolean;
  showVerticalNav?: boolean;
  hideAppearanceControls?: boolean;
}

export default function Navbar({
  onMenuClick,
  mobileOpen = false,
  founderLanding = false,
  showVerticalNav = false,
  hideAppearanceControls = false,
}: NavbarProps) {
  const {
    currentRole,
    exitDemoPreview,
    darkMode,
    toggleDarkMode,
    darkPalette,
    setDarkPalette,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    activeToast,
    dismissToast,
  } = useApp();

  const pathname = usePathname();
  const router = useRouter();
  // M14: demo persona applies only during an explicit demo preview by a signed-in user.
  const { clearIdentity, identity: realIdentity, status: identityStatus } = useAuth();
  const { staffWorkspace, notificationOwnerId, adminWorkspace, hrWorkspace, mode } = useDashboardPresentation();
  const isOperationalAdmin = adminWorkspace && mode === 'real';
  const playDashboardEntrance = useDashboardEntrance();
  const verticalNavRef = useRef<HTMLElement>(null);
  const lastScrollY = useRef(0);
  const [dockHidden, setDockHidden] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const userNotifications = useMemo(
    () => isOperationalAdmin ? [] : notifications.filter(
      (notification) =>
        (!notification.userId || notification.userId === notificationOwnerId) &&
        !(staffWorkspace && notification.category === 'Finance')
    ),
    [notifications, notificationOwnerId, staffWorkspace, isOperationalAdmin]
  );

  const [roleOpen, setRoleOpen] = useState(false);
  const adminAccountTriggerRef = useRef<HTMLButtonElement>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  useEffect(() => {
    if (isOperationalAdmin) setRoleOpen(false);
  }, [pathname, mobileOpen, isOperationalAdmin]);
  // Use the shared AuthProvider result so the navbar does not issue a second concurrent /api/me query.
  const realAccountLabel =
    identityStatus === 'loading' ? 'Checking sign-in…'
      : identityStatus === 'signed-in' && realIdentity ? `${realIdentity.employee.name}${realIdentity.roles.length ? ` · ${realIdentity.roles.join(', ')}` : ''}`
        : identityStatus === 'signed-out' ? 'Not signed in'
          : identityStatus === 'not-linked' ? 'Signed in, not linked to an employee'
            : 'Unavailable';
  const onSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setRoleOpen(false);
    setAccountMenuOpen(false);
    setNotifOpen(false);
    exitDemoPreview();
    dismissToast();
    clearIdentity();

    let failed = false;
    try {
      await logoutSession();
    } catch {
      failed = true;
    }
    window.location.replace(failed ? '/login?logout=failed' : '/login');
  };
  const [dockMagnifications, setDockMagnifications] = useState([1, 1, 1, 1, 1, 1]);

  useEffect(() => {
    if (hideAppearanceControls || isOperationalAdmin) setNotifOpen(false);
  }, [hideAppearanceControls, isOperationalAdmin]);

  const getDockMotion = (index: number) => {
    const scale = dockMagnifications[index] ?? 1;
    const lift = Math.max(0, scale - 1) * -42;
    return { scale, y: lift };
  };

  const unreadCount = userNotifications.filter((n) => !n.isRead).length;
  const midnightGoldActive = darkMode && darkPalette === 'gold';

  const pageEntry = getNavigationEntry(pathname);
  const employeePageTitles: Record<string, string> = {
    '/my-profile': 'My Profile',
    '/my-projects': 'My Projects',
    '/my-learning': 'My Learning',
    '/fdp-sessions': 'FDP & STP',
  };
  const routeTitle = pathname.split('/').filter(Boolean).pop()?.replace(/-/g, ' ');
  const adminPageTitles: Record<string, string> = {
    '/': 'Overview',
    '/dashboard': 'Overview',
    '/overview': 'Overview',
    '/admin': 'Overview',
    '/admin/users': 'User Directory',
    '/admin/roles': 'Roles & Access',
    '/admin/audit': 'Audit History',
  };
  const adminPageTitle = isOperationalAdmin ? adminPageTitles[pathname.toLowerCase()] : undefined;
  const hrPageTitles: Record<string, string> = {
    '/hr/workspace': 'Dashboard',
    '/hr/workspace/employees': 'Employees',
    '/hr/workspace/employees/new': 'Add Employee',
    '/hr/workspace/onboarding': 'Onboarding',
  };
  const hrPageTitle = hrWorkspace
    ? hrPageTitles[pathname] ?? (pathname.startsWith('/hr/workspace/employees/') ? 'Employee Profile' : undefined)
    : undefined;
  const pageTitle =
    adminPageTitle ?? hrPageTitle ?? pageEntry?.label ??
    employeePageTitles[pathname] ??
    (pathname === '/' || pathname === '/dashboard'
      ? 'Overview'
      : pathname === '/hr'
        ? 'HR'
        : routeTitle ?? 'Dashboard');
  const sectionLabel = adminPageTitle ? 'Administrator' : hrPageTitle ? 'Human Resources' : pageEntry?.section ?? 'AwfisHub';

  useLayoutEffect(() => {
    const nav = verticalNavRef.current;
    if (!playDashboardEntrance || !nav || getComputedStyle(nav).display === 'none') return;

    const rect = nav.getBoundingClientRect();
    const centerX = document.documentElement.clientWidth / 2;
    const centerY = window.innerHeight / 2;
    const offsetX = centerX - (rect.left + rect.width / 2);
    const offsetY = centerY - (rect.top + rect.height / 2);
    let frame = 0;
    const clearInlineStyles = () => {
      nav.style.removeProperty('transform');
      nav.style.removeProperty('transition');
      nav.style.removeProperty('padding');
      nav.style.removeProperty('gap');
    };

    nav.style.transition = 'none';
    nav.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0)`;
    nav.style.padding = '14px';
    nav.style.gap = '0.75rem';
    void nav.offsetWidth;

    frame = window.requestAnimationFrame(() => {
      nav.style.transition = [
        'transform 900ms cubic-bezier(0.22, 1, 0.36, 1)',
        'padding 900ms cubic-bezier(0.22, 1, 0.36, 1)',
        'gap 900ms cubic-bezier(0.22, 1, 0.36, 1)',
      ].join(', ');
      nav.style.transform = 'translate3d(0, 0, 0)';
      nav.style.removeProperty('padding');
      nav.style.removeProperty('gap');
    });

    const cleanupTimer = window.setTimeout(clearInlineStyles, 950);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(cleanupTimer);
      clearInlineStyles();
    };
  }, [playDashboardEntrance]);

  // The account menu always reflects the verified session identity.
  const displayName = realIdentity?.employee.name ?? realAccountLabel;
  const displayRoleLabel = realIdentity
    ? realIdentity.roles.length
      ? `${realIdentity.roles[0].replace(/_/g, ' ')}${realIdentity.roles.length > 1 ? ` +${realIdentity.roles.length - 1}` : ''}`
      : 'No role'
    : null;

  const initials = displayName
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const otherDepartments = [
    { name: 'Media', href: '/media', icon: Megaphone },
    { name: 'Sales', href: '/sales', icon: TrendingUp },
    { name: 'Technical Team', href: '/technical/dashboard', icon: Code2 },
    { name: 'Accounts', href: '/accounts', icon: Wallet },
    { name: 'Podcast', href: '/podcast', icon: Mic2 },
    { name: 'HR – Human Resources', href: '/hr', icon: Users },
  ];

  const showPillarNavigation =
    !isOperationalAdmin &&
    (showVerticalNav || pathname === '/' || pathname === '/dashboard' || pathname.toLowerCase() === '/overview') &&
    currentRole === 'CHAIRPERSON';
  useEffect(() => {
    if (!showPillarNavigation) {
      setDockHidden(false);
      return;
    }

    lastScrollY.current = window.scrollY;
    const handleScroll = () => {
      const currentY = window.scrollY;
      const delta = currentY - lastScrollY.current;
      if (Math.abs(delta) > 5) {
        setDockHidden(currentY > 80 && delta > 0);
        lastScrollY.current = currentY;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [showPillarNavigation]);
  const verticalNavigation = showPillarNavigation && (
    <div
      className={founderLanding
        ? `relative flex w-fit max-w-full items-center justify-center transition-transform duration-300 ${dockHidden ? '-translate-y-[160%]' : 'translate-y-0'}`
        : `hidden min-w-0 flex-1 items-center justify-center transition-transform duration-300 2xl:flex ${dockHidden ? '-translate-y-[160%]' : 'translate-y-0'}`}
    >
      <nav
        ref={verticalNavRef}
        className={`dashboard-header-glass-nav flex items-center justify-center gap-0.5 overflow-x-auto sm:gap-1 ${founderLanding ? 'w-fit max-w-full' : 'max-w-full'}`}
        aria-label="MindLyft verticals"
        onMouseMove={(event) => {
          const pointerX = event.clientX;
          const buttons = Array.from(event.currentTarget.querySelectorAll('[data-dock-button]'));
          const magnifications = buttons.map((button) => {
            const rect = button.getBoundingClientRect();
            const centerX = rect.left + rect.width / 2;
            const distance = Math.abs(pointerX - centerX);
            const influence = Math.max(0, 1 - distance / 150);
            return 1 + Math.pow(influence, 2) * 0.17;
          });
          setDockMagnifications(magnifications);
        }}
        onMouseLeave={() => setDockMagnifications([1, 1, 1, 1, 1, 1])}
      >
        {otherDepartments.map((department, index) => (
          <motion.button
            key={department.href}
            type="button"
            data-dock-button
            animate={getDockMotion(index)}
            whileTap={{ scale: 0.96, y: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 24 }}
            onClick={() => router.push(department.href)}
            aria-label={department.name}
            className="group flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-2.5 text-[11px] font-medium text-muted-foreground transition-[background-color,color,box-shadow] duration-200 ease-out hover:bg-[#171817] hover:text-white hover:shadow-[0_5px_14px_rgb(20_24_16_/_18%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:gap-1.5 sm:px-2.5 sm:text-xs xl:px-3 xl:text-sm"
          >
            <department.icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary sm:h-4 sm:w-4" />
            <span className="hidden sm:inline">{department.name}</span>
          </motion.button>
        ))}
      </nav>
    </div>
  );

  const headerQuickActions = hideAppearanceControls && !founderLanding ? null : (
    <div className={`${founderLanding ? 'founder-header-actions flex shrink-0 items-center gap-2 sm:gap-2.5' : 'flex shrink-0 items-center gap-1.5 sm:gap-2.5'}`}>
      {!hideAppearanceControls && (
        <>
      <button
        type="button"
        onClick={toggleDarkMode}
        className={`flex items-center justify-center rounded-xl transition-colors ${
          founderLanding
            ? `founder-header-action h-9 w-9 ${darkMode ? 'text-white/70' : 'text-primary'}`
            : 'h-9 w-9 text-slate-600 hover:bg-accent hover:text-primary'
        }`}
        title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
      >
        {darkMode
          ? <Sun className={founderLanding ? 'founder-header-theme-icon h-5 w-5 text-amber-400' : 'h-[18px] w-[18px] text-amber-400'} />
          : <Moon className={founderLanding ? 'founder-header-theme-icon h-5 w-5 text-primary' : 'h-[18px] w-[18px]'} />}
      </button>

      {darkMode && (
        <button
          type="button"
          onClick={() => setDarkPalette(midnightGoldActive ? 'default' : 'gold')}
          className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            founderLanding
              ? 'founder-header-action text-white/70'
              : 'text-slate-600 hover:bg-accent hover:text-primary'
          } ${
            midnightGoldActive ? 'bg-primary/10 text-primary ring-1 ring-primary/40' : ''
          }`}
          title="Midnight Gold"
          aria-label="Toggle Midnight Gold"
          aria-pressed={midnightGoldActive}
        >
          <Crown className={founderLanding ? 'h-5 w-5' : 'h-[18px] w-[18px]'} />
        </button>
      )}

      {/* AppContext notifications are not an authoritative Admin feed. */}
      {!isOperationalAdmin && <div className="relative">
        <button
          type="button"
          onClick={() => setNotifOpen(!notifOpen)}
          className={`relative flex items-center justify-center rounded-xl transition-colors ${
            founderLanding
              ? `founder-header-action h-9 w-9 ${darkMode ? 'text-white/70' : 'text-primary'}`
              : 'h-9 w-9 text-slate-600 hover:bg-accent hover:text-primary'
          }`}
          title="Notifications"
          aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
          aria-haspopup="true"
          aria-expanded={notifOpen}
        >
          <Bell className={founderLanding ? `founder-header-bell-icon h-5 w-5 ${darkMode ? '' : 'text-primary'}` : 'h-[18px] w-[18px]'} />
          {unreadCount > 0 && (
            <span className={`absolute flex items-center justify-center rounded-full bg-destructive px-1 font-bold text-destructive-foreground ring-2 ring-card ${
              founderLanding
                ? 'founder-header-notification-badge -right-0.5 -top-0.5 h-[18px] min-w-[18px] text-[9px]'
                : 'right-1 top-1 h-4 min-w-4 text-[9px]'
            }`}>
              {unreadCount}
            </span>
          )}
        </button>

        {notifOpen && (
          <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-border bg-card shadow-xl shadow-slate-900/5">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <span className="text-xs font-bold text-foreground">
                Notifications <span className="text-muted-foreground">({unreadCount} unread)</span>
              </span>
              <button
                onClick={() => markAllNotificationsRead(staffWorkspace && notificationOwnerId ? notificationOwnerId : undefined)}
                className="text-[11px] font-semibold text-primary hover:underline"
              >
                Mark all read
              </button>
            </div>
            <div className="max-h-80 divide-y divide-border overflow-y-auto">
              {userNotifications.slice(0, 8).map((n) => (
                <div
                  key={n.id}
                  className={`p-3 text-xs transition-colors hover:bg-muted/60 ${
                    !n.isRead ? 'bg-accent/40' : ''
                  }`}
                >
                  <Link
                    href={n.targetUrl}
                    onClick={() => {
                      markNotificationRead(n.id);
                      setNotifOpen(false);
                    }}
                    className="block"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-foreground">{n.title}</p>
                      {!n.isRead && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-rose-500" />}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{n.message}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                      {n.createdBy && <span>By: <strong className="text-foreground">{n.createdBy}</strong></span>}
                      {n.priority && (
                        <span className="rounded bg-accent px-1.5 py-0.5 font-bold text-accent-foreground">
                          {n.priority}
                        </span>
                      )}
                      {n.dueDate && <span>Due: {n.dueDate}</span>}
                      <span>{n.createdAt || n.timestamp}</span>
                    </div>
                  </Link>
                  {!n.isRead && (
                    <button
                      onClick={() => markNotificationRead(n.id)}
                      className="mt-1.5 flex items-center gap-1 text-[10px] font-bold text-primary hover:underline"
                    >
                      <Check className="h-3 w-3" /> Mark as read
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="border-t border-border px-4 py-2.5 text-center">
              <Link
                href="/notifications"
                onClick={() => setNotifOpen(false)}
                className="text-xs font-semibold text-primary hover:underline"
              >
                Open Notification Center →
              </Link>
            </div>
          </div>
        )}
      </div>}
        </>
      )}

      {founderLanding && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setAccountMenuOpen(!accountMenuOpen)}
            className={`flex h-9 items-center gap-1.5 rounded-xl px-2 transition-colors ${
              darkMode ? 'text-white/70 hover:bg-white/10' : 'text-primary hover:bg-accent'
            }`}
            aria-label="Account menu"
            aria-haspopup="menu"
            aria-expanded={accountMenuOpen}
          >
            <ShieldCheck className="h-5 w-5" />
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          {accountMenuOpen && (
            <div role="menu" className="absolute right-0 mt-2 w-64 overflow-hidden rounded-xl border border-border bg-card p-3 text-foreground shadow-xl">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Signed-in account</p>
              <p className="mt-1 truncate text-xs font-medium">{realAccountLabel}</p>
              <button
                type="button"
                role="menuitem"
                onClick={() => void onSignOut()}
                disabled={signingOut}
                className="mt-3 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
              >
                <LogOut className="h-4 w-4" />
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <header className={founderLanding
      ? 'sticky top-0 z-30 flex h-16 w-full items-start justify-center px-3 pt-10'
      : isOperationalAdmin
        ? 'sticky top-0 z-30 flex h-[68px] items-center justify-between gap-2 border-b border-border/80 bg-card/90 px-3 backdrop-blur-lg sm:px-6 lg:px-8'
        : 'sticky top-0 z-30 flex h-[88px] items-center justify-between gap-3 border-b border-border/80 bg-card/90 px-4 backdrop-blur-lg sm:px-6 lg:px-8'}
    >
      {founderLanding ? (
        <>
          <Link
            href="/"
            className="absolute left-4 top-10 flex shrink-0 items-center gap-2.5 sm:left-6"
            aria-label="AwfisHub home"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-base font-bold text-primary-foreground">A</span>
            <span className="text-lg font-bold tracking-tight text-foreground sm:text-xl">AwfisHub</span>
          </Link>
          {verticalNavigation}
          <div className={`absolute right-3 top-12 sm:right-6${playDashboardEntrance ? ' dashboard-entrance-brand' : ''}`}>
            {headerQuickActions}
          </div>
        </>
      ) : (
      <>
      <div className={`flex min-w-0 items-center gap-3${playDashboardEntrance ? ' dashboard-entrance-brand' : ''}`}>
        <button
          type="button"
          onClick={onMenuClick}
          id={isOperationalAdmin ? 'admin-mobile-menu-trigger' : undefined}
          aria-controls={isOperationalAdmin ? 'admin-workspace-sidebar' : undefined}
          aria-expanded={isOperationalAdmin ? mobileOpen : undefined}
          className={isOperationalAdmin
            ? 'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden'
            : 'flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-accent hover:text-primary lg:hidden'}
          aria-label={isOperationalAdmin ? (mobileOpen ? 'Close navigation' : 'Open navigation') : 'Toggle Menu'}
        >
          <Menu className="h-5 w-5" />
        </button>

        {!isOperationalAdmin && <><Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="AwfisHub home">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-base font-bold text-primary-foreground">A</span>
          <span className="text-lg font-bold tracking-tight text-foreground sm:text-xl">AwfisHub</span>
        </Link>
        <span className="hidden h-8 w-px bg-border sm:block" aria-hidden="true" /></>}
        <div className={isOperationalAdmin ? 'min-w-0' : 'hidden min-w-0 sm:block'}>
          <p className={isOperationalAdmin ? 'truncate text-xs text-muted-foreground' : 'truncate text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground'}>{sectionLabel}</p>
          {isOperationalAdmin ? <p className="truncate text-sm font-semibold leading-tight text-foreground sm:text-base" title={pageTitle}>{pageTitle}</p> : <h1 className="truncate text-sm font-semibold leading-tight tracking-tight text-foreground">{pageTitle}</h1>}
        </div>
      </div>

      {verticalNavigation}

      {/* Right: Theme, Notifications, Role Switcher */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
        {headerQuickActions}

        {/* Signed-in account */}
        <div className="relative" onKeyDown={isOperationalAdmin ? (event) => {
          if (event.key === 'Escape' && roleOpen) {
            event.preventDefault();
            event.stopPropagation();
            setRoleOpen(false);
            adminAccountTriggerRef.current?.focus();
          }
        } : undefined}>
          <button
            type="button"
            ref={isOperationalAdmin ? adminAccountTriggerRef : undefined}
            onClick={() => setRoleOpen(!roleOpen)}
            aria-label={isOperationalAdmin ? 'Signed-in account' : undefined}
            aria-expanded={isOperationalAdmin ? roleOpen : undefined}
            aria-controls={isOperationalAdmin && roleOpen ? 'admin-account-panel' : undefined}
            className={`flex items-center gap-2 rounded-xl border border-border bg-card py-1.5 pl-1.5 pr-2.5 text-xs transition-colors hover:border-primary/40 hover:bg-accent/40${isOperationalAdmin ? ' focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring' : ''}`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-[11px] font-bold text-primary-foreground">
              {initials || 'A'}
            </span>
            <span className="hidden max-w-[130px] truncate font-semibold text-foreground sm:inline">
              {displayName}
            </span>
            {displayRoleLabel && (
              <span className="hidden rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground sm:inline">
                {displayRoleLabel}
              </span>
            )}
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </button>

          {roleOpen && (
            <div id={isOperationalAdmin ? 'admin-account-panel' : undefined} className={`absolute right-0 mt-2 w-72 overflow-hidden rounded-2xl border border-border bg-card p-3 shadow-xl shadow-slate-900/5${isOperationalAdmin ? ' max-w-[calc(100vw-1.5rem)]' : ''}`}>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Signed-in account</p>
              <p className="mt-1 truncate text-xs font-semibold text-foreground" data-testid="real-account">{realAccountLabel}</p>
              {realIdentity && <p className="mt-1 text-[10px] text-muted-foreground">{realIdentity.employee.employeeId}</p>}
              <div className="mt-3 border-t border-border pt-2">
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  disabled={signingOut}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
                >
                  <LogOut className="h-4 w-4" />
                  {signingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      </>
      )}

      {/* Live Notification Toast */}
      {!isOperationalAdmin && activeToast && (
        <div className="fixed bottom-5 right-5 z-50 flex w-full max-w-sm items-start gap-3 rounded-2xl border border-border bg-card p-4 shadow-xl shadow-slate-900/10">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
            <Bell className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1 text-xs">
            <p className="truncate font-bold text-foreground">{activeToast.title}</p>
            <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{activeToast.message}</p>
            <div className="mt-2 flex items-center gap-3">
              <Link
                href={activeToast.targetUrl}
                onClick={() => {
                  markNotificationRead(activeToast.id);
                  dismissToast();
                }}
                className="text-[11px] font-bold text-primary hover:underline"
              >
                Open Task →
              </Link>
              <button onClick={dismissToast} className="text-[11px] text-muted-foreground hover:text-foreground">
                Dismiss
              </button>
            </div>
          </div>
          <button
            onClick={dismissToast}
            className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-primary"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </header>
  );
}
