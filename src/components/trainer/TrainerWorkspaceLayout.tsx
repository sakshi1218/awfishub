'use client';

import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell, BookOpen, CalendarDays, ChartNoAxesColumnIncreasing, ClipboardCheck, ClipboardList,
  Clock3, GraduationCap, LayoutDashboard, ListTodo, LogOut, UserRound, Users,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { WorkspaceRouteProvider } from '@/components/employee/WorkspaceRouteContext';
import { resolveVerifiedDashboard } from '@/lib/dashboard-mapping';
import { EMPLOYEE_DASHBOARD_REFRESH_EVENT } from '@/lib/employee-dashboard';
import { identityHolds, logoutSession } from '@/lib/session-identity-client';
import { isTrainerWorkspaceNavActive, TRAINER_WORKSPACE_NAVIGATION } from '@/lib/trainer-workspace';

const NAV_ICONS = [
  LayoutDashboard, UserRound, BookOpen, Users, CalendarDays, ClipboardCheck, ChartNoAxesColumnIncreasing,
  GraduationCap, ClipboardList, Clock3, CalendarDays, ClipboardList, ListTodo, CalendarDays, Bell,
] as const;

export default function TrainerWorkspaceLayout({ children }: { children: ReactNode }) {
  const { status, identity, clearIdentity } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [unreadCount, setUnreadCount] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const resolution = resolveVerifiedDashboard(status, identity);
  const authorized = status === 'signed-in'
    && identity?.eligible === true
    && identity.employee.status === 'ACTIVE'
    && identity.roles.includes('TRAINER')
    && resolution.kind === 'mapped'
    && resolution.dashboard === 'TRAINER';

  useEffect(() => {
    if (!authorized || !identityHolds(identity, 'notifications.view_own')) {
      setUnreadCount(0);
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch('/api/notifications?unread=true&page=1&pageSize=1', {
          credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' },
        });
        const body = await response.json().catch(() => null);
        if (active) setUnreadCount(response.ok && Number.isInteger(body?.unread) ? body.unread : 0);
      } catch {
        if (active) setUnreadCount(0);
      }
    };
    void refresh();
    window.addEventListener(EMPLOYEE_DASHBOARD_REFRESH_EVENT, refresh);
    return () => {
      active = false;
      window.removeEventListener(EMPLOYEE_DASHBOARD_REFRESH_EVENT, refresh);
    };
  }, [authorized, identity]);

  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setLogoutError(false);
    try {
      await logoutSession();
      clearIdentity();
      router.replace('/login');
      router.refresh();
    } catch {
      setLogoutError(true);
      setSigningOut(false);
    }
  };

  if (status === 'loading') return <main className="min-h-screen p-8"><p role="status" className="text-sm text-muted-foreground">Verifying Trainer workspace access…</p></main>;
  if (!authorized || !identity) {
    return <main className="min-h-screen p-8"><section role="alert" className="mx-auto max-w-2xl rounded-2xl border border-amber-300 bg-amber-50 p-6 text-amber-950">
      <h1 className="font-semibold">Trainer workspace access denied</h1>
      <p className="mt-2 text-sm">Access requires an active verified identity that maps to the Trainer workspace. Personal operations remain subject to each existing permission and record scope.</p>
      <Link href="/dashboard" className="mt-4 inline-flex rounded-lg border border-current/20 px-3 py-2 text-sm font-medium">Return to your dashboard</Link>
    </section></main>;
  }

  return <div className="min-h-screen bg-background">
    <aside aria-label="Trainer navigation" className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border bg-white lg:flex">
      <div className="flex h-16 items-center gap-2 border-b border-border px-5">
        <GraduationCap aria-hidden="true" className="h-5 w-5 text-primary" />
        <Link href="/trainer/workspace" className="font-semibold tracking-tight text-foreground">AwfisHub <span className="text-muted-foreground">Trainer</span></Link>
      </div>
      <nav aria-label="Trainer pages" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        <p className="px-3 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Training operations</p>
        {TRAINER_WORKSPACE_NAVIGATION.filter((item) => item.section === 'training').map((item) => {
          const originalIndex = TRAINER_WORKSPACE_NAVIGATION.indexOf(item);
          const Icon = NAV_ICONS[originalIndex];
          const active = isTrainerWorkspaceNavActive(pathname, item.href);
          return <NavItem key={item.href} {...item} Icon={Icon} active={active} unreadCount={unreadCount} />;
        })}
        <p className="px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Personal operations</p>
        {TRAINER_WORKSPACE_NAVIGATION.filter((item) => item.section === 'personal').map((item) => {
          const originalIndex = TRAINER_WORKSPACE_NAVIGATION.indexOf(item);
          const Icon = NAV_ICONS[originalIndex];
          const active = isTrainerWorkspaceNavActive(pathname, item.href);
          return <NavItem key={item.href} {...item} Icon={Icon} active={active} unreadCount={unreadCount} />;
        })}
      </nav>
      <div className="border-t border-border p-3">
        {logoutError && <p role="alert" className="mb-2 px-2 text-xs text-destructive">Could not sign out. Please try again.</p>}
        <button type="button" onClick={() => void signOut()} disabled={signingOut} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50">
          <LogOut aria-hidden="true" className="h-4 w-4" />{signingOut ? 'Signing out…' : 'Logout'}
        </button>
      </div>
    </aside>
    <div className="min-h-screen lg:ml-64">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-background/95 px-6 backdrop-blur">
        <h1 className="text-sm font-semibold text-foreground">Trainer Workspace</h1>
        <div className="min-w-0 text-right"><p className="truncate text-sm font-medium text-foreground">{identity.employee.name}</p>
          <p className="truncate text-xs text-muted-foreground">{identity.employee.designation}</p></div>
      </header>
      <main className="mx-auto w-full max-w-[1440px] px-5 py-6 sm:px-8 sm:py-8"><WorkspaceRouteProvider root="/trainer/workspace">{children}</WorkspaceRouteProvider></main>
    </div>
  </div>;
}

function NavItem({ href, label, Icon, active, unreadCount }: {
  href: string; label: string; Icon: typeof LayoutDashboard; active: boolean; unreadCount: number;
}) {
  return <Link href={href} aria-current={active ? 'page' : undefined}
    className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
    <Icon aria-hidden="true" className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{label}</span>
    {label === 'Notifications' && unreadCount > 0 && <span aria-label={`${unreadCount} unread notifications`} className="rounded-full bg-muted px-2 py-0.5 text-xs">{unreadCount}</span>}
  </Link>;
}
