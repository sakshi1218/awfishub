'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function CounselorWorkspaceRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/counselor/workspace'); }, [router]);
  return <main className="p-8"><p role="status" className="text-sm text-muted-foreground">Opening Counselor workspace…</p></main>;
}
