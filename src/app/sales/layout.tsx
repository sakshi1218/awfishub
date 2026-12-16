import type { ReactNode } from 'react';
import { notFound, redirect } from 'next/navigation';
import { requireActor } from '@/lib/authz';
import { hasPermission } from '@/lib/authz-core';
import SalesWorkspaceLayout from '@/components/sales/SalesWorkspaceLayout';

export const dynamic = 'force-dynamic';

export default async function ProtectedSalesLayout({ children }: { children: ReactNode }) {
  const auth = await requireActor();
  if (!auth.ok) {
    if (auth.status === 401) redirect('/login?next=%2Fsales');
    notFound();
  }
  if (!auth.ctx.eligible || !hasPermission(auth.ctx, 'sales.view')) notFound();
  return <SalesWorkspaceLayout>{children}</SalesWorkspaceLayout>;
}
