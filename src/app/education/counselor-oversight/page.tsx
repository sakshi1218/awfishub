import { notFound, redirect } from 'next/navigation';
import { requireActor } from '@/lib/authz';
import { hasPermission } from '@/lib/authz-core';
import CounselorFounderOversight from '@/components/education/CounselorFounderOversight';

export const dynamic = 'force-dynamic';

export default async function CounselorOversightPage() {
  const auth = await requireActor();
  if (!auth.ok) { if (auth.status === 401) redirect('/login?next=%2Feducation%2Fcounselor-oversight'); notFound(); }
  if (!auth.ctx.eligible || !auth.ctx.isFounder || !hasPermission(auth.ctx, 'counselor.oversight.view')) notFound();
  return <CounselorFounderOversight />;
}
