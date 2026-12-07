'use client';

import { BriefcaseBusiness } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/shared/PageHeader';
import EmployeeProjectsPanel from '@/components/dashboard/EmployeeProjectsPanel';

export default function MyProjectsPage() {
  const { currentEmployee } = useApp();

  if (currentEmployee.role !== 'STAFF') {
    return <p className="rounded-2xl border p-6 text-sm border-border bg-surface text-text">My Projects is available in the Staff role preview.</p>;
  }

  return (
    <div className="space-y-5">
      <PageHeader title="My Projects" subtitle="Projects derived from tasks assigned to your employee profile." icon={BriefcaseBusiness} />
      <EmployeeProjectsPanel />
    </div>
  );
}
