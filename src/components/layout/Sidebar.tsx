'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion, useReducedMotion } from 'framer-motion';
import {
  LayoutDashboard,
  House,
  CheckSquare,
  ListTodo,
  Users,
  GitFork,
  Megaphone,
  BookOpen,
  Building2,
  CalendarDays,
  BriefcaseBusiness,
  GraduationCap,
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
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useDashboardPresentation } from '@/context/useDashboardPresentation';
import { useAuth } from '@/context/AuthContext';
import { EMPLOYEE_DASHBOARD_REFRESH_EVENT } from '@/lib/employee-dashboard';

interface SidebarProps {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  hovered: boolean;
  setHovered: (hovered: boolean) => void;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  showBusinessPillarsSidebar: boolean;
  showAccountsSidebar: boolean;
}

export default function Sidebar({
  collapsed,
  setCollapsed,
  hovered,
  setHovered,
  mobileOpen,
  setMobileOpen,
  showBusinessPillarsSidebar,
  showAccountsSidebar,
}: SidebarProps) {
  const shouldReduceMotion = useReducedMotion();
  const pathname = usePathname();
  const router = useRouter();
  const { notifications } = useApp();
  const { identity, status: authStatus } = useAuth();
  // M14: navigation variant comes from the real identity (verified mapping) unless a demo preview is active.
  // Unmapped real roles get the least-privileged variant. Visibility is not authorization: APIs check every request.
  const {
    founderDashboard: isFounderDashboard,
    founderExperience: isChairperson,
    directorExperience: isDirector,
    operationHeadExperience: isOperationHead,
    adminConsole: isAdmin,
    adminWorkspace,
    hrWorkspace,
    trainerWorkspace,
    employeeWorkspace,
    mode,
    staffWorkspace: isEmployee,
    notificationOwnerId,
  } = useDashboardPresentation();
  const useAdminConsoleSidebar = isAdmin && pathname !== '/tasks';
  const useVerifiedAdminSidebar = adminWorkspace && mode === 'real';
  const useVerifiedEmployeeSidebar = employeeWorkspace && mode === 'real';
  const canSeeAcademicSetup = mode === 'real' && authStatus === 'signed-in' && identity?.eligible === true && identity.roles.includes('FOUNDER');
  const [employeeUnreadCount, setEmployeeUnreadCount] = React.useState(0);
  React.useEffect(() => {
    if (!useVerifiedEmployeeSidebar || authStatus !== 'signed-in' || identity?.eligible !== true || identity.capabilities['notifications.view_own']?.includes('OWN') !== true) {
      setEmployeeUnreadCount(0);
      return;
    }
    let active = true;
    const refreshUnread = async () => {
      try {
        const response = await fetch('/api/notifications?unread=true&page=1&pageSize=1', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
        const body = await response.json().catch(() => null);
        if (active) setEmployeeUnreadCount(response.ok && Number.isInteger(body?.unread) ? body.unread : 0);
      } catch { if (active) setEmployeeUnreadCount(0); }
    };
    void refreshUnread();
    window.addEventListener(EMPLOYEE_DASHBOARD_REFRESH_EVENT, refreshUnread);
    return () => { active = false; window.removeEventListener(EMPLOYEE_DASHBOARD_REFRESH_EVENT, refreshUnread); };
  }, [authStatus, identity, useVerifiedEmployeeSidebar]);
  const unreadCount = useVerifiedEmployeeSidebar ? employeeUnreadCount : notifications.filter(
    (n) => (!n.userId || n.userId === notificationOwnerId) && !n.isRead
  ).length;
  const expanded = !collapsed || (!useVerifiedAdminSidebar && hovered) || mobileOpen;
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
    { label: 'Home', href: '/', icon: House, visible: true },
    { label: 'My Tasks', href: '/my-tasks', icon: ListTodo, visible: !isChairperson },
    { label: 'My Attendance', href: '/attendance', icon: Clock3, visible: !isChairperson },
    { label: 'My Leave', href: '/leave', icon: CalendarDays, visible: !isChairperson },
    { label: 'Education Overview', href: '/education/overview', icon: GraduationCap, visible: true },
    { label: 'Task Management', href: '/tasks', icon: CheckSquare, visible: isChairperson || isDirector || isOperationHead },
    { label: 'Employees', href: '/employees', icon: Users, visible: true },
    { label: 'HR', href: '/hr', icon: Users, visible: isChairperson },
    { label: 'Organization Chart', href: '/organization', icon: GitFork, visible: true },
    { label: 'Department Dashboard', href: '/departments', icon: Building2, visible: true },
    { label: 'Sales Oversight', href: '/sales', icon: ShoppingCart, visible: isChairperson },
    { label: 'Academic Setup', href: '/education/academic-setup', icon: BookOpen, visible: canSeeAcademicSetup },
    { label: 'LMS Dashboard', href: '/learning/dashboard', icon: BookOpen, visible: true },
    { label: 'FDP & STP', href: '/fdp-sessions', icon: GraduationCap, visible: isFounderDashboard },
    { label: 'Workshops', href: '/campaigns', icon: Megaphone, visible: true },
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
  const navSections: { title: string; items: typeof navItems }[] = [
    { title: 'Home', items: navItems.filter((item) => item.label === 'Home') },
    { title: 'Work Management', items: navItems.filter((item) => ['Education Overview', 'Task Management'].includes(item.label)) },
    { title: 'People & Organization', items: navItems.filter((item) => ['Employees', 'HR', 'Organization Chart', 'Department Dashboard'].includes(item.label)) },
    { title: 'Oversight', items: navItems.filter((item) => item.label === 'Sales Oversight') },
    { title: 'Learning & Development', items: navItems.filter((item) => ['Academic Setup', 'LMS Dashboard', 'Workshops'].includes(item.label)) },
    { title: 'Programs & Opportunities', items: navItems.filter((item) => ['FDP & STP', 'Placement Drives', 'Events & Expos'].includes(item.label)) },
    { title: 'Resources', items: navItems.filter((item) => item.label === 'Assets') },
    { title: 'System', items: navItems.filter((item) => ['Notifications', 'Settings & Roles'].includes(item.label)) },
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
        { label: 'Education', href: '/education/overview', icon: GraduationCap, visible: true },
        { label: 'Education Management', href: '/education', icon: BookOpen, visible: true },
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
  const realAdminNavSections: { title: string; items: typeof navItems }[] = [
    {
      title: 'Administrator',
      items: [
        { label: 'Overview', href: '/admin', icon: LayoutDashboard, visible: true },
        { label: 'User Directory', href: '/admin/users', icon: Users, visible: true },
        { label: 'Departments', href: '/admin/departments', icon: Building2, visible: true },
        { label: 'Roles & Access', href: '/admin/roles', icon: ShieldCheck, visible: true },
        { label: 'Audit History', href: '/admin/audit', icon: FileText, visible: true },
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
  const verifiedEmployeeNavItems: typeof navItems = [
    { label: 'Dashboard', href: '/employee/workspace', icon: LayoutDashboard, visible: true },
    { label: 'My Profile', href: '/employee/workspace/profile', icon: UserRound, visible: true },
    { label: 'Attendance', href: '/employee/workspace/attendance', icon: Clock3, visible: true },
    { label: 'Leave Management', href: '/employee/workspace/leave', icon: CalendarDays, visible: true },
    { label: 'Daily Work Reports', href: '/employee/workspace/reports', icon: FileBarChart, visible: true },
    { label: 'My Tasks', href: '/employee/workspace/tasks', icon: ListTodo, visible: true },
    { label: 'Meetings', href: '/employee/workspace/meetings', icon: CalendarDays, visible: true },
    { label: 'Notifications', href: '/employee/workspace/notifications', icon: Bell, visible: true, badge: unreadCount > 0 ? String(unreadCount) : undefined },
  ];
  const hrNavItems: typeof navItems = [
    { label: 'HR Dashboard', href: '/hr/workspace', icon: LayoutDashboard, visible: true },
    { label: 'Reports', href: '/hr/workspace/reports', icon: FileBarChart, visible: true },
    { label: 'Employees', href: '/hr/workspace/employees', icon: Users, visible: true },
    { label: 'Onboarding', href: '/hr/workspace/onboarding', icon: UserRound, visible: true },
    { label: 'Attendance', href: '/hr/workspace/attendance', icon: Clock3, visible: true },
    { label: 'Leave Management', href: '/hr/workspace/leave', icon: CalendarDays, visible: true },
    { label: 'Documents', href: '/hr/workspace/documents', icon: FileText, visible: true },
  ];
  const trainerNavItems: typeof navItems = [
    { label: 'Trainer Overview', href: '/', icon: GraduationCap, visible: true },
    { label: 'My Tasks', href: '/my-tasks', icon: ListTodo, visible: true },
    { label: 'My Attendance', href: '/attendance', icon: Clock3, visible: true },
    { label: 'My Leave', href: '/leave', icon: CalendarDays, visible: true },
  ];
  const overviewNavItems: typeof navItems = [
    { label: 'Home', href: '/overview', icon: House, visible: true },
    { label: 'MindLyft Employee', href: '/overall-employees', icon: Users, visible: isChairperson },
  ];
  const isPodcastWorkspace = pathname === '/podcast' || pathname.startsWith('/podcast/');
  React.useEffect(() => {
    if (showAccountsSidebar) setActiveAccountsSection('OVERVIEW');
  }, [pathname, showAccountsSidebar]);
  const useWorkspaceSidebar = showBusinessPillarsSidebar || isPodcastWorkspace;
  const displayedNavItems = useAdminConsoleSidebar || useVerifiedAdminSidebar
    ? []
    : hrWorkspace
    ? hrNavItems
    : trainerWorkspace
    ? trainerNavItems
    : useVerifiedEmployeeSidebar
    ? verifiedEmployeeNavItems
    : isEmployee
    ? employeeNavItems
    : useWorkspaceSidebar
    ? overviewNavItems
    : navItems.filter((item) => !isAdmin || item.href !== '/overview');

  const renderNavItem = (item: (typeof navItems)[number]) => {
    const Icon = item.icon;
    const isActive =
      useVerifiedAdminSidebar && item.href === '/admin'
        ? pathname === '/admin' || pathname === '/' || pathname === '/dashboard' || pathname === '/overview'
        : useVerifiedEmployeeSidebar && item.href === '/employee/workspace'
        ? pathname === '/employee/workspace'
        : item.href === '/'
        ? pathname === '/' || pathname === '/dashboard' || pathname === '/overview'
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
        title={!expanded ? item.label : undefined}
        aria-label={useVerifiedAdminSidebar ? item.label : undefined}
        aria-current={useVerifiedAdminSidebar && isActive ? 'page' : undefined}
        className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-all duration-200 ${
          isActive
            ? 'bg-primary text-primary-foreground shadow-sm shadow-black/10'
            : 'text-slate-600 dark:text-slate-300 hover:bg-muted hover:text-foreground'
        }${useVerifiedAdminSidebar ? ' focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card' : ''}`}
      >
        <Icon
          className={`h-[18px] w-[18px] shrink-0 transition-colors ${
            isActive ? 'text-primary-foreground' : 'text-slate-400 group-hover:text-primary'
          }`}
        />
        <div className="sidebar-label flex min-w-0 items-center justify-between gap-2">
          <span className="truncate">{item.label}</span>
          {item.badge && (
            <span
              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                isActive
                  ? 'bg-white/15 text-primary-foreground'
                  : 'bg-accent/70 text-accent-foreground'
              }`}
            >
              {item.badge}
            </span>
          )}
        </div>
      </Link>
    );
  };

  return (
    <>
      <motion.div
        initial={false}
        animate={{ opacity: mobileOpen ? 1 : 0 }}
        transition={{ duration: shouldReduceMotion ? 0 : 0.22, ease: 'easeOut' }}
        aria-hidden={useVerifiedAdminSidebar ? true : !mobileOpen}
        className={`fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-sm lg:hidden ${
          mobileOpen ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
        onClick={() => setMobileOpen(false)}
      />

      <motion.aside
        id={useVerifiedAdminSidebar ? 'admin-workspace-sidebar' : undefined}
        role={useVerifiedAdminSidebar && mobileOpen ? 'dialog' : undefined}
        aria-modal={useVerifiedAdminSidebar && mobileOpen ? true : undefined}
        aria-label={useVerifiedAdminSidebar ? 'Administrator navigation' : undefined}
        tabIndex={useVerifiedAdminSidebar && mobileOpen ? -1 : undefined}
        initial={false}
        animate={{ width: expanded ? 248 : 72 }}
        transition={{
          width: shouldReduceMotion
            ? { duration: 0 }
            : { type: 'spring', stiffness: 320, damping: 34, mass: 0.85 },
        }}
        onMouseEnter={() => { if (!useVerifiedAdminSidebar) setHovered(true); }}
        onMouseLeave={() => setHovered(false)}
        className={`sidebar-shell fixed inset-y-0 left-0 z-40 flex flex-col border-r border-border/80 bg-card ${
          expanded ? 'sidebar-shell-expanded' : ''
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}${useVerifiedAdminSidebar && !mobileOpen ? ' invisible lg:visible' : ''}`}
      >
        {/* Brand */}
        <div
          className={`flex h-[68px] shrink-0 items-center border-b border-border/80 ${
            expanded ? 'justify-between px-4' : 'justify-center px-2'
          }`}
        data-admin-workspace={useVerifiedAdminSidebar ? 'true' : undefined}
        >
          {expanded ? (
            <Link href="/" onClick={useVerifiedAdminSidebar ? () => setMobileOpen(false) : undefined} className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground">
                A
              </div>
              <div className="min-w-0 leading-tight">
                <span className="flex items-center gap-1.5 text-sm font-extrabold tracking-tight text-foreground">
                  <span className="truncate">AwfisHub</span>
                  <span className="rounded bg-accent px-1.5 py-0.5 text-[9px] font-semibold text-accent-foreground">
                    MindLyft
                  </span>
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {useVerifiedAdminSidebar ? 'Administration' : isAdmin ? 'Admin Control Center' : 'Enterprise Operations'}
                </span>
              </div>
            </Link>
          ) : (
            <Link
              href="/"
              aria-label="AwfisHub"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground"
            >
              A
            </Link>
          )}

          {useVerifiedAdminSidebar && mobileOpen && (
            <button type="button" data-admin-drawer-close aria-label="Close navigation" onClick={() => setMobileOpen(false)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden">
              <X aria-hidden="true" className="h-5 w-5" />
            </button>
          )}
          {expanded && !useVerifiedAdminSidebar && (
            <button
              onClick={() => setCollapsed(!collapsed)}
              className="hidden h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-primary lg:flex"
              title={collapsed ? 'Pin sidebar open' : 'Collapse sidebar'}
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          )}
        </div>

        {/* Nav List */}
        <nav aria-label={useVerifiedAdminSidebar ? 'Administrator pages' : undefined} className="custom-scrollbar flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {expanded && !useAdminConsoleSidebar && !useVerifiedAdminSidebar && (useWorkspaceSidebar || isEmployee || showAccountsSidebar) && (
            <p className="sidebar-section-label px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
              {showAccountsSidebar ? 'Accounts' : isEmployee ? 'Employee Workspace' : useWorkspaceSidebar ? 'Workspace' : 'Main Menu'}
            </p>
          )}

          {showAccountsSidebar && !useVerifiedAdminSidebar && (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                router.push('/overview');
              }}
              title={!expanded ? 'Back to workspace' : undefined}
              className="mb-2 flex w-full items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-left text-[13px] font-semibold text-slate-600 transition-colors hover:bg-accent hover:text-primary dark:text-slate-300"
            >
              <ArrowLeft className="h-[18px] w-[18px] shrink-0" />
              <span className="sidebar-label">Back to workspace</span>
            </button>
          )}

          {useVerifiedAdminSidebar ? realAdminNavSections.map((section) => (
            <div key={section.title} className="space-y-1">
              {expanded && (
                <p className="px-3 pb-2 text-xs font-medium text-muted-foreground">
                  {section.title}
                </p>
              )}
              {section.items.map(renderNavItem)}
            </div>
          )) : useAdminConsoleSidebar ? adminNavSections.map((section) => (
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
                title={!expanded ? item.label : undefined}
                aria-current={isActive ? 'page' : undefined}
                className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium transition-all duration-200 ${
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-sm shadow-purple-900/20'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-muted hover:text-foreground'
                }`}
              >
                <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-primary-foreground' : 'text-slate-400 group-hover:text-primary'}`} />
                <span className="sidebar-label truncate">{item.label}</span>
              </button>
            );
          }) : useWorkspaceSidebar || isEmployee || hrWorkspace ? displayedNavItems.filter((item) => item.visible).map(renderNavItem) : navSections.map((section) => {
            const visibleItems = section.items.filter((item) => item.visible && (!isAdmin || item.href !== '/overview'));
            if (!visibleItems.length) return null;
            return (
              <div key={section.title} className="space-y-1">
                {expanded && <p className="sidebar-nav-section-label px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">{section.title}</p>}
                {visibleItems.map(renderNavItem)}
              </div>
            );
          })}

        </nav>

        <div className="sidebar-footer shrink-0 border-t border-border">
          {useVerifiedAdminSidebar ? (
            <button type="button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} className={`hidden w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:flex ${expanded ? '' : 'justify-center'}`}>
              {collapsed ? <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" /> : <ChevronLeft aria-hidden="true" className="h-4 w-4 shrink-0" />}
              {expanded && <span>Collapse sidebar</span>}
            </button>
          ) : (
            <div className="flex items-center justify-center gap-1.5 rounded-lg bg-muted/60 py-2 text-[11px] font-medium text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span>MindLyft · Mock UI State</span>
            </div>
          )}
        </div>
      </motion.aside>
    </>
  );
}
