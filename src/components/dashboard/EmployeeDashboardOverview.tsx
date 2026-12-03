'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Bell,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FileText,
  ListTodo,
  MapPin,
  UserRound,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { DashboardMetricCard } from '@/components/shared/DashboardMetricCard';
import { StatusBadge } from '@/components/shared/StatusBadge';
import EmployeeLearningPanel from './EmployeeLearningPanel';
import EmployeeProjectsPanel from './EmployeeProjectsPanel';
import {
  MOCK_EMPLOYEE_ANNOUNCEMENTS,
  MOCK_EMPLOYEE_MEETINGS,
} from '@/data/mock/employeeWorkspace';
import {
  getLocalDateKey,
  getWorkingDuration,
  OFFICE_ATTENDANCE_CHANGED_EVENT,
  OfficeAttendanceRecord,
  readOfficeAttendanceRecords,
} from '@/lib/attendance';
import {
  getPaidLeaveStatus,
  LEAVE_REQUESTS_CHANGED_EVENT,
  LEAVE_REQUESTS_STORAGE_KEY,
  LeaveRequest,
  readLeaveRequests,
} from '@/lib/leave';
import { canEmployeeViewDocument } from '@/lib/employeeAccess';

function formatDate(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function taskStatusVariant(status: string): 'success' | 'warning' | 'danger' | 'info' | 'purple' {
  if (status === 'Approved') return 'success';
  if (status === 'Returned') return 'danger';
  if (status === 'Submitted') return 'purple';
  if (status === 'In Progress') return 'warning';
  return 'info';
}

export default function EmployeeDashboardOverview() {
  const {
    currentEmployee,
    tasks,
    documents,
    notifications,
    dailyReports,
  } = useApp();
  const [attendanceRecords, setAttendanceRecords] = useState<OfficeAttendanceRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [taskFilter, setTaskFilter] = useState<'All' | 'To Do' | 'In Progress' | 'Completed'>('All');

  useEffect(() => {
    const refreshAttendance = () => {
      try {
        setAttendanceRecords(readOfficeAttendanceRecords());
        setAttendanceError(null);
      } catch {
        setAttendanceRecords([]);
        setAttendanceError('Attendance summary is unavailable because browser storage could not be read.');
      }
    };
    const refreshLeave = () => {
      try {
        setLeaveRequests(readLeaveRequests());
        setLeaveError(null);
      } catch {
        setLeaveRequests([]);
        setLeaveError('Leave summary is unavailable because browser storage could not be read.');
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === 'officehub.attendance.records.v1') refreshAttendance();
      if (event.key === null || event.key === LEAVE_REQUESTS_STORAGE_KEY) refreshLeave();
    };

    refreshAttendance();
    refreshLeave();
    window.addEventListener('storage', handleStorage);
    window.addEventListener(OFFICE_ATTENDANCE_CHANGED_EVENT, refreshAttendance);
    window.addEventListener(LEAVE_REQUESTS_CHANGED_EVENT, refreshLeave);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(OFFICE_ATTENDANCE_CHANGED_EVENT, refreshAttendance);
      window.removeEventListener(LEAVE_REQUESTS_CHANGED_EVENT, refreshLeave);
    };
  }, []);

  const employeeTasks = tasks.filter((task) => task.assignedToId === currentEmployee.id);
  const openTasks = employeeTasks.filter((task) => task.status !== 'Approved');
  const completedTasks = employeeTasks.length - openTasks.length;
  const today = getLocalDateKey();
  const overdueTaskCount = employeeTasks.filter((task) => task.dueDate < today && task.status !== 'Approved').length;
  const dueTodayTaskCount = employeeTasks.filter((task) => task.dueDate === today && task.status !== 'Approved').length;
  const projectNames = Array.from(new Set(employeeTasks.map((task) => task.project).filter(Boolean)));
  const activeProjectCount = projectNames.filter((name) =>
    employeeTasks.some((task) => task.project === name && task.status !== 'Approved')
  ).length;
  const completedProjectCount = projectNames.length - activeProjectCount;
  const isTaskOverdue = (task: (typeof employeeTasks)[number]) => task.dueDate < today && task.status !== 'Approved';
  const taskStatusRows = [
    { label: 'To do', color: 'bg-slate-400', count: employeeTasks.filter((task) => !isTaskOverdue(task) && (task.status === 'Assigned' || task.status === 'Returned')).length },
    { label: 'In progress', color: 'bg-blue-500', count: employeeTasks.filter((task) => !isTaskOverdue(task) && task.status === 'In Progress').length },
    { label: 'Awaiting review', color: 'bg-violet-500', count: employeeTasks.filter((task) => !isTaskOverdue(task) && task.status === 'Submitted').length },
    { label: 'Completed', color: 'bg-emerald-500', count: completedTasks },
    { label: 'Overdue', color: 'bg-rose-500', count: overdueTaskCount },
  ];
  const maxTaskCount = Math.max(1, ...taskStatusRows.map((row) => row.count));
  const visibleEmployeeTasks = employeeTasks.filter((task) => {
    if (taskFilter === 'To Do') return task.status === 'Assigned' || task.status === 'Returned';
    if (taskFilter === 'In Progress') return task.status === 'In Progress';
    if (taskFilter === 'Completed') return task.status === 'Approved';
    return true;
  });
  const taskFilterCounts = {
    All: employeeTasks.length,
    'To Do': employeeTasks.filter((task) => task.status === 'Assigned' || task.status === 'Returned').length,
    'In Progress': employeeTasks.filter((task) => task.status === 'In Progress').length,
    Completed: completedTasks,
  };
  const nextTask = employeeTasks
    .filter((task) => task.status === 'Assigned' || task.status === 'In Progress' || task.status === 'Returned')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const todayAttendance = attendanceRecords.find(
    (record) => record.employeeId === currentEmployee.id && record.date === today
  );
  const employeeAttendance = attendanceRecords.filter((record) => record.employeeId === currentEmployee.id);
  const employeeLeaveRequests = leaveRequests
    .filter((request) => request.employeeId === currentEmployee.id)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  const pendingLeaveRequests = employeeLeaveRequests.filter((request) => request.status === 'Pending');
  const leaveStatus = getPaidLeaveStatus(
    currentEmployee.joiningDate,
    currentEmployee.id,
    leaveRequests
  );
  const currentDate = new Date();
  const greeting = currentDate.getHours() < 12
    ? 'Good morning'
    : currentDate.getHours() < 17
    ? 'Good afternoon'
    : 'Good evening';
  const weekStart = new Date(currentDate);
  weekStart.setDate(currentDate.getDate() - ((currentDate.getDay() + 6) % 7));
  const weekDays = Array.from({ length: 5 }, (_, index) => {
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + index);
    const key = getLocalDateKey(date);
    return {
      key,
      label: date.toLocaleDateString('en-IN', { weekday: 'short' }),
      isFuture: key > today,
      present: employeeAttendance.some((record) => record.date === key),
    };
  });
  const upcomingMeetings = MOCK_EMPLOYEE_MEETINGS
    .filter((meeting) => meeting.attendeeIds.includes(currentEmployee.id) && new Date(meeting.startsAt).getTime() >= currentDate.getTime())
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .slice(0, 3);
  const attendanceDaysThisWeek = weekDays.filter((day) => day.present).length;
  const weeklyAttendancePercent = Math.round((attendanceDaysThisWeek / weekDays.length) * 100);
  const visibleDocuments = documents.filter((document) =>
    canEmployeeViewDocument(currentEmployee, document)
  );

  const recentActivities = useMemo(() => {
    const activities: { id: string; title: string; detail: string; date: string; icon: typeof ListTodo }[] = [
      ...employeeTasks.map((task) => ({
        id: `task-${task.id}`,
        title: `Task ${task.status.toLowerCase()}`,
        detail: task.title,
        date: task.completionEvidence?.submittedAt?.slice(0, 10) ?? task.startDate,
        icon: ListTodo,
      })),
      ...employeeLeaveRequests.map((request) => ({
        id: `leave-${request.id}`,
        title: `Leave request ${request.status.toLowerCase()}`,
        detail: `${request.leaveType} · ${formatDate(request.startDate)}`,
        date: request.submittedAt.slice(0, 10),
        icon: CalendarDays,
      })),
      ...employeeAttendance.map((record) => ({
        id: `attendance-${record.date}`,
        title: 'Attendance checked in',
        detail: `Checked in at ${record.checkInTime}`,
        date: record.date,
        icon: Clock3,
      })),
      ...visibleDocuments
        .filter((document) => document.owner === currentEmployee.name)
        .map((document) => ({
          id: `document-${document.id}`,
          title: 'Document uploaded',
          detail: document.name,
          date: document.uploadDate,
          icon: FileText,
        })),
      ...dailyReports
        .filter((report) => report.employeeId === currentEmployee.id)
        .map((report) => ({
          id: `report-${report.id}`,
          title: 'Daily work report submitted',
          detail: report.workDescription,
          date: report.date,
          icon: CheckCircle2,
        })),
      ...currentEmployee.activityHistory.map((activity, index) => ({
        id: `profile-${index}-${activity.date}`,
        title: 'Recent activity',
        detail: activity.action,
        date: activity.date,
        icon: UserRound,
      })),
      ...notifications
        .filter((notification) => !notification.userId || notification.userId === currentEmployee.id)
        .filter((notification) => notification.category !== 'Finance')
        .slice(0, 3)
        .map((notification) => ({
          id: `notification-${notification.id}`,
          title: notification.title,
          detail: notification.message,
          date: notification.createdAt ?? notification.timestamp,
          icon: Bell,
        })),
    ];

    return activities.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  }, [
    currentEmployee,
    dailyReports,
    employeeAttendance,
    employeeLeaveRequests,
    employeeTasks,
    notifications,
    visibleDocuments,
  ]);

  const attendanceStatus = attendanceError
    ? 'Unavailable'
    : todayAttendance
    ? todayAttendance.checkOutTime ? 'Checked out' : 'Checked in'
    : 'Not checked in';

  return (
    <div className="space-y-5">
      <section
        id="employee-profile"
        className="flex flex-col gap-5 rounded-2xl bg-gradient-to-r from-violet-800 via-violet-700 to-blue-700 p-5 text-white shadow-lg shadow-violet-700/15 sm:flex-row sm:items-center sm:justify-between sm:p-6"
      >
        <div className="flex min-w-0 items-center gap-4">
          <div
            role="img"
            aria-label={`${currentEmployee.name} profile`}
            className={`grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl border-2 border-white/40 text-xl font-black shadow-sm ${currentEmployee.avatarColor}`}
            style={currentEmployee.avatarUrl ? { backgroundImage: `url("${currentEmployee.avatarUrl}")`, backgroundPosition: 'center', backgroundSize: 'cover' } : undefined}
          >
            {!currentEmployee.avatarUrl && currentEmployee.avatarInitials}
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-violet-100">Employee overview</p>
            <h2 className="mt-1 truncate text-xl font-black sm:text-2xl">{greeting}, {currentEmployee.name}</h2>
            <p className="mt-1 text-xs text-violet-100">Here’s your work overview for today.</p>
            <p className="mt-1 text-xs text-violet-100">
              {currentEmployee.designation} · {currentEmployee.department}
            </p>
            <p className="mt-2 text-[11px] text-white/85">
              {currentEmployee.employmentStatus} · {currentEmployee.employmentType} · {currentDate.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ID {currentEmployee.permanentId}
            </p>
          </div>
        </div>
        <Link
          href="/my-profile"
          className="inline-flex w-fit items-center gap-2 rounded-xl bg-white px-3.5 py-2.5 text-xs font-bold text-violet-700 shadow-sm transition hover:bg-violet-50"
        >
          <UserRound className="h-4 w-4" /> My Profile
        </Link>
      </section>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Link href="/attendance" aria-label="View attendance" className="block transition hover:-translate-y-0.5">
          <DashboardMetricCard
            label="Attendance"
            value={`${attendanceDaysThisWeek} / ${weekDays.length} days`}
            subtext={`${weeklyAttendancePercent}% this week · ${attendanceStatus} today`}
            icon={Clock3}
            tone="emerald"
          />
        </Link>
        <Link href="/my-tasks" aria-label="View pending tasks" className="block transition hover:-translate-y-0.5">
          <DashboardMetricCard
            label="Pending tasks"
            value={`${openTasks.length}`}
            subtext={`${overdueTaskCount} overdue · ${dueTodayTaskCount} due today`}
            icon={ListTodo}
            tone="purple"
          />
        </Link>
        <Link href="/leave" aria-label="View leave balance" className="block transition hover:-translate-y-0.5">
          <DashboardMetricCard
            label="Leave balance"
            value={`${leaveStatus.remainingDays} days`}
            subtext={`${leaveStatus.approvedPaidDays} used · ${pendingLeaveRequests.length} pending`}
            icon={CalendarDays}
            tone="amber"
          />
        </Link>
        <Link href="/my-projects" aria-label="View projects" className="block transition hover:-translate-y-0.5">
          <DashboardMetricCard
            label="Projects"
            value={`${projectNames.length} assigned`}
            subtext={`${activeProjectCount} active · ${completedProjectCount} completed`}
            icon={BriefcaseBusiness}
            tone="indigo"
          />
        </Link>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">My work overview</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Your assigned work, grouped by current status.</p>
            </div>
            <Link href="/my-tasks" className="text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300">
              Open task list <ArrowRight className="ml-1 inline h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-5 space-y-3.5">
            {taskStatusRows.map((row) => (
              <div key={row.label} className="grid grid-cols-[104px_minmax(0,1fr)_28px] items-center gap-3">
                <span className="truncate text-[11px] font-medium text-slate-600 dark:text-slate-300">{row.label}</span>
                <div
                  className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                  role="progressbar"
                  aria-label={`${row.label} tasks`}
                  aria-valuenow={row.count}
                  aria-valuemin={0}
                  aria-valuemax={maxTaskCount}
                >
                  <div className={`h-full rounded-full ${row.color}`} style={{ width: `${(row.count / maxTaskCount) * 100}%` }} />
                </div>
                <span className="text-right text-xs font-bold tabular-nums text-slate-800 dark:text-slate-100">{row.count}</span>
              </div>
            ))}
            {!employeeTasks.length && (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                Your assigned tasks will appear here.
              </p>
            )}
          </div>
          <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Link href="/attendance" className="rounded-lg bg-violet-700 px-3 py-2 text-[11px] font-semibold text-white transition hover:bg-violet-800">
              Check attendance
            </Link>
            <Link href="/leave" className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
              Apply for leave
            </Link>
            <Link href="/my-learning" className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
              Continue learning
            </Link>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Reminders</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Your next meeting and closest task deadline.</p>
            </div>
            <Bell className="h-4 w-4 text-violet-700 dark:text-violet-300" />
          </div>
          {upcomingMeetings[0] ? (
            <article className="mt-4 rounded-xl bg-violet-50/80 p-3 dark:bg-violet-950/25">
              <p className="text-[10px] font-bold uppercase tracking-wide text-violet-800 dark:text-violet-300">Next meeting</p>
              <h3 className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">{upcomingMeetings[0].title}</h3>
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">{upcomingMeetings[0].time} · {upcomingMeetings[0].organizer}</p>
              <p className="mt-1 flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400"><MapPin className="h-3 w-3" /> {upcomingMeetings[0].location}</p>
            </article>
          ) : (
            <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">No upcoming meetings assigned.</p>
          )}
          {nextTask ? (
            <article className="mt-3 flex items-start justify-between gap-3 rounded-xl border border-slate-100 p-3 dark:border-slate-800">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{nextTask.dueDate < today ? 'Overdue task' : 'Next task due'}</p>
                <h3 className="mt-1 truncate text-xs font-semibold text-slate-900 dark:text-white">{nextTask.title}</h3>
                <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">Due {formatDate(nextTask.dueDate)}</p>
              </div>
              <StatusBadge label={nextTask.priority} variant={nextTask.priority === 'Critical' ? 'danger' : nextTask.priority === 'High' ? 'warning' : 'info'} />
            </article>
          ) : (
            <p className="mt-3 rounded-xl border border-dashed border-slate-200 p-3 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">No outstanding task deadlines.</p>
          )}
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Attendance summary</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Today’s check-in and your work week.</p>
            </div>
            <Link href="/attendance" className="text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300">
              My Attendance <ArrowRight className="ml-1 inline h-3.5 w-3.5" />
            </Link>
          </div>
          {attendanceError && <p role="alert" className="mt-3 text-xs text-rose-700 dark:text-rose-300">{attendanceError}</p>}
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Check-in</p>
              <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{todayAttendance?.checkInTime ?? '—'}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Check-out</p>
              <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{todayAttendance?.checkOutTime ?? '—'}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Working hours</p>
              <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                {todayAttendance?.checkOutTime
                  ? getWorkingDuration(todayAttendance.checkInTime, todayAttendance.checkOutTime) ?? '—'
                  : todayAttendance ? 'In progress' : '—'}
              </p>
            </div>
          </div>
          <div className="mt-4">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">This week</p>
            <div className="grid grid-cols-5 gap-2">
              {weekDays.map((day) => (
                <div key={day.key} className="rounded-xl border border-slate-100 px-2 py-2 text-center dark:border-slate-800">
                  <p className="text-[10px] font-semibold text-slate-500">{day.label}</p>
                  <div className="mt-2 flex h-12 items-end justify-center">
                    <span
                      className={`w-5 rounded-t-md ${
                        day.present
                          ? 'bg-violet-500'
                          : day.isFuture
                          ? 'bg-slate-200 dark:bg-slate-700'
                          : 'bg-rose-200 dark:bg-rose-950'
                      }`}
                      style={{ height: day.present ? '100%' : day.isFuture ? '38%' : '18%' }}
                      aria-hidden="true"
                    />
                  </div>
                  <p className={`mt-1 text-[10px] font-bold ${
                    day.present
                      ? 'text-violet-700 dark:text-violet-300'
                      : day.isFuture
                      ? 'text-slate-400'
                      : 'text-slate-500'
                  }`}>
                    {day.present ? 'Present' : day.isFuture ? 'Upcoming' : 'No record'}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">My Tasks</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Track your personal workload and progress.</p>
            </div>
            <Link href="/my-tasks" className="text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300">
              View All <ArrowRight className="ml-1 inline h-3.5 w-3.5" />
            </Link>
          </div>
          <div role="tablist" aria-label="Filter tasks by status" className="mt-4 flex flex-wrap gap-1.5">
            {(['All', 'To Do', 'In Progress', 'Completed'] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                role="tab"
                aria-selected={taskFilter === filter}
                onClick={() => setTaskFilter(filter)}
                className={`rounded-lg px-2.5 py-1.5 text-[10px] font-semibold transition ${
                  taskFilter === filter
                    ? 'bg-violet-700 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {filter} <span className="ml-1 tabular-nums opacity-75">{taskFilterCounts[filter]}</span>
              </button>
            ))}
          </div>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {visibleEmployeeTasks.slice(0, 5).map((task) => (
              <article key={task.id} className="flex flex-col gap-2 py-3 first:pt-1 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h3 className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">{task.title}</h3>
                  <p className="mt-1 truncate text-[10px] text-slate-500 dark:text-slate-400">{task.project} · Due {formatDate(task.dueDate)}</p>
                  <div className="mt-2 h-1.5 max-w-48 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-label={`${task.title} progress`} aria-valuenow={task.progressPct} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full bg-violet-500" style={{ width: `${task.progressPct}%` }} />
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <StatusBadge label={task.priority} variant={task.priority === 'Critical' ? 'danger' : task.priority === 'High' ? 'warning' : 'info'} />
                  <StatusBadge label={task.status === 'Returned' ? 'Overdue' : task.status} variant={taskStatusVariant(task.status)} />
                </div>
              </article>
            ))}
            {!visibleEmployeeTasks.length && <p className="py-6 text-center text-xs text-slate-500">No tasks match this status.</p>}
          </div>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Leave summary</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {leaveStatus.remainingDays} paid leave days available · {pendingLeaveRequests.length} pending
              </p>
            </div>
            <Link href="/leave" className="rounded-lg bg-violet-700 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-800">
              Apply Leave
            </Link>
          </div>
          {leaveError && <p role="alert" className="mt-3 text-xs text-rose-700 dark:text-rose-300">{leaveError}</p>}
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {employeeLeaveRequests.slice(0, 3).map((request) => (
              <article key={request.id} className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{request.leaveType}</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">{formatDate(request.startDate)}{request.endDate !== request.startDate ? ` – ${formatDate(request.endDate)}` : ''}</p>
                </div>
                <StatusBadge label={request.status} variant={request.status === 'Approved' ? 'success' : request.status === 'Pending' ? 'warning' : request.status === 'Cancelled' ? 'default' : 'danger'} />
              </article>
            ))}
            {!employeeLeaveRequests.length && <p className="py-5 text-center text-xs text-slate-500">No recent leave requests.</p>}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Upcoming meetings</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Meetings assigned to you.</p>
            </div>
            <Link href="/meetings" className="text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300">
              My Meetings <ArrowRight className="ml-1 inline h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-3 space-y-2.5">
            {upcomingMeetings.map((meeting) => (
              <article key={meeting.id} className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">{meeting.title}</h3>
                    <p className="mt-1 text-[10px] text-slate-500">{meeting.time} · {meeting.organizer}</p>
                    <p className="mt-1 flex items-center gap-1 text-[10px] text-blue-700 dark:text-blue-300">
                      <MapPin className="h-3 w-3" /> {meeting.location}
                    </p>
                  </div>
                  <StatusBadge label={meeting.type} variant="info" />
                </div>
              </article>
            ))}
            {!upcomingMeetings.length && <p className="py-5 text-center text-xs text-slate-500">No upcoming meetings assigned.</p>}
          </div>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <EmployeeProjectsPanel compact />
        <EmployeeLearningPanel compact />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Company Announcements</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Latest employee updates.</p>
            </div>
            <Link href="/announcements" aria-label="View all announcements" className="rounded-lg p-1 text-violet-600 hover:bg-violet-50 dark:text-violet-300 dark:hover:bg-violet-950/40">
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="mt-3 space-y-2.5">
            {MOCK_EMPLOYEE_ANNOUNCEMENTS.map((announcement) => (
              <article key={announcement.id} className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">{announcement.title}</h3>
                  <StatusBadge label={announcement.priority} variant={announcement.priority === 'High' ? 'warning' : 'default'} />
                </div>
                <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-slate-300">{announcement.description}</p>
                <p className="mt-2 text-[10px] text-slate-400">Published by {announcement.publisher} · {formatDate(announcement.publishedDate)}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Recent Activity</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Updates from your workspace.</p>
            </div>
            <Link href="/notifications" aria-label="Open notifications" className="rounded-lg p-1 text-violet-700 hover:bg-violet-50 dark:text-violet-300 dark:hover:bg-violet-950/40">
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {recentActivities.map((activity) => {
              const Icon = activity.icon;
              return (
                <article key={activity.id} className="flex gap-3 py-3 first:pt-1">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{activity.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">{activity.detail}</p>
                    <p className="mt-1 text-[10px] text-slate-400">{formatDate(activity.date)}</p>
                  </div>
                </article>
              );
            })}
            {!recentActivities.length && <p className="py-5 text-center text-xs text-slate-500">No recent activity to show.</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
