import type { ReactNode } from 'react';
import { notFound, redirect } from 'next/navigation';
import { requireActor } from '@/lib/authz';
import CounselorWorkspaceLayout from '@/components/counselor/CounselorWorkspaceLayout';

export const dynamic = 'force-dynamic';

export default async function ProtectedCounselorWorkspaceLayout({ children }: { children: ReactNode }) {
  const auth = await requireActor();
  if (!auth.ok) {
    if (auth.status === 401) redirect('/login?next=%2Fcounselor%2Fworkspace');
    notFound();
  }
  if (!auth.ctx.eligible || (!auth.ctx.roles.has('COUNSELOR') && !auth.ctx.isFounder)) notFound();
  return <CounselorWorkspaceLayout>{children}</CounselorWorkspaceLayout>;
}
