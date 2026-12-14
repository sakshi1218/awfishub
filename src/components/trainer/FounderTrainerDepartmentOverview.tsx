'use client';

import { useAuth } from '@/context/AuthContext';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import TrainerDashboard from './TrainerDashboard';

type FounderAcademicSnapshot = { batches: number; students: number; todaySessions: number; progress: number | null; pendingGrading: number; attendance: { recorded: number; pendingUnmarkedToday: number }; upcoming: { id: string; title: string; startsAt: string; batch: { code: string } }[] };

function LiveAcademicSnapshot() {
  const [data, setData] = useState<FounderAcademicSnapshot | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  useEffect(() => {
    let active = true;
    void fetch('/api/academic/dashboard', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (response) => { const result = await response.json(); if (!response.ok) throw new Error('unavailable'); return result; })
      .then((result) => { if (active) { setData({ batches: result.assignedBatches, students: result.assignedStudents, todaySessions: result.todaySessions, progress: result.courseProgress?.available ? result.courseProgress.averagePercent : null, pendingGrading: result.assessments?.available ? result.assessments.pendingGrading : 0, attendance: result.attendance, upcoming: result.upcomingSessions ?? [] }); setState('ready'); } })
      .catch(() => { if (active) setState('unavailable'); });
    return () => { active = false; };
  }, []);
  return <section className="mb-6 rounded-2xl border border-border bg-card p-5 shadow-sm"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Live academic operations</p><h2 className="mt-1 text-lg font-semibold">Training &amp; Education snapshot</h2><p className="mt-1 text-xs text-muted-foreground">Organization-wide values from current academic records.</p></div><Link href="/education/academic-setup" className="rounded-lg border px-3 py-2 text-xs font-semibold hover:bg-muted">Open Academic Setup</Link></div>{state === 'loading' ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading authorized academic data…</p> : state === 'unavailable' || !data ? <p role="status" className="mt-4 text-sm text-muted-foreground">Live academic data is unavailable for this account.</p> : <><div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-6">{[['Batches', data.batches], ['Enrolled students', data.students], ["Today's sessions", data.todaySessions], ['Progress average', data.progress === null ? 'No eligible topics' : `${data.progress}%`], ['Pending grading', data.pendingGrading], ['Attendance marks', `${data.attendance.recorded} recorded · ${data.attendance.pendingUnmarkedToday} unmarked today`]].map(([label, value]) => <div key={String(label)} className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-lg font-semibold">{value}</p></div>)}</div><div className="mt-4 border-t pt-3"><h3 className="text-sm font-semibold">Upcoming academic sessions</h3>{data.upcoming.length ? <ul className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{data.upcoming.slice(0, 3).map((session) => <li key={session.id} className="rounded-lg bg-muted/40 p-3 text-xs"><span className="font-medium">{session.title} · {session.batch.code}</span><span className="mt-1 block text-muted-foreground">{new Date(session.startsAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span></li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">No upcoming sessions.</p>}</div></>}</section>;
}

export default function FounderTrainerDepartmentOverview() {
  const { status, identity, isFounder } = useAuth();

  if (status === 'loading') {
    return <main className="p-8"><p role="status" className="text-sm text-muted-foreground">Verifying Founder access…</p></main>;
  }

  if (status !== 'signed-in' || identity?.eligible !== true || !isFounder) {
    return <main className="p-8"><section role="alert" className="mx-auto max-w-2xl rounded-2xl border border-amber-300 bg-amber-50 p-6 text-amber-950">
      <h1 className="font-semibold">Founder Trainer overview access denied</h1>
      <p className="mt-2 text-sm">This department overview is available to a verified Founder. Eligible Trainers can open their operational workspace at <Link className="underline" href="/trainer/workspace">/trainer/workspace</Link>.</p>
    </section></main>;
  }

  return <><LiveAcademicSnapshot /><TrainerDashboard /></>;
}
