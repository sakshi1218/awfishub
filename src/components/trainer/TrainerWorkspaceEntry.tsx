'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight, Bell, BookOpen, CalendarCheck2, CalendarDays, ClipboardCheck, ClipboardList,
  FileText, GraduationCap, ListTodo, Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { getDashboardDateKey } from '@/lib/employee-dashboard';
import { identityHolds } from '@/lib/session-identity-client';

type Section<T> = { status: 'loading' | 'ready' | 'unavailable' | 'error'; items: T[]; unread?: number };
type Row = Record<string, unknown>;
type Snapshot = { attendance: Section<Row>; leave: Section<Row>; tasks: Section<Row>; report: Section<Row>; meetings: Section<Row>; notifications: Section<Row> };
type AcademicDashboard = { status: 'loading' | 'ready' | 'unavailable'; data?: { assignedBatches: number; assignedStudents: number; todaySessions: number; attendance: { recorded: number; pendingUnmarkedToday: number }; courseProgress?: { available: boolean; averagePercent: number | null }; assessments?: { available: boolean; pendingGrading: number }; recentActivity?: { id: string; kind: string; label: string; at: string }[]; upcomingSessions: { id: string; title: string; startsAt: string; batch: { code: string; name: string } }[] } };
const empty = (): Section<Row> => ({ status: 'loading', items: [] });
const emptySnapshot = (): Snapshot => ({ attendance: empty(), leave: empty(), tasks: empty(), report: empty(), meetings: empty(), notifications: empty() });

async function load(url: string, key = 'items'): Promise<Section<Row>> {
  try {
    const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    if (response.status === 403 || response.status === 404) return { status: 'unavailable', items: [] };
    if (!response.ok) return { status: 'error', items: [] };
    const payload = await response.json() as Record<string, unknown>;
    return {
      status: 'ready',
      items: Array.isArray(payload[key]) ? payload[key] as Row[] : [],
      ...(Number.isInteger(payload.unread) ? { unread: Number(payload.unread) } : {}),
    };
  } catch {
    return { status: 'error', items: [] };
  }
}

function sectionFor(identity: NonNullable<ReturnType<typeof useAuth>['identity']>, permission: string, url: string, key?: string) {
  return identityHolds(identity, permission) ? load(url, key) : Promise.resolve<Section<Row>>({ status: 'unavailable', items: [] });
}

function statusText(section: Section<Row>, count?: number) {
  if (section.status === 'loading') return 'Loading authorized data…';
  if (section.status === 'unavailable') return 'Unavailable for this account';
  if (section.status === 'error') return 'Could not load this data';
  return count === undefined ? 'No records today' : `${count} ${count === 1 ? 'record' : 'records'}`;
}

function Metric({ title, value, href, Icon }: { title: string; value: string; href: string; Icon: LucideIcon }) {
  return <Link href={href} className="rounded-2xl border border-border bg-card p-4 shadow-sm transition hover:border-primary/50 hover:shadow-md">
    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon aria-hidden="true" className="h-5 w-5" /></span>
    <p className="mt-4 text-xs font-medium text-muted-foreground">{title}</p><p className="mt-1 text-lg font-semibold text-foreground">{value}</p>
  </Link>;
}

export default function TrainerWorkspaceEntry() {
  const { identity, status: authStatus } = useAuth();
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot);
  const [loading, setLoading] = useState(true);
  const [departmentName, setDepartmentName] = useState<string | null>(null);
  const [academic, setAcademic] = useState<AcademicDashboard>({ status: 'loading' });
  const today = getDashboardDateKey();

  useEffect(() => {
    if (authStatus !== 'signed-in' || !identity?.eligible || identity.employee.status !== 'ACTIVE') return;
    let active = true;
    const employeeId = encodeURIComponent(identity.employee.id);
    void fetch('/api/me', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then((response) => response.ok ? response.json() : null)
      .then((body: { employee?: { id?: string; departmentName?: string | null } } | null) => {
        if (active && body?.employee?.id === identity.employee.id) setDepartmentName(body.employee.departmentName ?? null);
      })
      .catch(() => { if (active) setDepartmentName(null); });
    const run = async () => {
      setLoading(true);
      const [attendance, leave, tasks, report, meetings, notifications] = await Promise.all([
        sectionFor(identity, 'attendance.view', `/api/attendance?employeeId=${employeeId}&from=${today}&to=${today}&page=1&pageSize=100`),
        sectionFor(identity, 'leave.view', `/api/leave?employeeId=${employeeId}&page=1&pageSize=100`),
        sectionFor(identity, 'tasks.view', '/api/tasks?mine=assigned&page=1&pageSize=100'),
        sectionFor(identity, 'dailyreports.view', `/api/daily-reports?employeeId=${employeeId}&from=${today}&to=${today}&page=1&pageSize=100`),
        sectionFor(identity, 'meetings.view', `/api/meetings?from=${today}&to=${today}&page=1&pageSize=100`),
        sectionFor(identity, 'notifications.view_own', '/api/notifications?page=1&pageSize=5', 'notifications'),
      ]);
      if (active) { setSnapshot({ attendance, leave, tasks, report, meetings, notifications }); setLoading(false); }
      try {
        const response = await fetch('/api/academic/dashboard', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
        const body = await response.json();
        if (active) setAcademic(response.ok ? { status: 'ready', data: body } : { status: 'unavailable' });
      } catch { if (active) setAcademic({ status: 'unavailable' }); }
    };
    void run();
    return () => { active = false; };
  }, [authStatus, identity, today]);

  if (authStatus === 'loading' || !identity) return <p role="status" className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">Verifying your Trainer identity…</p>;

  const assignedTasks = snapshot.tasks.items.filter((task) => !['COMPLETED', 'CANCELLED'].includes(String(task.status)));
  const pendingLeave = snapshot.leave.items.filter((item) => item.status === 'PENDING');
  const attendanceRecord = snapshot.attendance.items[0];
  const attendanceStatus = snapshot.attendance.status === 'ready'
    ? attendanceRecord ? String(attendanceRecord.status ?? 'Recorded') : 'Not recorded'
    : statusText(snapshot.attendance);
  const reportValue = snapshot.report.status === 'ready'
    ? snapshot.report.items.length ? 'Submitted' : 'Not submitted'
    : statusText(snapshot.report);
  const upcomingPersonalMeetings = snapshot.meetings.items.filter((meeting) => {
    const isParticipant = Array.isArray(meeting.participants)
      && meeting.participants.some((person) => person && typeof person === 'object' && 'employeeId' in person && person.employeeId === identity.employee.id);
    return (meeting.hostId === identity.employee.id || isParticipant)
      && typeof meeting.scheduledAt === 'string'
      && meeting.scheduledAt >= new Date().toISOString()
      && meeting.status !== 'CANCELLED';
  });

  return <div className="space-y-6">
    <section className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Trainer workspace</p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">Welcome back, {identity.employee.name}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{departmentName ?? (identity.employee.departmentId ? `Department ${identity.employee.departmentId}` : 'Department unavailable')} · {identity.employee.designation || 'Designation unavailable'}</p>
      <p className="mt-1 text-xs text-muted-foreground">Employee ID {identity.employee.employeeId}</p>
    </section>

    <section aria-label="Training operations" className="space-y-3">
      <h2 className="text-base font-semibold">Training operations</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric title="Assigned batches" value={academic.status === 'ready' ? String(academic.data?.assignedBatches ?? 0) : academic.status === 'loading' ? 'Loading' : 'Unavailable'} href="/trainer/workspace/batches" Icon={BookOpen} />
        <Metric title="Assigned students" value={academic.status === 'ready' ? String(academic.data?.assignedStudents ?? 0) : academic.status === 'loading' ? 'Loading' : 'Unavailable'} href="/trainer/workspace/students" Icon={Users} />
        <Metric title="Today’s training sessions" value={academic.status === 'ready' ? String(academic.data?.todaySessions ?? 0) : academic.status === 'loading' ? 'Loading' : 'Unavailable'} href="/trainer/workspace/schedule" Icon={CalendarDays} />
        <Metric title="Course progress" value={academic.status === 'ready' ? academic.data?.courseProgress?.available ? academic.data.courseProgress.averagePercent == null ? 'No eligible progress data' : `${academic.data.courseProgress.averagePercent}% average` : 'Unavailable for this account' : academic.status === 'loading' ? 'Loading' : 'Unavailable'} href="/trainer/workspace/course-progress" Icon={GraduationCap} />
        <Metric title="Student attendance" value={academic.status === 'ready' ? `${academic.data?.attendance.recorded ?? 0} recorded · ${academic.data?.attendance.pendingUnmarkedToday ?? 0} unmarked today` : academic.status === 'loading' ? 'Loading' : 'Unavailable'} href="/trainer/workspace/student-attendance" Icon={CalendarCheck2} />
        <Metric title="Pending assessments" value={academic.status === 'ready' ? academic.data?.assessments?.available ? String(academic.data.assessments.pendingGrading) : 'Unavailable for this account' : academic.status === 'loading' ? 'Loading' : 'Unavailable'} href="/trainer/workspace/assessments" Icon={ClipboardCheck} />
      </div>
      <p className="text-xs text-muted-foreground">Academic metrics use only the current Trainer&apos;s assigned batches. No fixture data is used.</p>
    </section>

    <section aria-label="Personal operations" className="space-y-3">
      <h2 className="text-base font-semibold">Personal operations</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Metric title="Today’s attendance" value={attendanceStatus} href="/trainer/workspace/attendance" Icon={CalendarCheck2} />
        <Metric title="Assigned tasks" value={snapshot.tasks.status === 'ready' ? `${assignedTasks.length} pending` : statusText(snapshot.tasks)} href="/trainer/workspace/tasks" Icon={ListTodo} />
        <Metric title="Daily work report" value={reportValue} href="/trainer/workspace/reports" Icon={FileText} />
        <Metric title="Pending leave requests" value={snapshot.leave.status === 'ready' ? String(pendingLeave.length) : statusText(snapshot.leave)} href="/trainer/workspace/leave" Icon={CalendarDays} />
        <Metric title="Upcoming personal meetings" value={snapshot.meetings.status === 'ready' ? String(upcomingPersonalMeetings.length) : statusText(snapshot.meetings)} href="/trainer/workspace/meetings" Icon={ClipboardList} />
        <Metric title="Unread notifications" value={snapshot.notifications.status === 'ready' ? String(snapshot.notifications.unread ?? snapshot.notifications.items.filter((item) => item.isRead !== true).length) : statusText(snapshot.notifications)} href="/trainer/workspace/notifications" Icon={Bell} />
      </div>
    </section>

    <section aria-label="Upcoming training schedule" className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold">Upcoming training sessions</h2><Link href="/trainer/workspace/schedule" className="text-xs font-medium text-primary hover:underline">Open schedule</Link></div>
      {academic.status !== 'ready' ? <p className="mt-3 text-xs text-muted-foreground">{academic.status === 'loading' ? 'Loading authorized schedule…' : 'Upcoming schedule unavailable.'}</p>
        : academic.data?.upcomingSessions.length ? <ul className="mt-2 divide-y divide-border">{academic.data.upcomingSessions.slice(0, 5).map((session) => <li key={session.id} className="py-3 first:pt-2"><p className="text-xs font-semibold">{session.title} · {session.batch.code}</p><p className="mt-1 text-xs text-muted-foreground">{session.batch.name} · {new Date(session.startsAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</p></li>)}</ul>
          : <p className="mt-3 text-xs text-muted-foreground">No upcoming sessions scheduled.</p>}
    </section>

    <section aria-label="Recent academic activity" className="rounded-2xl border border-border bg-card p-5 shadow-sm"><h2 className="text-sm font-semibold">Recent academic activity</h2>{academic.status !== 'ready' ? <p className="mt-3 text-xs text-muted-foreground">Authorized activity is unavailable.</p> : academic.data?.recentActivity?.length ? <ul className="mt-2 divide-y divide-border">{academic.data.recentActivity.slice(0, 6).map((item) => <li key={item.id} className="py-2 text-xs"><p className="font-medium">{item.label}</p><p className="mt-1 text-muted-foreground">{new Date(item.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</p></li>)}</ul> : <p className="mt-3 text-xs text-muted-foreground">No recent activity is available.</p>}</section>

    <section aria-label="Recent notifications" className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold">Recent notifications</h2><Link href="/trainer/workspace/notifications" className="text-xs font-medium text-primary hover:underline">View all</Link></div>
      {snapshot.notifications.status !== 'ready'
        ? <p className="mt-3 text-xs text-muted-foreground">{statusText(snapshot.notifications)}</p>
        : snapshot.notifications.items.length === 0
          ? <p className="mt-3 text-xs text-muted-foreground">No recent notifications.</p>
          : <ul className="mt-2 divide-y divide-border">{snapshot.notifications.items.slice(0, 5).map((item, index) => <li key={String(item.id ?? index)} className="py-3 first:pt-2">
            <p className="text-xs font-semibold">{typeof item.title === 'string' ? item.title : 'Notification'}{item.isRead !== true && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">Unread</span>}</p>
            {typeof item.message === 'string' && <p className="mt-1 text-xs text-muted-foreground">{item.message}</p>}
          </li>)}</ul>}
    </section>

    <nav aria-label="Trainer quick navigation" className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Quick navigation</h2>{loading && <span role="status" className="text-xs text-muted-foreground">Refreshing live data…</span>}</div>
      <div className="mt-3 flex flex-wrap gap-2">{[
        ['My Profile', '/trainer/workspace/profile'], ['My Batches', '/trainer/workspace/batches'],
        ['Training Schedule', '/trainer/workspace/schedule'], ['Student Attendance', '/trainer/workspace/student-attendance'],
        ['Assessments', '/trainer/workspace/assessments'], ['Notifications', '/trainer/workspace/notifications'],
      ].map(([label, href]) => <Link key={href} href={href} className="rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-muted">{label}<ArrowRight aria-hidden="true" className="ml-1 inline h-3.5 w-3.5" /></Link>)}</div>
    </nav>
  </div>;
}
