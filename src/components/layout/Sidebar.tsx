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
  TrendingUp,
  Radio,
  Code2,
  FolderKanban,
  BarChart3,
  Lightbulb,
  UserCheck,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  MODULES,
  MODULE_ROUTES,
  PermissionModule,
  canViewModule,
  usePermissionStore,
} from '@/lib/permissions';

interface SidebarProps {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  showBusinessPillarsSidebar: boolean;
  showAccountsSidebar: boolean;
}

type NavEntry = {
  id: string;
  label: string;
  href: string;
  icon: React.ElementType;
  badge?: string;
  exact?: boolean;
};

const MODULE_ICONS: Record<PermissionModule, React.ElementType> = {
  Education: BookOpen,
  Innovation: Lightbulb,
  'AI IT Solutions': Code2,
  Media: Radio,
  Sales: TrendingUp,
  'Technical Team': Code2,
  Accounts: BadgeDollarSign,
  HR: UserCheck,
  'Overall Employees': Users,
  'Employee Directory': Users,
  'Organization Structure': GitFork,
  'Department Management': Building2,
  'Director and Team Management': ShieldCheck,
  'Employee Roles': Settings,
  'My Tasks': ListTodo,
  Projects: FolderKanban,
  Reports: BarChart3,
};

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
  const { currentEmployee, isChairperson, notifications } = useApp();
  const { store, ready } = usePermissionStore();

  const isAdmin = currentEmployee.id === 'ADMIN-001';
  const isFounder = isChairperson && !isAdmin;
  const employeePermission = store.permissions[currentEmployee.id];

  const unreadCount = notifications.filter(
    (n) => (!n.userId || n.userId === currentEmployee.id) && !n.isRead
  ).length;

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

  React.useEffect(() => {
    if (showAccountsSidebar) setActiveAccountsSection('OVERVIEW');
  }, [pathname, showAccountsSidebar]);

  const isPodcastWorkspace = pathname === '/podcast' || pathname.startsWith('/podcast/');
  const useWorkspaceSidebar = isFounder && (showBusinessPillarsSidebar || isPodcastWorkspace);

  const sections: { title: string; items: NavEntry[] }[] = [];

  if (isAdmin) {
    sections.push(
      {
        title: 'Admin Console',
        items: [
          { id: 'admin-home', label: 'Admin Dashboard', href: '/', icon: LayoutDashboard, exact: true },
          { id: 'admin-access', label: 'Employee Access', href: '/admin', icon: ShieldCheck },
          { id: 'admin-settings', label: 'System Settings', href: '/settings', icon: Settings },
        ],
      },
      {
        title: 'Company Pillars',
        items: (['Education', 'Innovation', 'AI IT Solutions'] as PermissionModule[]).map((mod) => ({
          id: `pillar-${mod}`,
          label: mod,
          href: MODULE_ROUTES[mod],
          icon: MODULE_ICONS[mod],
        })),
      },
      {
        title: 'Workspaces',
        items: (['Media', 'Sales', 'Technical Team', 'Accounts', 'HR'] as PermissionModule[]).map(
          (mod) => ({
            id: `biz-${mod}`,
            label: mod,
            href: MODULE_ROUTES[mod],
            icon: MODULE_ICONS[mod],
          })
        ),
      }
    );
  } else if (isFounder) {
    const founderItems: NavEntry[] = useWorkspaceSidebar
      ? [
          { id: 'f-vert', label: 'MindLyft Verticals', href: '/overview', icon: LayoutDashboard },
          { id: 'f-emp', label: 'MindLyft Employee', href: '/overall-employees', icon: Users },
        ]
      : [
          { id: 'f-vert', label: 'MindLyft Verticals', href: '/overview', icon: LayoutDashboard },
          { id: 'f-tasks', label: 'Task Management', href: '/tasks', icon: CheckSquare },
          { id: 'f-emps', label: 'Employees', href: '/employees', icon: Users },
          { id: 'f-dept', label: 'Department Dashboard', href: '/departments', icon: Building2 },
          { id: 'f-org', label: 'Organization Chart', href: '/organization', icon: GitFork },
          { id: 'f-camp', label: 'Workshops', href: '/campaigns', icon: Megaphone },
          { id: 'f-lms', label: 'LMS Dashboard', href: '/learning/dashboard', icon: BookOpen },
          { id: 'f-place', label: 'Placement Drives', href: '/placement-drives', icon: BriefcaseBusiness },
          { id: 'f-events', label: 'Events & Expos', href: '/events', icon: CalendarDays },
          { id: 'f-assets', label: 'Assets', href: '/assets', icon: HardDrive, badge: 'Full' },
          {
            id: 'f-notif',
            label: 'Notifications',
            href: '/notifications',
            icon: Bell,
            badge: unreadCount > 0 ? String(unreadCount) : undefined,
          },
          { id: 'f-set', label: 'Settings & Roles', href: '/settings', icon: Settings },
        ];
    sections.push({
      title: useWorkspaceSidebar ? 'Workspace' : 'Main Menu',
      items: founderItems,
    });
  } else {
    const authorizedModules = ready
      ? MODULES.filter((mod) => canViewModule(employeePermission, mod))
      : [];

    sections.push({
      title: 'My Workspace',
      items: [
        { id: 'emp-home', label: 'My Dashboard', href: '/', icon: LayoutDashboard, exact: true },
        {
          id: 'emp-notif',
          label: 'Notifications',
          href: '/notifications',
          icon: Bell,
          badge: unreadCount > 0 ? String(unreadCount) : undefined,
        },
      ],
    });

    if (authorizedModules.length > 0) {
      sections.push({
        title: 'Authorized Modules',
        items: authorizedModules.map((mod) => ({
          id: `emp-mod-${mod}`,
          label: mod,
          href: MODULE_ROUTES[mod],
          icon: MODULE_ICONS[mod] ?? Clock3,
        })),
      });
    }
  }

  const renderNavItem = (item: NavEntry) => {
    const Icon = item.icon;
    const isActive = item.exact
      ? pathname === item.href || pathname === '/dashboard'
      : item.href === '/overview'
        ? pathname === '/' || pathname === '/dashboard' || pathname === '/overview'
        : pathname === item.href || pathname.startsWith(item.href + '/');

    return (
      <Link
        key={item.id}
        href={item.href}
        onClick={() => setMobileOpen(false)}
        onMouseEnter={() => router.prefetch(item.href)}
        onFocus={() => router.prefetch(item.href)}
        title={collapsed ? item.label : undefined}
        className={`group relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-all duration-200 ${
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
                  isActive ? 'bg-white/20 text-white' : 'bg-accent text-accent-foreground'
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
        <nav className="custom-scrollbar flex-1 space-y-4 overflow-y-auto px-3 py-4">
          {showAccountsSidebar && (
            <div className="space-y-1">
              {!collapsed && (
                <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
                  Accounts
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  router.push('/overview');
                }}
                title={collapsed ? 'Back to workspace' : undefined}
                className="mb-2 flex w-full items-center gap-3 rounded-xl border border-border px-3 py-2 text-left text-[13px] font-semibold text-slate-600 transition-colors hover:bg-accent hover:text-primary dark:text-slate-300"
              >
                <ArrowLeft className="h-[18px] w-[18px] shrink-0" />
                {!collapsed && <span>Back to workspace</span>}
              </button>
              {accountsNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeAccountsSection === item.section;
                return (
                  <button
                    key={item.section}
                    type="button"
                    onClick={() => {
                      setActiveAccountsSection(item.section);
                      window.dispatchEvent(
                        new CustomEvent('accounts-section-change', { detail: item.section })
                      );
                      setMobileOpen(false);
                    }}
                    title={collapsed ? item.label : undefined}
                    aria-current={isActive ? 'page' : undefined}
                    className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13px] font-medium transition-all duration-200 ${
                      isActive
                        ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/25'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-accent hover:text-accent-foreground'
                    }`}
                  >
                    <Icon
                      className={`h-[18px] w-[18px] shrink-0 ${
                        isActive ? 'text-primary-foreground' : 'text-slate-400 group-hover:text-primary'
                      }`}
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          )}

          {!showAccountsSidebar &&
            sections.map((section) => (
              <div key={section.title} className="space-y-1">
                {!collapsed && (
                  <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">
                    {section.title}
                  </p>
                )}
                {section.items.map(renderNavItem)}
              </div>
            ))}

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
              <span>MindLyft · Frontend Simulation</span>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
