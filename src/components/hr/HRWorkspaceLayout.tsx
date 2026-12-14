'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { identityHolds } from '@/lib/session-identity-client';

export default function HRWorkspaceLayout({ children }: { children: ReactNode }) {
  const { status, identity } = useAuth();
  const pathname = usePathname();
  if (status === 'loading') return <main className="p-8"><p role="status" className="text-sm text-muted-foreground">Verifying HR workspace access…</p></main>;
  const authorized = status === 'signed-in'
    && identity?.eligible === true
    && identity.employee.status === 'ACTIVE'
    && identity.roles.includes('HR')
    && identityHolds(identity, 'employees.view');
  const founderDocumentOversight = status === 'signed-in'
    && pathname === '/hr/workspace/documents'
    && identity?.eligible === true
    && identity.employee.status === 'ACTIVE'
    && identity.isFounder
    && identityHolds(identity, 'documents.view');
  if (!authorized && !founderDocumentOversight) return <main className="mx-auto max-w-2xl p-8"><section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-950"><h1 className="font-semibold">HR workspace access denied</h1><p className="mt-2 text-sm">Access requires an active, verified, linked employee with an effective HR role and employees.view permission. Founder document oversight is limited to the Documents route and requires documents.view.</p></section></main>;
  return <>{children}</>;
}
