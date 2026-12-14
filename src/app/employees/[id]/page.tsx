'use client';

import EmployeeDetail from '@/components/hr/EmployeeDetail';

export default function EmployeeDetailPage({ params }: { params: { id: string } }) {
  return <EmployeeDetail employeeId={params.id} />;
}
