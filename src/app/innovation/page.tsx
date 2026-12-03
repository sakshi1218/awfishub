'use client';

import { useRouter } from 'next/navigation';
import { FOUNDER_PILLARS } from '@/data/mock/founderPillars';
import VerticalDetailView from '@/modules/founder-dashboard/VerticalDetailView';

export default function InnovationPage() {
  const router = useRouter();
  return (
    <VerticalDetailView
      pillar={FOUNDER_PILLARS['innovation']}
      onBack={() => router.push('/')}
    />
  );
}
