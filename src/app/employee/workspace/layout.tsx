'use client';

import type { ReactNode } from 'react';
import EmployeeWorkspaceLayout from '@/components/employee/EmployeeWorkspaceLayout';

export default function EmployeeWorkspaceRouteLayout({ children }: { children: ReactNode }) {
  return <EmployeeWorkspaceLayout>{children}</EmployeeWorkspaceLayout>;
}
