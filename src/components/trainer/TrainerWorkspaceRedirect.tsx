'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function TrainerWorkspaceRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/trainer/workspace'); }, [router]);
  return <p role="status" className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Opening your Trainer workspace…</p>;
}
