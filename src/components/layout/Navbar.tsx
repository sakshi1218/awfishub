'use client';

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Menu,
  Bell,
  ChevronDown,
  ShieldCheck,
  Check,
  Sun,
  Moon,
  X,
  GraduationCap,
  Lightbulb,
  Cpu,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { RoleType } from '@/types';
import { getNavigationEntry } from '@/lib/navigation';
import { useDashboardEntrance } from './DashboardEntranceContext';

interface NavbarProps {
  onMenuClick: () => void;
  founderLanding?: boolean;
}

export default function Navbar({ onMenuClick, founderLanding = false }: NavbarProps) {
  const {
    currentRole,
    currentEmployee,
    switchRole,
    darkMode,
    toggleDarkMode,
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
  const [otherOpen, setOtherOpen] = useState(false);
  const [dockMagnifications, setDockMagnifications] = useState([1, 1, 1, 1]);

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
    { name: 'Media', description: 'Manage media activities, content, campaigns and media funds.', href: '/media' },
    { name: 'Sales', description: 'Manage college visits, FDP sessions, clients, tie-ups and agreements.', href: '/sales' },
    { name: 'Technical Team', description: 'Manage software development, technical projects, bugs and tasks.', href: '/technical/dashboard' },
    { name: 'Accounts', description: 'Manage accounts information, funds and related records.', href: '/accounts' },
    { name: 'Podcast', description: 'Manage podcast episodes, guests and publishing workflows.', href: '/podcast' },
    { name: 'HR – Human Resources', description: 'Manage employee records, recruitment, attendance, leaves and HR operations.', href: '/hr' },
  ];

  const showPillarNavigation =
    (pathname === '/' || pathname === '/dashboard' || pathname.toLowerCase() === '/overview') &&
    currentRole === 'CHAIRPERSON';
  const verticalNavigation = showPillarNavigation && (
    <div
      className={founderLanding
        ? 'pointer-events-auto relative flex w-fit max-w-full items-center justify-center'
        : 'absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 items-center 2xl:flex'}
      onKeyDown={(event) => { if (event.key === 'Escape') setOtherOpen(false); }}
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
        onMouseLeave={() => setDockMagnifications([1, 1, 1, 1])}
      >
        {[
          { id: 'education', label: 'Education', icon: GraduationCap },
          { id: 'innovation', label: 'Innovation', icon: Lightbulb },
          { id: 'ai-it-solutions', label: 'AI IT Solutions', icon: Cpu },
        ].map((vertical, index) => (
          <motion.button
            key={vertical.id}
            type="button"
            data-dock-button
            animate={getDockMotion(index)}
            whileTap={{ scale: 0.96, y: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 24 }}
            onClick={() => {
              setOtherOpen(false);
              if (vertical.id === 'education') {
                router.push('/tasks');
                return;
              }
              window.dispatchEvent(new CustomEvent('founder:open-vertical', { detail: vertical.id }));
            }}
            className="group flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-2.5 text-[11px] font-medium text-muted-foreground transition-[background-color,color,box-shadow] duration-200 ease-out hover:bg-[#171817] hover:text-white hover:shadow-[0_5px_14px_rgb(20_24_16_/_18%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:gap-1.5 sm:px-3 sm:text-xs xl:px-4 xl:text-sm"
          >
            <vertical.icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary sm:h-4 sm:w-4" />
            <span className="hidden sm:inline">{vertical.label}</span>
            <span className="sm:hidden">{vertical.id === 'ai-it-solutions' ? 'AI IT' : vertical.label}</span>
          </motion.button>
        ))}
        <motion.button
          type="button"
          data-dock-button
          aria-haspopup="true"
          aria-expanded={otherOpen}
          aria-controls="other-departments-menu"
          animate={getDockMotion(3)}
          whileTap={{ scale: 0.96, y: 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          onClick={() => setOtherOpen((open) => !open)}
          className={`group flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-2.5 text-[11px] font-medium transition-[background-color,color,box-shadow] duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:gap-1.5 sm:px-3 sm:text-xs xl:px-4 xl:text-sm ${otherOpen ? 'bg-[#171817] text-white shadow-[0_5px_14px_rgb(20_24_16_/_18%)]' : 'text-muted-foreground hover:bg-[#171817] hover:text-white hover:shadow-[0_5px_14px_rgb(20_24_16_/_18%)]'}`}
        >
          <span>Other</span>
          <ChevronDown className={`h-4 w-4 transition-transform duration-200 group-hover:text-primary ${otherOpen ? 'rotate-180 text-primary' : ''}`} />
        </motion.button>
      </nav>

      <AnimatePresence>
        {otherOpen && (
          <motion.div
            id="other-departments-menu"
            initial={{ opacity: 0, x: '-50%', y: 8, scale: 0.98 }}
            animate={{ opacity: 1, x: '-50%', y: 0, scale: 1 }}
            exit={{ opacity: 0, x: '-50%', y: 6, scale: 0.98 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="absolute left-1/2 top-[calc(100%+12px)] z-50 w-[min(92vw,52rem)] overflow-hidden rounded-3xl border border-white/10 bg-[#20231f]/95 text-white shadow-[0_24px_64px_rgba(0,0,0,0.28)] backdrop-blur-2xl"
          >
            <div className="border-b border-white/10 px-6 py-5 sm:px-8">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/55">Other departments</p>
            </div>
            <div className="grid gap-x-10 gap-y-1 p-4 sm:grid-cols-2 sm:p-6">
              {otherDepartments.map((department) => (
                <Link
                  key={department.href}
                  href={department.href}
                  onClick={() => setOtherOpen(false)}
                  className="group rounded-2xl px-4 py-3 transition-colors hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="block text-sm font-medium text-white transition-colors group-hover:text-primary sm:text-base">{department.name}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-white/60 sm:text-sm">{department.description}</span>
                </Link>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );

  return (
    <header className={founderLanding
      ? 'pointer-events-none fixed inset-x-0 top-0 z-30 flex w-full items-start justify-center px-3 pt-8'
      : 'sticky top-0 z-30 flex h-[88px] items-center justify-between gap-3 border-b border-border/80 bg-card/90 px-4 backdrop-blur-lg sm:px-6 lg:px-8'}
    >
      {founderLanding ? verticalNavigation : (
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
        <button
          onClick={toggleDarkMode}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-accent hover:text-primary"
          title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {darkMode ? <Sun className="h-[18px] w-[18px] text-amber-400" /> : <Moon className="h-[18px] w-[18px]" />}
        </button>

        {/* Notifications */}
        <div className="relative">
          <button
            onClick={() => setNotifOpen(!notifOpen)}
            className="relative flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-accent hover:text-primary"
            title="Notifications"
          >
            <Bell className="h-[18px] w-[18px]" />
            {unreadCount > 0 && (
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold text-destructive-foreground ring-2 ring-card">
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
              {currentEmployee.name}
            </span>
            <span className="hidden rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground sm:inline">
              {currentEmployee.id === 'ADMIN-001' ? 'ADMIN' : currentRole.replace('_', ' ')}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </button>

          {roleOpen && (
            <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-border bg-card shadow-xl shadow-slate-900/5 sm:w-96">
              <div className="border-b border-border px-4 py-3">
                <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-foreground">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  Mock Role Simulation
                </div>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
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
                      className={`flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-muted/60 ${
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
