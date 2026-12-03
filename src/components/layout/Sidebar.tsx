'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  CheckSquare,
  ListTodo,
  Users,
  GitFork,
  Megaphone,
  BookOpen,
  Building2,
  CalendarDays,
  BriefcaseBusiness,
  HardDrive,
  Bell,
  Settings,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  BadgeDollarSign,
  FileCheck2,
  FileText,
  Receipt,
  Wallet,
  ShoppingCart,
  UserRound,
  FileBarChart,
  CheckCircle2,
  Landmark,
  ArrowLeft,
  Clock3,
  ShieldCheck,
  Lightbulb,
  Code2,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';

interface SidebarProps {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  showBusinessPillarsSidebar: boolean;
  showAccountsSidebar: boolean;
}

export default function Sidebar({
  collapsed,
  setCollapsed,
  mobileOpen,
  setMobileOpen,
  showBusinessPillarsSidebar,
  showAccountsSidebar,
}: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { currentEmployee, isChairperson, isDirector, isOperationHead, notifications } = useApp();
  const unreadCount = notifications.filter(
    (n) => (!n.userId || n.userId === currentEmployee.id) && !n.isRead
  ).length;
  const isAdmin = currentEmployee.id === 'ADMIN-001';
  const useAdminConsoleSidebar = isAdmin && pathname !== '/tasks';
  const accountsNavItems = [
    { label: 'Executive Overview', section: 'OVERVIEW', icon: Building2 },
    { label: 'Department Budgets', section: 'BUDGETS', icon: Wallet },
    { label: 'Purchases & Costing', section: 'PURCHASES', icon: ShoppingCart },
    { label: 'Employee Allowances', section: 'ALLOWANCES', icon: UserRound },
    { label: 'Rent Management', section: 'RENT', icon: Landmark },
    { label: 'Expense Claims', section: 'CLAIMS', icon: Receipt },
    { label: 'Recurring Bills', section: 'BILLS', icon: BadgeDollarSign },
    { label: 'Approvals', section: 'APPROVALS', icon: CheckCircle2 },
    { label: 'Reports', section: 'REPORTS', icon: FileBarChart },
    { label: 'GST Repository', section: 'GST', icon: FileCheck2 },
    { label: 'TDS Filing', section: 'TDS', icon: FileCheck2 },
  ] as const;
  const [activeAccountsSection, setActiveAccountsSection] = React.useState('OVERVIEW');

  const navItems = [
    { label: 'MindLyft Verticals', href: '/overview', icon: LayoutDashboard, visible: true },
    { label: 'My Tasks', href: '/my-tasks', icon: ListTodo, visible: !isChairperson },
    { label: 'My Attendance', href: '/attendance', icon: Clock3, visible: !isChairperson },
    { label: 'My Leave', href: '/leave', icon: CalendarDays, visible: !isChairperson },
    { label: 'Task Management', href: '/tasks', icon: CheckSquare, visible: isChairperson || isDirector || isOperationHead },
    { label: 'Employees', href: '/employees', icon: Users, visible: true },
    { label: 'Department Dashboard', href: '/departments', icon: Building2, visible: true },
    { label: 'Organization Chart', href: '/organization', icon: GitFork, visible: true },
    { label: 'Workshops', href: '/campaigns', icon: Megaphone, visible: true },
    { label: 'LMS Dashboard', href: '/learning/dashboard', icon: BookOpen, visible: true },
    { label: 'Placement Drives', href: '/placement-drives', icon: BriefcaseBusiness, visible: isChairperson },
    { label: 'Events & Expos', href: '/events', icon: CalendarDays, visible: true },
    {
      label: 'Assets',
      href: '/assets',
      icon: HardDrive,
      badge: isChairperson ? 'Full' : 'My Assets',
      visible: true,
    },
    {
      label: 'Notifications',
      href: '/notifications',
      icon: Bell,
      badge: unreadCount > 0 ? String(unreadCount) : undefined,
      visible: true,
    },
    { label: 'Settings & Roles', href: '/settings', icon: Settings, visible: true },
  ];
  const adminNavSections: { title: string; items: typeof navItems }[] = [
    {
      title: 'Admin Console',
      items: [
        { label: 'Admin Dashboard', href: '/', icon: LayoutDashboard, visible: true },
        { label: 'Employee Access', href: '/admin', icon: ShieldCheck, visible: true },
        { label: 'System Settings', href: '/settings', icon: Settings, visible: true },
      ],
    },
    {
      title: 'Company Pillars',
      items: [
        { label: 'Education', href: '/education', icon: BookOpen, visible: true },
        { label: 'Innovation', href: '/innovation', icon: Lightbulb, visible: true },
        { label: 'AI IT Solutions', href: '/tech', icon: Code2, visible: true },
      ],
    },
    {
      title: 'Workspaces',
      items: [
        { label: 'Media', href: '/media', icon: Megaphone, visible: true },
        { label: 'Sales', href: '/sales', icon: ShoppingCart, visible: true },
        { label: 'Technical Team', href: '/technical/dashboard', icon: HardDrive, visible: true },
        { label: 'Accounts', href: '/accounts', icon: BadgeDollarSign, visible: true },
        { label: 'HR', href: '/hr', icon: Users, visible: true },
      ],
    },
  ];
  const employeeNavItems = [
    { label: 'Overview', href: '/dashboard', icon: LayoutDashboard, visible: true },
    { label: 'My Profile', href: '/my-profile', icon: UserRound, visible: true },
    { label: 'My Attendance', href: '/attendance', icon: Clock3, visible: true },
    { label: 'My Leave', href: '/leave', icon: CalendarDays, visible: true },
    { label: 'My Tasks', href: '/my-tasks', icon: ListTodo, visible: true },
    { label: 'My Projects', href: '/my-projects', icon: BriefcaseBusiness, visible: true },
    { label: 'My Meetings', href: '/meetings', icon: CalendarDays, visible: true },
    { label: 'My Documents', href: '/documents', icon: FileText, visible: true },
    { label: 'My Learning', href: '/my-learning', icon: BookOpen, visible: true },
    { label: 'My Reports', href: '/my-reports', icon: FileBarChart, visible: true },
    { label: 'Notifications', href: '/notifications', icon: Bell, visible: true },
  ];
  const overviewNavItems: typeof navItems = [
    { label: 'MindLyft Verticals', href: '/overview', icon: LayoutDashboard, visible: true },
    { label: 'MindLyft Employee', href: '/overall-employees', icon: Users, visible: isChairperson },
  ];
  const isPodcastWorkspace = pathname === '/podcast' || pathname.startsWith('/podcast/');
  const isEmployee = currentEmployee.role === 'STAFF';
  React.useEffect(() => {
    if (showAccountsSidebar) setActiveAccountsSection('OVERVIEW');
  }, [pathname, showAccountsSidebar]);
  const useWorkspaceSidebar = showBusinessPillarsSidebar || isPodcastWorkspace;
  const displayedNavItems = useAdminConsoleSidebar
    ? []
    : isEmployee
    ? employeeNavItems
    : useWorkspaceSidebar
    ? overviewNavItems
    : navItems.filter((item) => !isAdmin || item.href !== '/overview');

  const renderNavItem = (item: (typeof navItems)[number]) => {
    const Icon = item.icon;
    const isActive =
      item.href === '/'
        ? pathname === '/' || pathname === '/dashboard'
        : item.href === '/overview'
        ? pathname === '/' || pathname === '/dashboard' || pathname === '/overview'
        : pathname === item.href || pathname.startsWith(item.href + '/');

    return (
      <Link
        key={item.label}
        href={item.href}
        onClick={() => setMobileOpen(false)}
        onMouseEnter={() => router.prefetch(item.href)}
        onFocus={() => router.prefetch(item.href)}
        title={collapsed ? item.label : undefined}
        className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-all duration-200 ${
          isActive
            ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/25'
            : 'text-slate-600 dark:text-slate-300 hover:bg-accent hover:text-accent-foreground'
        }`}
      >
        <Icon
          className={`h-[18px] w-[18px] shrink-0 transition-colors ${
            isActive ? 'text-primary-foreground' : 'text-slate-400 group-hover:text-primary'
          }`}
        />
        {!collapsed && (
          <div className="flex flex-1 items-center justify-between gap-2 min-w-0">
            <span className="truncate">{item.label}</span>
            {item.badge && (
              <span
                className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                  isActive
                    ? 'bg-white/20 text-white'
                    : 'bg-accent text-accent-foreground'
                }`}
              >
                {item.badge}
              </span>
            )}
          </div>
        )}
      </Link>
    );
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-border bg-card transition-all duration-300 ease-in-out ${
          collapsed ? 'w-[76px]' : 'w-[264px]'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-border ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!collapsed ? (
            <Link href="/" className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-violet-600 via-purple-500 to-blue-500 text-sm font-black text-white shadow-sm shadow-primary/30">
                A
              </div>
              <div className="min-w-0 leading-tight">
                <span className="flex items-center gap-1.5 text-sm font-extrabold tracking-tight text-foreground">
                  <span className="truncate">AWFIS HUB</span>
                  <span className="rounded bg-accent px-1.5 py-0.5 text-[9px] font-semibold text-accent-foreground">
                    MindLyft
                  </span>
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {isAdmin ? 'Admin Control Center' : 'Enterprise Operations'}
                </span>
              </div>
            </Link>
          ) : (
            <Link
              href="/"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-violet-600 via-purple-500 to-blue-500 text-sm font-black text-white shadow-sm shadow-primary/30"
            >
              A
            </Link>
          )}

          {!collapsed && (
            <button
              onClick={() => setCollapsed(!collapsed)}
              className="hidden h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-primary lg:flex"
              title="Collapse sidebar"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Nav List */}
        <nav className="custom-scrollbar flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {!collapsed && !useAdminConsoleSidebar && (
            <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
              {showAccountsSidebar ? 'Accounts' : isEmployee ? 'Employee Workspace' : useWorkspaceSidebar ? 'Workspace' : 'Main Menu'}
            </p>
          )}

          {showAccountsSidebar && (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                router.push('/overview');
              }}
              title={collapsed ? 'Back to workspace' : undefined}
              className="mb-2 flex w-full items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-left text-[13px] font-semibold text-slate-600 transition-colors hover:bg-accent hover:text-primary dark:text-slate-300"
            >
              <ArrowLeft className="h-[18px] w-[18px] shrink-0" />
              {!collapsed && <span>Back to workspace</span>}
            </button>
          )}

          {useAdminConsoleSidebar ? adminNavSections.map((section) => (
            <div key={section.title} className="space-y-1">
              {!collapsed && (
                <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
                  {section.title}
                </p>
              )}
              {section.items.map(renderNavItem)}
            </div>
          )) : showAccountsSidebar ? accountsNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeAccountsSection === item.section;
            return (
              <button
                key={item.section}
                type="button"
                onClick={() => {
                  setActiveAccountsSection(item.section);
                  window.dispatchEvent(new CustomEvent('accounts-section-change', { detail: item.section }));
                  setMobileOpen(false);
                }}
                title={collapsed ? item.label : undefined}
                aria-current={isActive ? 'page' : undefined}
                className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium transition-all duration-200 ${
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/25'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-accent hover:text-accent-foreground'
                }`}
              >
                <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-primary-foreground' : 'text-slate-400 group-hover:text-primary'}`} />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          }) : displayedNavItems.filter((item) => item.visible).map(renderNavItem)}

          {collapsed && (
            <button
              onClick={() => setCollapsed(false)}
              className="mt-2 flex w-full items-center justify-center rounded-xl py-2.5 text-muted-foreground transition-colors hover:bg-accent hover:text-primary"
              title="Expand sidebar"
            >
              <ChevronRight className="h-[18px] w-[18px]" />
            </button>
          )}
        </nav>

        {!collapsed && (
          <div className="shrink-0 border-t border-border p-3">
            <div className="flex items-center justify-center gap-1.5 rounded-lg bg-muted/60 py-2 text-[11px] font-medium text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span>MindLyft · Mock UI State</span>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
