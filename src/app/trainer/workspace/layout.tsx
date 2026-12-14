'use client';

import type { ReactNode } from 'react';
import TrainerWorkspaceLayout from '@/components/trainer/TrainerWorkspaceLayout';

export default function TrainerWorkspaceRouteLayout({ children }: { children: ReactNode }) {
  return <TrainerWorkspaceLayout>{children}</TrainerWorkspaceLayout>;
}
