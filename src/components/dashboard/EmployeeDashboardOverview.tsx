'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight, Bell, CalendarDays, Clock3, FileText, ListTodo, MapPin, RefreshCw, UserRound,
} from 'lucide-react';
import { DashboardMetricCard } from '@/components/shared/DashboardMetricCard';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { EMPLOYEE_DASHBOARD_REFRESH_EVENT, getDashboardDateKey, getDashboardMonthRange, summarizeEmployeeAttendance } from '@/lib/employee-dashboard';

type CurrentIdentity = {
  authenticated: true;
  eligible: boolean;
  employee: {
    id: string;
    employeeId: string;
    name: string;
    designation: string;
    departmentName: string | null;
    leaveBalances: { casual: number; sick: number; privilege: number } | null;
  };
  capabilities: Record<string, string[]>;
  departmentGrants: Record<string, string[]>;
};
type Section<T> = { state: 'loading' | 'ready' | 'unavailable' | 'error'; items: T[]; message?: string; unreadCount?: number };
type Attendance = { id: string; date: string; checkInTime: string | null; checkOutTime: string | null; status: string; workHours: number | null };
type Task = { id: string; title: string; taskId: string; status: string; priority: string; deadline: string };
type LeaveRequest = { id: string; leaveTypeLabel: string; status: string; startDate: string; endDate: string; totalDays: number; createdAt: string };
type DailyReport = { id: string; reportDate: string; status: string; workDescription: string };
type Meeting = { id: string; title: string; meetingType: string; scheduledAt: string; durationMinutes: number; locationOrLink: string | null; status: string; hostId: string; participants: { employeeId: string }[] };
type Holiday = { id: string; name: string; date: string; type: string | null };
type Notification = { id: string; title: string; message: string; linkUrl: string | null; isRead: boolean; createdAt: string };
type DashboardData = {
  attendance: Section<Attendance>;
  tasks: Section<Task>;
  leave: Section<LeaveRequest>;
  reports: Section<DailyReport>;
  meetings: Section<Meeting>;
  holidays: Section<Holiday>;
  notifications: Section<Notification>;
};

const emptySection = <T,>(): Section<T> => ({ state: 'loading', items: [] });
const emptyData = (): DashboardData => ({
  attendance: emptySection(), tasks: emptySection(), leave: emptySection(), reports: emptySection(),
  meetings: emptySection(), holidays: emptySection(), notifications: emptySection(),
});
const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900';

function indiaDateKey(date = new Date()) {
  return getDashboardDateKey(date);
}
function formatDate(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00+05:30`);
  return Number.isNaN(date.getTime()) ? value.slice(0, 10) : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(date);
}
function formatTime(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(date);
}
function displayStatus(value: string) { return value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function employeeWorkspaceHref(value: string | null) {
  return value === '/employee/workspace' || value?.startsWith('/employee/workspace/') ? value : null;
}
function requestStatusVariant(value: string): 'success' | 'warning' | 'danger' | 'info' | 'purple' | 'default' {
  if (value === 'APPROVED' || value === 'COMPLETED' || value === 'REVIEWED') return 'success';
  if (value === 'PENDING' || value === 'IN_PROGRESS' || value === 'SUBMITTED_FOR_REVIEW') return 'warning';
  if (value === 'REJECTED' || value === 'CANCELLED' || value === 'CHANGES_REQUESTED') return 'danger';
  return 'info';
}
function hasScope(identity: CurrentIdentity | null, permission: string, scope: string) {
  return identity?.eligible === true && identity.capabilities[permission]?.includes(scope) === true;
}
function hasAnyScope(identity: CurrentIdentity | null, permission: string) {
  return identity?.eligible === true && ((identity.capabilities[permission]?.length ?? 0) > 0 || (identity.departmentGrants[permission]?.length ?? 0) > 0);
}

async function fetchItems<T>(url: string, key: string): Promise<Section<T>> {
  try {
    const options = { credentials: 'same-origin' as const, cache: 'no-store' as const, headers: { Accept: 'application/json' } };
    const response = await fetch(url, options);
    if (response.status === 403 || response.status === 404) return { state: 'unavailable', items: [], message: 'Access is not available for this account.' };
    if (!response.ok) throw new Error('Could not load this section.');
    const payload = await response.json() as Record<string, unknown>;
    const items = Array.isArray(payload[key]) ? [...payload[key] as T[]] : [];
    const pageSize = Number(new URL(url, window.location.origin).searchParams.get('pageSize'));
    const total = Number(payload.total);
    if (pageSize >= 100 && Number.isFinite(total) && total > items.length) {
      const pageCount = Math.ceil(total / pageSize);
      for (let page = 2; page <= pageCount; page += 1) {
        const pageUrl = new URL(url, window.location.origin);
        pageUrl.searchParams.set('page', String(page));
        const next = await fetch(pageUrl.pathname + pageUrl.search, options);
        if (next.status === 403 || next.status === 404) return { state: 'unavailable', items: [], message: 'Access is not available for this account.' };
        if (!next.ok) throw new Error('Could not load this section.');
        const nextPayload = await next.json() as Record<string, unknown>;
        if (Array.isArray(nextPayload[key])) items.push(...nextPayload[key] as T[]);
      }
    }
    return { state: 'ready', items, ...(Number.isInteger(payload.unread) ? { unreadCount: Number(payload.unread) } : {}) };
  } catch {
    return { state: 'error', items: [], message: 'This section could not be loaded. Refresh to try again.' };
  }
}
function unavailable<T>(message: string): Section<T> { return { state: 'unavailable', items: [], message }; }

export default function EmployeeDashboardOverview() {
  const [identity, setIdentity] = useState<CurrentIdentity | null>(null);
  const [identityState, setIdentityState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [data, setData] = useState<DashboardData>(emptyData);
  const [busy, setBusy] = useState(false);
  const [attendanceActionError, setAttendanceActionError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const today = indiaDateKey();
  const range = useMemo(() => getDashboardMonthRange(new Date()), []);
  const upcomingTo = indiaDateKey(new Date(Date.now() + 366 * 24 * 60 * 60 * 1000));

  const load = useCallback(async (currentIdentity: CurrentIdentity) => {
    setRefreshing(true);
    const get = <T,>(permission: string, url: string, key = 'items') => hasAnyScope(currentIdentity, permission)
      ? fetchItems<T>(url, key)
      : Promise.resolve(unavailable<T>('This section is unavailable because the required permission is not assigned.'));
    const holidayRequest = hasScope(currentIdentity, 'holidays.view', 'ORG')
      ? fetchItems<Holiday>(`/api/holidays`, 'items')
      : Promise.resolve(unavailable<Holiday>('Company holiday access is not available for this account.'));
    const [attendance, tasks, leave, reports, meetings, holidays, notifications] = await Promise.all([
      get<Attendance>('attendance.view', `/api/attendance?employeeId=${currentIdentity.employee.id}&from=${range.from}&to=${range.to}&page=1&pageSize=100`),
      get<Task>('tasks.view', '/api/tasks?mine=assigned&page=1&pageSize=100'),
      get<LeaveRequest>('leave.view', `/api/leave?employeeId=${currentIdentity.employee.id}&page=1&pageSize=100`),
      get<DailyReport>('dailyreports.view', `/api/daily-reports?employeeId=${currentIdentity.employee.id}&from=${range.from}&to=${range.to}&page=1&pageSize=100`),
      get<Meeting>('meetings.view', `/api/meetings?from=${today}&to=${upcomingTo}&page=1&pageSize=100`),
      holidayRequest,
      get<Notification>('notifications.view_own', '/api/notifications?page=1&pageSize=5', 'notifications'),
    ]);
    setData({ attendance, tasks, leave, reports, meetings, holidays, notifications });
    setRefreshing(false);
  }, [range.from, range.to, today, upcomingTo]);

  useEffect(() => {
    let active = true;
    fetch('/api/me', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(async (response) => {
        if (!response.ok) throw new Error('Identity unavailable');
        return response.json() as Promise<CurrentIdentity>;
      })
      .then((result) => {
        if (!active) return;
        if (!result.authenticated || !result.eligible) throw new Error('Employee identity is not verified.');
        setIdentity(result);
        setIdentityState('ready');
        void load(result);
      })
      .catch(() => { if (active) setIdentityState('error'); });
    return () => { active = false; };
  }, [load]);

  useEffect(() => {
    if (!identity) return;
    const refreshDashboard = () => void load(identity);
    window.addEventListener(EMPLOYEE_DASHBOARD_REFRESH_EVENT, refreshDashboard);
    return () => window.removeEventListener(EMPLOYEE_DASHBOARD_REFRESH_EVENT, refreshDashboard);
  }, [identity, load]);

  const doAttendance = async (action: 'CHECK_IN' | 'CHECK_OUT') => {
    setBusy(true);
    setAttendanceActionError(null);
    try {
      const response = await fetch('/api/attendance', {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ action }),
      });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? 'Attendance could not be recorded.');
      if (identity) await load(identity);
    } catch (error) {
      setAttendanceActionError(error instanceof Error ? error.message : 'Attendance could not be recorded.');
    } finally { setBusy(false); }
  };

  const attendanceRecords = data.attendance.items;
  const todayAttendance = attendanceRecords.find((record) => record.date.slice(0, 10) === today);
  const employeeTasks = data.tasks.items;
  const openTasks = employeeTasks.filter((task) => !['COMPLETED', 'CANCELLED'].includes(task.status));
  const requests = data.leave.items;
  const pendingRequests = requests.filter((request) => request.status === 'PENDING');
  const todayReport = data.reports.items.find((report) => report.reportDate.slice(0, 10) === today);
  const employeeId = identity?.employee.id;
  const upcomingMeetings = data.meetings.items.filter((meeting) =>
    (meeting.hostId === employeeId || meeting.participants.some((participant) => participant.employeeId === employeeId))
      && meeting.scheduledAt >= new Date().toISOString() && meeting.status !== 'CANCELLED'
  ).slice(0, 4);
  const upcomingHolidays = data.holidays.items.filter((holiday) => holiday.date.slice(0, 10) >= today).slice(0, 4);
  const recentNotifications = data.notifications.items.slice(0, 5);
  const monthSummary = summarizeEmployeeAttendance(attendanceRecords, range.from.slice(0, 7));
  const checkInAllowed = hasAnyScope(identity, 'attendance.checkin');

  if (identityState === 'loading') return <p role="status" className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Loading your employee workspace…</p>;
  if (identityState === 'error' || !identity) return <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">Your verified employee identity is unavailable. Personal dashboard data has not been loaded.</p>;

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-5 rounded-2xl bg-gradient-to-r from-violet-700 via-purple-600 to-blue-600 p-5 text-white shadow-lg shadow-violet-700/15 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-violet-100">Employee workspace</p>
          <h1 className="mt-1 truncate text-xl font-black sm:text-2xl">{identity.employee.name}</h1>
          <p className="mt-1 text-xs text-violet-100">{identity.employee.designation} · {identity.employee.departmentName ?? 'Department unavailable'}</p>
          <p className="mt-2 text-[11px] text-white/85">Employee ID {identity.employee.employeeId} · {new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date())}</p>
        </div>
        <Link href="/employee/workspace/profile" className="inline-flex w-fit items-center gap-2 rounded-xl bg-white px-3.5 py-2.5 text-xs font-bold text-violet-700 shadow-sm transition hover:bg-violet-50"><UserRound className="h-4 w-4" /> My Profile</Link>
      </section>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <DashboardMetricCard label="Today's attendance" value={data.attendance.state === 'ready' ? todayAttendance ? todayAttendance.checkOutTime ? 'Checked out' : 'Checked in' : 'Not checked in' : 'Unavailable'} subtext={todayAttendance ? `In ${formatTime(todayAttendance.checkInTime)}${todayAttendance.checkOutTime ? ` · Out ${formatTime(todayAttendance.checkOutTime)}` : ''}` : 'India work date'} icon={Clock3} tone="blue" />
        <DashboardMetricCard label="Leave balances" value={identity.employee.leaveBalances ? `${identity.employee.leaveBalances.privilege} earned · ${identity.employee.leaveBalances.casual} casual` : 'Unavailable'} subtext={data.leave.state === 'ready' ? `${pendingRequests.length} pending request${pendingRequests.length === 1 ? '' : 's'}` : 'Request status unavailable'} icon={CalendarDays} tone="amber" />
        <DashboardMetricCard label="Assigned tasks" value={data.tasks.state === 'ready' ? `${employeeTasks.length} assigned` : 'Unavailable'} subtext={data.tasks.state === 'ready' ? `${openTasks.length} pending work` : 'Task status unavailable'} icon={ListTodo} tone="purple" />
        <DashboardMetricCard label="Daily work report" value={data.reports.state !== 'ready' ? 'Unavailable' : todayReport ? displayStatus(todayReport.status) : 'Not submitted'} subtext="Today's submission status" icon={FileText} tone="emerald" />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
        <section className={card}>
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-sm font-bold">Attendance</h2><p className="mt-1 text-xs text-muted-foreground">Today&apos;s check-in and this month&apos;s recorded attendance.</p></div><Link href="/employee/workspace/attendance" className="text-xs font-semibold text-primary hover:underline">My Attendance <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link></div>
          {data.attendance.state !== 'ready' ? <Unavailable section={data.attendance} /> : <>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Info label="Check-in" value={formatTime(todayAttendance?.checkInTime ?? null)} />
              <Info label="Check-out" value={formatTime(todayAttendance?.checkOutTime ?? null)} />
              <Info label="Recorded days" value={String(monthSummary.recordedDays)} />
              <Info label="Recorded hours" value={monthSummary.workHours.toFixed(1)} />
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Present {monthSummary.present} · Late {monthSummary.late} · Absent {monthSummary.absent} · Half day {monthSummary.halfDay} · On leave {monthSummary.onLeave}</p>
            {checkInAllowed && <div className="mt-4 flex flex-wrap gap-2">{!todayAttendance && <button type="button" disabled={busy} onClick={() => void doAttendance('CHECK_IN')} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{busy ? 'Saving…' : 'Check in'}</button>}{todayAttendance && !todayAttendance.checkOutTime && <button type="button" disabled={busy} onClick={() => void doAttendance('CHECK_OUT')} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{busy ? 'Saving…' : 'Check out'}</button>}{attendanceActionError && <p role="alert" className="self-center text-xs text-rose-700 dark:text-rose-300">{attendanceActionError}</p>}</div>}
            {!checkInAllowed && <p className="mt-3 text-xs text-muted-foreground">Check-in actions are unavailable because the required permission is not assigned.</p>}
          </>}
        </section>

        <section className={card}>
          <Header title="My assigned tasks" href="/employee/workspace/tasks" link="View tasks" icon={ListTodo} />
          {data.tasks.state !== 'ready' ? <Unavailable section={data.tasks} /> : employeeTasks.length ? <div className="mt-3 divide-y divide-border">{employeeTasks.slice(0, 5).map((task) => <article key={task.id} className="flex flex-col gap-2 py-3 first:pt-1 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><h3 className="truncate text-xs font-semibold">{task.title}</h3><p className="mt-1 text-[10px] text-muted-foreground">Due {formatDate(task.deadline)}</p></div><div className="flex gap-1.5"><StatusBadge label={displayStatus(task.priority)} variant={task.priority === 'CRITICAL' ? 'danger' : task.priority === 'HIGH' ? 'warning' : 'info'} /><StatusBadge label={displayStatus(task.status)} variant={requestStatusVariant(task.status)} /></div></article>)}</div> : <Empty>No tasks are assigned to you.</Empty>}
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className={card}>
          <Header title="Leave" href="/employee/workspace/leave" link="Apply for leave" icon={CalendarDays} />
          {identity.employee.leaveBalances ? <p className="mt-3 text-xs text-muted-foreground">Configured balances · Earned {identity.employee.leaveBalances.privilege} · Casual {identity.employee.leaveBalances.casual} · Sick {identity.employee.leaveBalances.sick}</p> : <p className="mt-3 text-xs text-muted-foreground">Configured leave balances are unavailable for this account.</p>}
          {data.leave.state !== 'ready' ? <Unavailable section={data.leave} /> : <>
            <p className="mt-2 text-xs text-muted-foreground">{pendingRequests.length} pending request{pendingRequests.length === 1 ? '' : 's'}</p>
            {requests.length ? <div className="mt-2 divide-y divide-border">{requests.slice(0, 4).map((request) => <article key={request.id} className="flex items-center justify-between gap-3 py-2.5"><div><p className="text-xs font-semibold">{request.leaveTypeLabel}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{formatDate(request.startDate)}{request.endDate.slice(0, 10) !== request.startDate.slice(0, 10) ? ` – ${formatDate(request.endDate)}` : ''} · {request.totalDays} day(s)</p></div><StatusBadge label={displayStatus(request.status)} variant={requestStatusVariant(request.status)} /></article>)}</div> : <Empty>No recent leave requests.</Empty>}
          </>}
        </section>

        <section className={card}>
          <Header title="Daily work report" href="/employee/workspace/reports" link="Reports" icon={FileText} />
          {data.reports.state !== 'ready' ? <Unavailable section={data.reports} /> : todayReport ? <div className="mt-3 rounded-xl border border-border p-3"><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold">Today&apos;s report submitted</p><StatusBadge label={displayStatus(todayReport.status)} variant={requestStatusVariant(todayReport.status)} /></div><p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{todayReport.workDescription}</p></div> : <p className="mt-3 text-xs text-muted-foreground">No daily work report has been submitted for today.</p>}
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className={card}>
          <Header title="Upcoming meetings" href="/employee/workspace/meetings" link="My meetings" icon={CalendarDays} />
          {data.meetings.state !== 'ready' ? <Unavailable section={data.meetings} /> : upcomingMeetings.length ? <div className="mt-3 space-y-2.5">{upcomingMeetings.map((meeting) => <article key={meeting.id} className="rounded-xl border border-border p-3"><div className="flex items-start justify-between gap-3"><div><h3 className="text-xs font-semibold">{meeting.title}</h3><p className="mt-1 text-[10px] text-muted-foreground">{new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(meeting.scheduledAt))} · {meeting.durationMinutes} min</p>{meeting.locationOrLink && <p className="mt-1 flex items-center gap-1 text-[10px] text-primary"><MapPin className="h-3 w-3" />{meeting.locationOrLink}</p>}</div><StatusBadge label={displayStatus(meeting.meetingType)} variant="info" /></div></article>)}</div> : <Empty>No upcoming meetings assigned.</Empty>}
        </section>

        <section className={card}>
          <Header title="Company holidays" href="/employee/workspace/leave" link="Leave workspace" icon={CalendarDays} />
          {data.holidays.state !== 'ready' ? <Unavailable section={data.holidays} /> : upcomingHolidays.length ? <div className="mt-3 divide-y divide-border">{upcomingHolidays.map((holiday) => <article key={holiday.id} className="flex items-center justify-between gap-3 py-2.5"><div><p className="text-xs font-semibold">{holiday.name}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{formatDate(holiday.date)}</p></div>{holiday.type && <StatusBadge label={holiday.type} variant="info" />}</article>)}</div> : <Empty>No upcoming company holidays are listed.</Empty>}
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[0.8fr_1.2fr]">
        <section className={card}>
          <Header title="Quick navigation" href="/employee/workspace/profile" link="My profile" icon={ArrowRight} />
          <nav aria-label="Employee workflows" className="mt-3 grid grid-cols-2 gap-2">{[
            ['Attendance', '/employee/workspace/attendance'], ['Leave', '/employee/workspace/leave'], ['Tasks', '/employee/workspace/tasks'], ['Daily reports', '/employee/workspace/reports'], ['Meetings', '/employee/workspace/meetings'], ['Notifications', '/employee/workspace/notifications'],
          ].map(([label, href]) => <Link key={href} href={href} className="rounded-xl border border-border px-3 py-2.5 text-xs font-semibold hover:bg-muted">{label}<ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link>)}</nav>
          <button type="button" onClick={() => identity && void load(identity)} disabled={refreshing} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />Refresh dashboard</button>
        </section>
        <section className={card}>
          <Header title="Recent notifications" href="/employee/workspace/notifications" link="Open notifications" icon={Bell} />
          {data.notifications.state === 'ready' && data.notifications.unreadCount !== undefined && <p className="mt-2 text-[11px] text-muted-foreground">{data.notifications.unreadCount} unread notification{data.notifications.unreadCount === 1 ? '' : 's'}</p>}
          {data.notifications.state !== 'ready' ? <Unavailable section={data.notifications} /> : recentNotifications.length ? <div className="mt-3 divide-y divide-border">{recentNotifications.map((notification) => <article key={notification.id} className="flex gap-3 py-3 first:pt-1"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300"><Bell className="h-4 w-4" /></span><div className="min-w-0"><p className="text-xs font-semibold">{notification.title}{!notification.isRead && <span className="ml-2 rounded-full bg-blue-100 px-1.5 py-0.5 text-[9px] text-blue-800">New</span>}</p><p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{notification.message}</p><p className="mt-1 text-[10px] text-muted-foreground">{formatDate(notification.createdAt)}</p>{employeeWorkspaceHref(notification.linkUrl) && <Link href={employeeWorkspaceHref(notification.linkUrl)!} className="mt-1 inline-block text-[10px] font-semibold text-primary hover:underline">View update</Link>}</div></article>)}</div> : <Empty>No recent notifications.</Empty>}
        </section>
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) { return <div className="rounded-xl bg-muted/50 p-3"><p className="text-[10px] font-semibold uppercase text-muted-foreground">{label}</p><p className="mt-1 text-sm font-bold">{value}</p></div>; }
function Empty({ children }: { children: import('react').ReactNode }) { return <p className="py-5 text-center text-xs text-muted-foreground">{children}</p>; }
function Unavailable<T>({ section }: { section: Section<T> }) { return <p className="mt-3 text-xs text-muted-foreground">{section.message ?? (section.state === 'loading' ? 'Loading…' : 'This section is unavailable.')}</p>; }
function Header({ title, href, link, icon: Icon }: { title: string; href: string; link: string; icon: typeof ArrowRight }) { return <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-2"><Icon className="h-4 w-4 text-violet-600 dark:text-violet-300" /><h2 className="text-sm font-bold">{title}</h2></div><Link href={href} className="text-xs font-semibold text-primary hover:underline">{link} <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link></div>; }
