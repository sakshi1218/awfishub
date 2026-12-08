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
import { RoleType } from '@/types';
import { getNavigationEntry } from '@/lib/navigation';
import { fetchSessionIdentity, logoutSession, type SessionIdentityState } from '@/lib/session-identity-client';
import { useDashboardEntrance } from './DashboardEntranceContext';

interface NavbarProps {
  onMenuClick: () => void;
  founderLanding?: boolean;
  showVerticalNav?: boolean;
  hideAppearanceControls?: boolean;
}

export default function Navbar({
  onMenuClick,
  founderLanding = false,
  showVerticalNav = false,
  hideAppearanceControls = false,
}: NavbarProps) {
  const {
    currentRole,
    currentEmployee,
    switchRole,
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
  const { status: authStatus, identity: authIdentity, clearIdentity } = useAuth();
  const { mode, staffWorkspace, notificationOwnerId } = useDashboardPresentation();
  const inDemo = mode === 'demo';
  const canPreview = authStatus === 'signed-in' && authIdentity?.eligible === true;
  const playDashboardEntrance = useDashboardEntrance();
  const verticalNavRef = useRef<HTMLElement>(null);
  const lastScrollY = useRef(0);
  const [dockHidden, setDockHidden] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const userNotifications = useMemo(
    () => notifications.filter(
      (notification) =>
        (!notification.userId || notification.userId === notificationOwnerId) &&
        !(staffWorkspace && notification.category === 'Finance')
    ),
    [notifications, notificationOwnerId, staffWorkspace]
  );

  const [roleOpen, setRoleOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  // Phase 8.3: the REAL signed-in account (verified session + RBAC), shown next to the demo persona. The demo role
  // switcher below only changes mock data in this browser; it never changes who the server thinks you are.
  const [realSession, setRealSession] = useState<SessionIdentityState | null>(null);
  useEffect(() => {
    let active = true;
    void fetchSessionIdentity().then((state) => { if (active) setRealSession(state); });
    return () => { active = false; };
  }, []);
  const realAccountLabel =
    realSession === null ? 'Checking sign-in…'
      : realSession.kind === 'signed-in' ? `${realSession.identity.employee.name}${realSession.identity.roles.length ? ` · ${realSession.identity.roles.join(', ')}` : ''}`
        : realSession.kind === 'signed-out' ? 'Not signed in'
          : realSession.kind === 'not-linked' ? 'Signed in, not linked to an employee'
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
    setRealSession({ kind: 'signed-out' });

    let failed = false;
    try {
      await logoutSession();
    } catch {
      failed = true;
    }
    router.replace(failed ? '/login?logout=failed' : '/login');
  };
  const [dockMagnifications, setDockMagnifications] = useState([1, 1, 1, 1, 1, 1]);

  useEffect(() => {
    if (hideAppearanceControls) setNotifOpen(false);
  }, [hideAppearanceControls]);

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
  const pageTitle =
    pageEntry?.label ??
    employeePageTitles[pathname] ??
    (pathname === '/' || pathname === '/dashboard'
      ? 'Overview'
      : pathname === '/hr'
        ? 'HR'
        : routeTitle ?? 'Dashboard');
  const sectionLabel = pageEntry?.section ?? 'AWFIS HUB';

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

  // M14: outside the demo preview the button shows the REAL account, never a demo persona.
  const realIdentity = realSession?.kind === 'signed-in' ? realSession.identity : null;
  const displayName = inDemo ? currentEmployee.name : realIdentity?.employee.name ?? realAccountLabel;
  const displayRoleLabel = inDemo
    ? currentEmployee.id === 'ADMIN-001' ? 'ADMIN' : currentRole.replace('_', ' ')
    : realIdentity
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

  const roleOptions: {
    role: RoleType;
    label: string;
    name: string;
    empId: string;
    dept: string;
  }[] = [
    { role: 'CHAIRPERSON', label: 'Founder', name: 'Pooja Ahire', empId: 'AWF-EMP-001', dept: 'Executive Board' },
    { role: 'CHAIRPERSON', label: 'Administrator', name: 'Administrator', empId: 'ADMIN-001', dept: 'All company modules' },
    { role: 'DIRECTOR', label: 'Education Director', name: 'Anchal Agawane', empId: 'AWF-EMP-002', dept: 'Trainer, Counselor, TeleCaller' },
    { role: 'DIRECTOR', label: 'Innovation Director', name: 'Rutuja Botre', empId: 'AWF-EMP-003', dept: 'Sales, Media, Interns' },
    { role: 'DIRECTOR', label: 'Director (Tech & Accounts)', name: 'Shubham Jadhav', empId: 'AWF-EMP-004', dept: 'Technical Team & Accounts' },
    { role: 'OPERATION_HEAD', label: 'Operation Head', name: 'Jayendra Walunj', empId: 'AWF-EMP-005', dept: 'Operation Team' },
    { role: 'TEAM_LEAD', label: 'Team Lead', name: 'Tanvi Patil', empId: 'AWF-EMP-008', dept: 'Technical Team' },
    { role: 'FACULTY', label: 'Faculty', name: 'Dr. Kunal More', empId: 'AWF-EMP-011', dept: 'Assigned Batches Only' },
    { role: 'STAFF', label: 'Staff Member', name: 'Sneha Shinde', empId: 'AWF-EMP-013', dept: 'Technical Team' },
    { role: 'INTERN', label: 'Intern', name: 'Aarav Sharma', empId: 'AWF-INT-001', dept: 'Interns' },
  ];

  // Enforce Director isolation in the switcher: when viewing as a Director, hide other Directors
  const visibleRoleOptions = roleOptions.filter(
    (opt) => !(inDemo && currentRole === 'DIRECTOR' && opt.role === 'DIRECTOR' && opt.empId !== currentEmployee.id)
  );

  const otherDepartments = [
    { name: 'Media', href: '/media', icon: Megaphone },
    { name: 'Sales', href: '/sales', icon: TrendingUp },
    { name: 'Technical Team', href: '/technical/dashboard', icon: Code2 },
    { name: 'Accounts', href: '/accounts', icon: Wallet },
    { name: 'Podcast', href: '/podcast', icon: Mic2 },
    { name: 'HR – Human Resources', href: '/hr', icon: Users },
  ];

  const showPillarNavigation =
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

      <div className="relative">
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
      </div>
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
              {inDemo && <p className="mt-1 text-[10px] text-muted-foreground">Demo preview is presentation-only.</p>}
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
      : 'sticky top-0 z-30 flex h-[88px] items-center justify-between gap-3 border-b border-border/80 bg-card/90 px-4 backdrop-blur-lg sm:px-6 lg:px-8'}
    >
      {founderLanding ? (
        <>
          {verticalNavigation}
          <div className={`absolute right-3 top-12 sm:right-6${playDashboardEntrance ? ' dashboard-entrance-brand' : ''}`}>
            {headerQuickActions}
          </div>
        </>
      ) : (
      <>
      <div className={`flex min-w-0 items-center gap-3${playDashboardEntrance ? ' dashboard-entrance-brand' : ''}`}>
        <button
          onClick={onMenuClick}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-accent hover:text-primary lg:hidden"
          aria-label="Toggle Menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="AWFIS HUB home">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-base font-bold text-primary-foreground">A</span>
          <span className="text-lg font-bold tracking-tight text-foreground sm:text-xl">AWFIS HUB</span>
        </Link>
        <span className="hidden h-8 w-px bg-border sm:block" aria-hidden="true" />
        <div className="hidden min-w-0 sm:block">
          <p className="truncate text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">{sectionLabel}</p>
          <h1 className="truncate text-sm font-semibold leading-tight tracking-tight text-foreground">{pageTitle}</h1>
        </div>
      </div>

      {verticalNavigation}

      {/* Right: Theme, Notifications, Role Switcher */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
        {headerQuickActions}

        {/* Role Switcher */}
        <div className="relative">
          <button
            onClick={() => setRoleOpen(!roleOpen)}
            className="flex items-center gap-2 rounded-xl border border-border bg-card py-1.5 pl-1.5 pr-2.5 text-xs transition-colors hover:border-primary/40 hover:bg-accent/40"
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
            {inDemo && (
              <span title="Demo preview persona: mock data only, no real permissions" className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                Demo
              </span>
            )}
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </button>

          {roleOpen && (
            <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-border bg-card shadow-xl shadow-slate-900/5 sm:w-96">
              <div className="border-b border-border px-4 py-3">
                <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-foreground">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  Demo Preview · Mock Role Simulation
                </div>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  Visual UI role preview with mock data only. It grants no permissions and never changes your real account. Directors are isolated from viewing each other.
                </p>
                <p className="mt-1.5 rounded-lg bg-muted px-2 py-1 text-[10px] text-foreground" data-testid="real-account">
                  <span className="font-semibold">Signed-in account:</span> {realAccountLabel}
                </p>
                {inDemo && (
                  <button
                    type="button"
                    onClick={() => {
                      exitDemoPreview();
                      setRoleOpen(false);
                    }}
                    className="mt-1.5 w-full rounded-lg border border-border px-2 py-1 text-left text-[10px] font-semibold text-primary transition-colors hover:bg-accent/40"
                  >
                    Exit demo preview · return to your signed-in account
                  </button>
                )}
                {!canPreview && (
                  <p className="mt-1.5 text-[10px] text-muted-foreground">
                    Sign in with a linked, verified employee account to use the demo preview.
                  </p>
                )}
              </div>

              <div className="max-h-80 divide-y divide-border overflow-y-auto">
                {visibleRoleOptions.map((opt) => {
                  const selected = inDemo && currentEmployee.id === opt.empId;
                  return (
                    <button
                      key={`${opt.empId}-${opt.label}`}
                      disabled={!canPreview}
                      onClick={() => {
                        if (!canPreview) return;
                        switchRole(opt.role, opt.empId);
                        setRoleOpen(false);
                        if (opt.empId === 'ADMIN-001') {
                          router.push('/');
                        }
                      }}
                      className={`flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50 ${
                        selected ? 'bg-accent/50' : ''
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-bold text-foreground">{opt.name}</span>
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                            {opt.label}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">
                          {opt.dept} • {opt.empId}
                        </p>
                      </div>
                      {selected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                    </button>
                  );
                })}
              </div>
              <div className="border-t border-border p-2">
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
      {activeToast && (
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
