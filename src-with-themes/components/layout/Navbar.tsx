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
  X,
  Megaphone,
  TrendingUp,
  Code2,
  Wallet,
  Mic2,
  Users,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { RoleType } from '@/types';
import { getNavigationEntry } from '@/lib/navigation';
import { useDashboardEntrance } from './DashboardEntranceContext';
import ThemeSwitcher from './ThemeSwitcher';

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
    darkMode,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    activeToast,
    dismissToast,
  } = useApp();

  const pathname = usePathname();
  const router = useRouter();
  const playDashboardEntrance = useDashboardEntrance();
  const verticalNavRef = useRef<HTMLElement>(null);

  const userNotifications = useMemo(
    () => notifications.filter(
      (notification) =>
        (!notification.userId || notification.userId === currentEmployee.id) &&
        !(currentEmployee.role === 'STAFF' && notification.category === 'Finance')
    ),
    [notifications, currentEmployee.id, currentEmployee.role]
  );

  const [roleOpen, setRoleOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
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

  const pageEntry = getNavigationEntry(pathname);
  const employeePageTitles: Record<string, string> = {
    '/my-profile': 'My Profile',
    '/my-projects': 'My Projects',
    '/my-learning': 'My Learning',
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

  const initials = currentEmployee.name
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
    (opt) => !(currentRole === 'DIRECTOR' && opt.role === 'DIRECTOR' && opt.empId !== currentEmployee.id)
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
  const verticalNavigation = showPillarNavigation && (
    <div
      className={founderLanding
        ? 'relative flex w-fit max-w-full items-center justify-center'
        : 'absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 items-center 2xl:flex'}
    >
      <nav
        ref={verticalNavRef}
        className={`dashboard-header-glass-nav flex items-center justify-center gap-0.5 overflow-x-auto sm:gap-1 ${founderLanding ? 'w-fit max-w-full' : 'w-full xl:w-auto'}`}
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
            className="group flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-2.5 text-[11px] font-medium text-muted transition-[background-color,color,box-shadow] duration-200 ease-out hover:bg-surface-2 hover:text-text hover:shadow-[0_5px_14px_rgb(20_24_16_/_18%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:gap-1.5 sm:px-3 sm:text-xs xl:px-4 xl:text-sm"
          >
            <department.icon className="h-3.5 w-3.5 shrink-0 text-muted transition-colors group-hover:text-primary sm:h-4 sm:w-4" />
            <span className="hidden sm:inline">{department.name}</span>
          </motion.button>
        ))}
      </nav>
    </div>
  );

  const headerQuickActions = hideAppearanceControls ? null : (
    <div className={`${founderLanding ? 'founder-header-actions flex shrink-0 items-center gap-2 sm:gap-2.5' : 'flex shrink-0 items-center gap-1.5 sm:gap-2.5'}`}>
      <ThemeSwitcher
        triggerClassName={`flex items-center justify-center rounded-xl transition-colors ${
          founderLanding
            ? `founder-header-action h-9 w-9 ${darkMode ? 'text-text/70' : 'text-primary'}`
            : 'h-9 w-9 text-muted hover:bg-surface-2 hover:text-primary'
        }`}
        iconClassName={founderLanding ? 'founder-header-theme-icon h-5 w-5' : 'h-[18px] w-[18px]'}
      />

      <div className="relative">
        <button
          type="button"
          onClick={() => setNotifOpen(!notifOpen)}
          className={`relative flex items-center justify-center rounded-xl transition-colors ${
            founderLanding
              ? `founder-header-action h-9 w-9 ${darkMode ? 'text-text/70' : 'text-primary'}`
              : 'h-9 w-9 text-muted hover:bg-surface-2 hover:text-primary'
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
          <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-border bg-card shadow-xl shadow-bg/5">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <span className="text-xs font-bold text-foreground">
                Notifications <span className="text-muted">({unreadCount} unread)</span>
              </span>
              <button
                onClick={() => markAllNotificationsRead(currentEmployee.role === 'STAFF' ? currentEmployee.id : undefined)}
                className="text-[11px] font-semibold text-primary hover:underline"
              >
                Mark all read
              </button>
            </div>
            <div className="max-h-80 divide-y divide-border overflow-y-auto">
              {userNotifications.slice(0, 8).map((n) => (
                <div
                  key={n.id}
                  className={`p-3 text-xs transition-colors hover:bg-surface-2/60 ${
                    !n.isRead ? 'bg-accent-soft' : ''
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
                      {!n.isRead && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-danger" />}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-muted">{n.message}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-muted">
                      {n.createdBy && <span>By: <strong className="text-foreground">{n.createdBy}</strong></span>}
                      {n.priority && (
                        <span className="rounded bg-surface-2 px-1.5 py-0.5 font-bold text-text">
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
          className="flex h-9 w-9 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-primary lg:hidden"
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
          <p className="truncate text-[10px] font-medium uppercase tracking-[0.12em] text-muted">{sectionLabel}</p>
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
            className="flex items-center gap-2 rounded-xl border border-border bg-card py-1.5 pl-1.5 pr-2.5 text-xs transition-colors hover:border-primary/40 hover:bg-surface-2"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-[11px] font-bold text-primary-foreground">
              {initials || 'A'}
            </span>
            <span className="hidden max-w-[130px] truncate font-semibold text-foreground sm:inline">
              {currentEmployee.name}
            </span>
            <span className="hidden rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-muted sm:inline">
              {currentEmployee.id === 'ADMIN-001' ? 'ADMIN' : currentRole.replace('_', ' ')}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-muted" />
          </button>

          {roleOpen && (
            <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-border bg-card shadow-xl shadow-bg/5 sm:w-96">
              <div className="border-b border-border px-4 py-3">
                <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-foreground">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  Mock Role Simulation
                </div>
                <p className="mt-0.5 text-[10px] text-muted">
                  Visual UI role preview only (not real backend security). Directors are isolated from viewing each other.
                </p>
              </div>

              <div className="max-h-80 divide-y divide-border overflow-y-auto">
                {visibleRoleOptions.map((opt) => {
                  const selected = currentEmployee.id === opt.empId;
                  return (
                    <button
                      key={`${opt.empId}-${opt.label}`}
                      onClick={() => {
                        switchRole(opt.role, opt.empId);
                        setRoleOpen(false);
                        if (opt.empId === 'ADMIN-001') {
                          router.push('/');
                        }
                      }}
                      className={`flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-surface-2/60 ${
                        selected ? 'bg-accent-soft' : ''
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-bold text-foreground">{opt.name}</span>
                          <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                            {opt.label}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[10px] text-muted">
                          {opt.dept} • {opt.empId}
                        </p>
                      </div>
                      {selected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      </>
      )}

      {/* Live Notification Toast */}
      {activeToast && (
        <div className="fixed bottom-5 right-5 z-50 flex w-full max-w-sm items-start gap-3 rounded-2xl border border-border bg-card p-4 shadow-xl shadow-bg/10">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-primary">
            <Bell className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1 text-xs">
            <p className="truncate font-bold text-foreground">{activeToast.title}</p>
            <p className="mt-0.5 line-clamp-2 text-[11px] text-muted">{activeToast.message}</p>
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
              <button onClick={dismissToast} className="text-[11px] text-muted hover:text-foreground">
                Dismiss
              </button>
            </div>
          </div>
          <button
            onClick={dismissToast}
            className="rounded-lg p-1 text-muted transition-colors hover:bg-surface-2 hover:text-primary"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </header>
  );
}
