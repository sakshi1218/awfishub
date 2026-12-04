'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Menu,
  Bell,
  ChevronDown,
  ShieldCheck,
  Check,
  Sun,
  Moon,
  X,
  Search,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { RoleType } from '@/types';
import { getNavigationEntry } from '@/lib/navigation';
import { usePermissionStore, MODULES, canViewModule } from '@/lib/permissions';

interface NavbarProps {
  onMenuClick: () => void;
}

export default function Navbar({ onMenuClick }: NavbarProps) {
  const {
    currentRole,
    currentEmployee,
    employees,
    switchRole,
    switchEmployee,
    darkMode,
    toggleDarkMode,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    activeToast,
    dismissToast,
  } = useApp();
  const { store } = usePermissionStore();

  const pathname = usePathname();
  const router = useRouter();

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
  const [roleSearch, setRoleSearch] = useState('');

  const unreadCount = userNotifications.filter((n) => !n.isRead).length;

  const pageEntry = getNavigationEntry(pathname);
  const employeePageTitles: Record<string, string> = {
    '/my-profile': 'My Profile',
    '/my-projects': 'My Projects',
    '/my-learning': 'My Learning',
  };
  const pageTitle =
    pageEntry?.label ??
    employeePageTitles[pathname] ??
    (pathname === '/' || pathname === '/dashboard'
      ? 'Overview'
      : pathname.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') ?? 'Dashboard');
  const sectionLabel = pageEntry?.section ?? 'AWFIS HUB';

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
    isAdminOption?: boolean;
  }[] = [
    { role: 'CHAIRPERSON', label: 'Administrator', name: 'Administrator', empId: 'ADMIN-001', dept: 'Full system access & permissions', isAdminOption: true },
    { role: 'CHAIRPERSON', label: 'Founder', name: 'Pooja Ahire', empId: 'AWF-EMP-001', dept: 'Executive Board' },
    ...employees
      .filter((emp) => emp.id !== 'AWF-EMP-001' && emp.id !== 'ADMIN-001')
      .map((emp) => ({
        role: emp.role,
        label: emp.designation,
        name: emp.name,
        empId: emp.id,
        dept: emp.department,
      })),
  ];

  // Enforce Director isolation in the switcher: when viewing as a Director, hide other Directors
  const visibleRoleOptions = roleOptions.filter((opt) => {
    if (currentRole === 'DIRECTOR' && opt.role === 'DIRECTOR' && opt.empId !== currentEmployee.id) {
      return false;
    }
    const q = roleSearch.trim().toLowerCase();
    if (!q) return true;
    return `${opt.name} ${opt.label} ${opt.empId} ${opt.dept}`.toLowerCase().includes(q);
  });

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-card/80 px-4 backdrop-blur-xl lg:px-6">
      {/* Left: Menu + page context */}
      <div className="flex min-w-0 items-center gap-3">
        <button
          onClick={onMenuClick}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-accent hover:text-primary lg:hidden"
          aria-label="Toggle Menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <span className="hidden sm:inline">{sectionLabel}</span>
            <span className="hidden sm:inline text-muted-foreground/50">/</span>
          </div>
          <h1 className="truncate text-[15px] font-bold leading-tight tracking-tight text-foreground">
            {pageTitle}
          </h1>
        </div>
      </div>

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
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white ring-2 ring-card">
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
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-tr from-violet-600 to-blue-500 text-[11px] font-bold text-white">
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
                  Admin & Employee Login Simulation
                </div>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  Switch between Administrator, Founder, or any Employee to preview their assigned access.
                </p>
                <div className="relative mt-2">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={roleSearch}
                    onChange={(e) => setRoleSearch(e.target.value)}
                    placeholder="Find employee or role..."
                    className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-2.5 text-xs outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="max-h-80 divide-y divide-border overflow-y-auto">
                {visibleRoleOptions.map((opt) => {
                  const selected = currentEmployee.id === opt.empId;
                  const perm = store.permissions[opt.empId];
                  const modCount =
                    opt.empId === 'ADMIN-001' || opt.empId === 'AWF-EMP-001'
                      ? 'All'
                      : `${MODULES.filter((m) => canViewModule(perm, m)).length} mods`;

                  return (
                    <button
                      key={`${opt.empId}-${opt.label}`}
                      onClick={() => {
                        if (opt.empId === 'ADMIN-001' || opt.empId === 'AWF-EMP-001') {
                          switchRole(opt.role, opt.empId);
                        } else {
                          switchEmployee(opt.empId);
                        }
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
                          {opt.dept} · {opt.empId} · {modCount}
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
