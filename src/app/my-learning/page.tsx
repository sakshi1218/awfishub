'use client';

import { BookOpen } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/shared/PageHeader';
import EmployeeLearningPanel from '@/components/dashboard/EmployeeLearningPanel';

export default function MyLearningPage() {
  const { currentEmployee, demoPreview } = useApp();

  // M14: demo persona content, shown only inside an active demo preview.
  if (!demoPreview || currentEmployee.role !== 'STAFF') {
    return <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">My Learning is available in the Staff role preview.</p>;
  }

  return (
    <div className="space-y-5">
      <PageHeader title="My Learning" subtitle="Continue courses enrolled in your employee learning plan." icon={BookOpen} />
      <EmployeeLearningPanel />
    </div>
  );
}
