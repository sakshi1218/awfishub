'use client';

import { BookOpen } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/shared/PageHeader';
import EmployeeLearningPanel from '@/components/dashboard/EmployeeLearningPanel';

export default function MyLearningPage() {
  const { currentEmployee } = useApp();

  if (currentEmployee.role !== 'STAFF') {
    return <p className="rounded-2xl border p-6 text-sm border-border bg-surface text-text">My Learning is available in the Staff role preview.</p>;
  }

  return (
    <div className="space-y-5">
      <PageHeader title="My Learning" subtitle="Continue courses enrolled in your employee learning plan." icon={BookOpen} />
      <EmployeeLearningPanel />
    </div>
  );
}
