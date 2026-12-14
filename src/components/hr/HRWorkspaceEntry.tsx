'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Post-login entry for an authorized HR identity. */
export default function HRWorkspaceEntry() {
  const router = useRouter();
  useEffect(() => { router.replace('/hr/workspace'); }, [router]);
  return <main className="p-8"><p role="status" className="text-sm text-muted-foreground">Opening your HR workspace…</p></main>;
}
