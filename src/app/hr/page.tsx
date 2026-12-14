'use client';

import { useAuth } from '@/context/AuthContext';
import FounderHROverview from '@/components/hr/FounderHROverview';
import HRWorkspaceEntry from '@/components/hr/HRWorkspaceEntry';
import { resolveHrOverviewRoute } from '@/lib/hr-overview-routing';

export default function HRPage() {
  const { status, identity } = useAuth();
  const route = resolveHrOverviewRoute(status, identity);
  if (route === 'founder') return <FounderHROverview />;
  if (route === 'hr') return <HRWorkspaceEntry />;
  return <main className="mx-auto max-w-2xl p-8"><h1 className="text-xl font-semibold">HR overview unavailable</h1><p className="mt-2 text-sm text-muted-foreground">This overview is available to verified Founders. HR operations are in the HR workspace.</p></main>;
}
