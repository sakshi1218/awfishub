'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function EmployeeWorkspaceRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/employee/workspace'); }, [router]);
  return <p role="status" className="p-6 text-sm text-muted-foreground">Opening your employee workspace…</p>;
}
