'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
export default function SalesWorkspaceRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace('/sales'); }, [router]);
  return <main className="p-8"><p role="status">Opening Sales workspace…</p></main>;
}
