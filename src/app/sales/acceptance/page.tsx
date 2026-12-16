import { notFound } from 'next/navigation';
import { requireActor } from '@/lib/authz';
import { holdsAtOrg } from '@/lib/authz-core';
import SalesBatch3Workspace from '@/components/sales/SalesBatch3Workspace';
export const dynamic = 'force-dynamic';
export default async function SalesAcceptancePage() {
  const auth = await requireActor();
  if (!auth.ok || !auth.ctx.eligible || !holdsAtOrg(auth.ctx, 'sales.view')) notFound();
  return <SalesBatch3Workspace mode="acceptance"/>;
}
