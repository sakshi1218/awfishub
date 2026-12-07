'use client';

import { useRouter } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { FOUNDER_PILLARS } from '@/data/mock/founderPillars';
import VerticalDetailView from '@/modules/founder-dashboard/VerticalDetailView';

export default function EducationOverviewPage() {
  const router = useRouter();
  const { currentEmployee } = useApp();

  return (
    <VerticalDetailView
      pillar={FOUNDER_PILLARS.education}
      onBack={() => router.push(currentEmployee.id === 'ADMIN-001' ? '/' : '/overview')}
    />
  );
}
