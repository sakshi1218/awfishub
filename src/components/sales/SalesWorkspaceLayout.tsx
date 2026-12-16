'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Building2, ChartNoAxesColumnIncreasing, ClipboardList, LayoutDashboard, LogOut, CalendarDays, Clock3, FileBarChart, Bell, UserRound, FileText } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { identityHolds, logoutSession } from '@/lib/session-identity-client';
import { SALES_NAVIGATION } from '@/lib/sales-workspace';

const icons = [LayoutDashboard, ClipboardList, ChartNoAxesColumnIncreasing, Building2, CalendarDays, FileText, ClipboardList, ChartNoAxesColumnIncreasing, FileBarChart, ClipboardList, ClipboardList, UserRound, Clock3, CalendarDays, FileBarChart, CalendarDays, Bell];

export default function SalesWorkspaceLayout({ children }: { children: ReactNode }) {
  const { identity, status, clearIdentity } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState('');
  const allowed = status === 'signed-in' && identity?.eligible && identity.employee.status === 'ACTIVE'
    && (identity.isFounder || identity.roles.includes('SALES_DIRECTOR') || identity.roles.includes('SALES_EMPLOYEE') || identityHolds(identity, 'sales.view'));
  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true); setError('');
    try { await logoutSession(); clearIdentity(); router.replace('/login'); router.refresh(); }
    catch { setError('Could not confirm sign out. Please try again.'); setSigningOut(false); }
  };
  if (status === 'loading') return <main className="min-h-screen p-8"><p role="status">Verifying Sales workspace access…</p></main>;
  if (!allowed || !identity) return <main className="min-h-screen p-8"><section role="alert" className="mx-auto max-w-xl rounded-xl border p-6"><h1 className="font-semibold">Sales workspace access denied</h1><p className="mt-2 text-sm text-muted-foreground">An active verified Sales permission is required.</p><Link className="mt-4 inline-block underline" href="/dashboard">Return to overview</Link></section></main>;
  return <div className="min-h-screen bg-background">
    <aside aria-label="Sales navigation" className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border bg-card lg:flex">
      <div className="flex h-16 items-center gap-2 border-b border-border px-5"><Building2 aria-hidden="true" className="h-5 w-5 text-primary"/><Link href="/sales" className="font-semibold">AwfisHub <span className="text-muted-foreground">Sales</span></Link></div>
      <nav aria-label="Sales pages" className="flex-1 space-y-1 overflow-y-auto p-3">
        {SALES_NAVIGATION.map((item, index) => {
          if (item.href === '/sales/acceptance' && !identity.isFounder && !identity.roles.includes('SALES_DIRECTOR')) return null;
          const Icon = icons[index];
          const active = item.href === '/sales' ? pathname === '/sales' : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}><Icon aria-hidden="true" className="h-4 w-4"/>{item.label}</Link>;
        })}
      </nav>
      <div className="border-t border-border p-4">{error && <p role="alert" className="mb-2 text-xs text-destructive">{error}</p>}<button type="button" onClick={() => void signOut()} disabled={signingOut} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted disabled:opacity-50"><LogOut className="h-4 w-4"/>{signingOut ? 'Signing out…' : 'Sign out'}</button></div>
    </aside>
    <div className="min-h-screen lg:ml-64"><header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-background/95 px-6 backdrop-blur"><h1 className="text-sm font-semibold">Sales Workspace{identity.isFounder ? ' · Founder oversight' : ''}</h1><div className="text-right"><p className="text-sm font-medium">{identity.employee.name}</p><p className="text-xs text-muted-foreground">{identity.employee.designation}</p></div></header><main className="mx-auto w-full max-w-[1440px] px-5 py-6 sm:px-8 sm:py-8">{children}</main></div>
  </div>;
}
