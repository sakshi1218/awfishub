'use client';

import type { ReactNode } from 'react';
import HRWorkspaceLayout from '@/components/hr/HRWorkspaceLayout';

export default function HRWorkspaceRouteLayout({ children }: { children: ReactNode }) {
  return <HRWorkspaceLayout>{children}</HRWorkspaceLayout>;
}
