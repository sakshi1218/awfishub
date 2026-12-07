'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Building2, CheckSquare, Lock, ArrowRight, Activity, CalendarDays, Flag } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PERMANENT_DEPARTMENTS } from '@/data/constants/departments';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { DailyWorkReport, DepartmentType, Employee, TaskItem } from '@/types';
import { MOCK_LEAVE_HISTORY } from '@/data/mock/leave-history';

const departmentWorkflows: Record<DepartmentType, string[]> = {
  Media: [
    'Reach, views, likes, comments, shares and engagement by platform, content type and publication date.',
    'Podcast topic, guest/contact, presenter, recording, greeting, editing, publishing and guest timeline.',
    'Reel workflow: Assigned, Editing, Review, Approved and Posted, with editor feedback and publication.',
  ],
  'Sales Department': [
    'College visits, TPO contacts, visit notes, follow-ups, pitches, FDP proposals and agreements.',
    'Central client directory, ownership and interaction history.',
    'Lead pipeline from New through Won or Lost, including lost reason and competitor details.',
    'CRM analytics for active, converted and lost leads, conversion rate, source and pipeline.',
  ],
  TeleCaller: [
    'Student contact, call date, assigned telecaller, course interest and technical background.',
    'Call outcomes, follow-up date, counseling status and conversion status.',
  ],
  Trainer: [
    'Assigned batches, session schedules, student attendance, progress and course completion.',
  ],
  Counselor: [
    'Student profiles, counseling sessions, interests, guidance, follow-ups and enrollment outcomes.',
    'Sensitive counseling notes are not shown in this department overview.',
  ],
  'Technical Team': [
    'Technical tasks, internal projects, bug reports, developer assignment, priority and deadlines.',
    'Resolution status and supporting documentation.',
  ],
  Interns: [
    'Assigned tasks, daily work reports, weekly progress and mentor assignment.',
    'Mentor feedback and task completion history.',
  ],
  'Operation Team': [
    'Cross-department coordination, campaign execution and event logistics.',
    'Operational tasks, workload, pending activities and daily/weekly reports.',
  ],
};

const formatNumber = (value: number) => new Intl.NumberFormat('en-IN').format(value);
const formatDate = (value: string) => new Date(`${value}T00:00:00`).toLocaleDateString();

function DepartmentEmployeeProfile({
  employee,
  employeeDirectory,
  tasks,
  dailyReports,
}: {
  employee: Employee;
  employeeDirectory: Employee[];
  tasks: TaskItem[];
  dailyReports: DailyWorkReport[];
}) {
  const completedTasks = tasks.filter((task) => task.status === 'Approved');
  const pendingTasks = tasks.filter((task) => task.status !== 'Approved');
  const priorityTasks = tasks
    .filter((task) => task.status !== 'Approved' && (task.priority === 'Critical' || task.priority === 'High'))
    .sort((a, b) => {
      const priorityOrder = { Critical: 0, High: 1, Medium: 2, Low: 3 };
      return priorityOrder[a.priority] - priorityOrder[b.priority] || a.dueDate.localeCompare(b.dueDate);
    });
  const leaveHistory = MOCK_LEAVE_HISTORY[employee.permanentId] || [];
  const recentReports = [...dailyReports]
    .filter((report) => report.employeeId === employee.id)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3);
  const reportingDirector =
    employeeDirectory.find((person) => person.id === employee.reportingDirectorId)?.name ||
    employee.reportingDirectorId ||
    'Not assigned';

  const profileFields = [
    ['Unique employee ID', employee.permanentId],
    ['Full name', employee.name],
    ['Email', employee.email || 'Not provided'],
    ['Contact number', employee.phone || 'Not provided'],
    ['Designation', employee.designation],
    ['Department', employee.department],
    ['Team', employee.team],
    ['Employment type', employee.employmentType],
    ['Joining date', formatDate(employee.joiningDate)],
    ['Reporting manager', employee.reportingManagerName || 'Not assigned'],
    ['Reporting director', reportingDirector],
    ['Assigned role', employee.role.replace(/_/g, ' ')],
    ['Role seat', employee.roleSeatId],
    ['Employment status', employee.employmentStatus],
  ];

  return (
    <div className="space-y-5">
      <section className="flex items-center gap-4 rounded-xl bg-gradient-to-r from-info to-accent p-4 text-text">
        <div className={`relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl ${employee.avatarColor} text-lg font-bold`}>
          {employee.avatarInitials}
          {employee.avatarUrl && (
            <Image
              src={employee.avatarUrl}
              alt={`${employee.name} profile`}
              fill
              sizes="56px"
              unoptimized
              className="object-cover"
              onError={(event) => {
                event.currentTarget.style.display = 'none';
              }}
            />
          )}
        </div>
        <div className="min-w-0">
          <h4 className="truncate text-lg font-bold">{employee.name}</h4>
          <p className="text-xs text-info">{employee.designation} · {employee.role.replace(/_/g, ' ')}</p>
          <p className="font-mono text-[11px] text-info">{employee.permanentId}</p>
        </div>
        <StatusBadge label={employee.employmentStatus} variant={employee.employmentStatus === 'Active' ? 'success' : 'warning'} />
      </section>

      <section className="rounded-2xl border bg-gradient-to-br p-4 border-danger/30 from-danger/10 to-surface">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-danger/15 text-danger">
              <Flag className="h-4 w-4" />
            </span>
            <div>
              <h4 className="font-bold uppercase tracking-wider text-[11px] text-text">Priority tasks</h4>
              <p className="text-[10px] text-muted">Critical and high-priority assignments</p>
            </div>
          </div>
          <span className="rounded-full px-2.5 py-1 text-[10px] font-bold bg-danger/15 text-danger">
            {priorityTasks.length} {priorityTasks.length === 1 ? 'task' : 'tasks'}
          </span>
        </div>
        {priorityTasks.length ? (
          <div className="mt-3 space-y-2">
            {priorityTasks.map((task) => (
              <div key={task.id} className="rounded-xl border p-3 border-danger/30 bg-card/70">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-text">{task.title}</p>
                    <p className="mt-0.5 text-[10px] text-muted">{task.id} · Due {formatDate(task.dueDate)}</p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <StatusBadge label={task.priority} variant={task.priority === 'Critical' ? 'danger' : 'warning'} />
                    <StatusBadge label={task.status} variant="info" />
                  </div>
                </div>
                <p className="mt-2 text-[10px] text-text">{task.description}</p>
                <div className="mt-2 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
                    <div className={`h-full rounded-full ${task.priority === 'Critical' ? 'bg-danger' : 'bg-warning'}`} style={{ width: `${task.progressPct}%` }} />
                  </div>
                  <span className="w-9 text-right text-[10px] font-semibold text-muted">{task.progressPct}%</span>
                </div>
              </div>
            ))}
          </div>
        ) : <p className="mt-3 rounded-xl border border-dashed p-3 text-xs italic text-muted border-danger/30">No priority tasks are assigned.</p>}
      </section>

      <section>
        <h4 className="mb-2 font-bold uppercase tracking-wider text-[11px] text-text">
          Employee profile
        </h4>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {profileFields.map(([label, value]) => (
            <div key={label} className="rounded-xl border p-3 border-border bg-surface-2/50">
              <span className="text-[10px] font-bold uppercase text-muted">{label}</span>
              <p className="mt-0.5 break-words font-semibold text-text">{value}</p>
            </div>
          ))}
        </div>
        <div className="mt-2 rounded-xl border p-3 border-border bg-surface-2/50">
          <span className="text-[10px] font-bold uppercase text-muted">Profile</span>
          <p className="mt-0.5 text-text">{employee.bio || 'No profile summary provided.'}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <span className="text-[10px] font-bold uppercase text-muted">Responsibilities</span>
              {employee.responsibilities.length ? (
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-text">
                  {employee.responsibilities.map((item) => <li key={item}>{item}</li>)}
                </ul>
              ) : <p className="mt-1 text-muted">Not listed</p>}
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-muted">Skills</span>
              <p className="mt-1 text-text">
                {employee.skills.length ? employee.skills.join(', ') : 'Not listed'}
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border p-4 border-border bg-card">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-accent" />
          <div>
            <h4 className="font-bold uppercase tracking-wider text-[11px] text-text">Leave history</h4>
            <p className="mt-1 text-[10px] text-muted">Leave requests recorded for this employee.</p>
          </div>
        </div>
        {leaveHistory.length ? (
          <div className="mt-3 space-y-2">
            {leaveHistory.map((record) => (
              <div key={record.id} className="flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between border-border bg-surface-2/50">
                <div>
                  <p className="font-semibold text-text">{record.leaveType} leave · {record.totalDays} day{record.totalDays === 1 ? '' : 's'}</p>
                  <p className="mt-0.5 text-[10px] text-muted">{formatDate(record.startDate)}{record.startDate !== record.endDate ? ` – ${formatDate(record.endDate)}` : ''} · {record.reason}</p>
                </div>
                <span className={`w-fit rounded-full px-2 py-0.5 text-[10px] font-bold ${record.status === 'Approved' ? 'bg-success/15 text-success' : record.status === 'Pending' ? 'bg-warning/15 text-warning' : 'bg-danger/15 text-danger'}`}>{record.status}</span>
              </div>
            ))}
          </div>
        ) : <p className="mt-3 rounded-xl p-3 text-xs italic text-muted bg-surface-2/50">No leave history recorded for this employee.</p>}
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h4 className="font-bold uppercase tracking-wider text-[11px] text-text">Assigned tasks</h4>
          <span className="text-[10px] text-muted">{completedTasks.length} complete · {pendingTasks.length} pending</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {[
            { title: 'In progress / pending', items: pendingTasks },
            { title: 'Completed', items: completedTasks },
          ].map(({ title, items }) => (
            <div key={title} className="rounded-xl border p-3 border-border bg-surface-2/50">
              <h5 className="mb-2 font-bold text-text">{title} ({items.length})</h5>
              {items.length ? (
                <ul className="space-y-2">
                  {items.map((task) => (
                    <li key={task.id} className="border-t pt-2 first:border-0 first:pt-0 border-border">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-text">{task.title}</span>
                        <StatusBadge label={task.status} variant={task.status === 'Approved' ? 'success' : 'info'} />
                      </div>
                      <p className="mt-1 text-[10px] text-muted">
                        {task.id} · {task.project} · Due {formatDate(task.dueDate)} · {task.progressPct}% complete
                      </p>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-muted italic">No {title.toLowerCase()}.</p>}
            </div>
          ))}
        </div>
      </section>

      <section>
        <h4 className="mb-2 font-bold uppercase tracking-wider text-[11px] text-text">
          Daily work reports
        </h4>
        {recentReports.length ? (
          <div className="space-y-2">
            {recentReports.map((report) => (
              <div key={report.id} className="rounded-xl border p-3 border-border bg-surface-2/50">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-bold text-text">{formatDate(report.date)}</span>
                  <span className="text-muted">{report.timeSpentHours} hrs · {report.status}</span>
                </div>
                <p className="mt-1 text-text">{report.workDescription}</p>
              </div>
            ))}
          </div>
        ) : <p className="text-muted italic">No daily work reports submitted.</p>}
      </section>

      <section>
        <h4 className="mb-2 font-bold uppercase tracking-wider text-[11px] text-text">
          Activity and profile update history
        </h4>
        {employee.activityHistory.length ? (
          <ul className="space-y-2">
            {employee.activityHistory.slice(0, 5).map((activity, index) => (
              <li key={`${activity.date}-${index}`} className="rounded-lg p-2.5 bg-surface-2/50 text-text">
                <span className="font-semibold">{formatDate(activity.date)}</span> · {activity.action}
              </li>
            ))}
          </ul>
        ) : <p className="text-muted italic">No activity history available.</p>}
      </section>
    </div>
  );
}

export default function DepartmentsPage() {
  const router = useRouter();
  const {
    employees,
    dailyReports,
    campaigns,
    socialMetrics,
    podcasts,
    reels,
    crmLeads,
    colleges,
    openMarketLeads,
    telecallerRecords,
    counselingSessions,
    technicalBugs,
    batches,
    students,
    events,
    currentRole,
    currentEmployee,
    getDirectorAllowedDepartments,
    getVisibleTasksForCurrentUser,
    getPriorityConflicts,
  } = useApp();
  const [selectedDept, setSelectedDept] = useState<string | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const departmentRoutes: Partial<Record<DepartmentType, string>> = {
    Media: '/media',
    'Sales Department': '/sales',
    TeleCaller: '/telecaller',
    Trainer: '/trainer/dashboard',
    Counselor: '/counselor/dashboard',
    'Technical Team': '/technical/dashboard',
  };

  const allowedDirectorDepts =
    currentRole === 'DIRECTOR' ? getDirectorAllowedDepartments(currentEmployee.id) : null;

  const visibleDepartments = (allowedDirectorDepts
    ? PERMANENT_DEPARTMENTS.filter((d) => allowedDirectorDepts.includes(d.name))
    : PERMANENT_DEPARTMENTS
  ).filter((department) =>
    department.name !== 'Media' &&
    department.name !== 'Sales Department' &&
    department.name !== 'Technical Team' &&
    department.name !== 'Interns' &&
    department.name !== 'Operation Team'
  );

  const visibleTasks = getVisibleTasksForCurrentUser();
  const allConflicts = getPriorityConflicts();
  const selectedMember = employees.find((employee) => employee.id === selectedMemberId) || null;
  const selectedMemberTasks = selectedMember
    ? visibleTasks.filter((task) => task.assignedToId === selectedMember.id)
    : [];

  const getDepartmentSnapshot = (departmentName: DepartmentType) => {
    const departmentTasks = visibleTasks.filter((task) => task.department === departmentName);

    switch (departmentName) {
      case 'Media': {
        const totalReach = socialMetrics.reduce((total, item) => total + item.reach, 0);
        const interactions = socialMetrics.reduce(
          (total, item) => total + item.likes + item.comments + item.shares,
          0
        );
        const engagementRate = totalReach === 0 ? 0 : (interactions / totalReach) * 100;
        return [
          { label: 'Social reach', value: formatNumber(totalReach) },
          { label: 'Total interactions', value: formatNumber(interactions) },
          { label: 'Engagement rate', value: `${engagementRate.toFixed(1)}%` },
          { label: 'Podcast episodes', value: String(podcasts.length) },
          { label: 'Reels in review', value: String(reels.filter((reel) => reel.stage === 'Review').length) },
        ];
      }
      case 'Sales Department': {
        const leads = [...crmLeads, ...openMarketLeads];
        const wonLeads = leads.filter((lead) => lead.stage === 'Won').length;
        const lostLeads = leads.filter((lead) => lead.stage === 'Lost').length;
        const activeLeads = leads.length - wonLeads - lostLeads;
        const conversionRate = leads.length === 0 ? 0 : (wonLeads / leads.length) * 100;
        return [
          { label: 'Pipeline leads', value: String(leads.length) },
          { label: 'Active', value: String(activeLeads) },
          { label: 'Won / Lost', value: `${wonLeads} / ${lostLeads}` },
          { label: 'Conversion rate', value: `${conversionRate.toFixed(1)}%` },
          { label: 'College visits', value: formatNumber(colleges.reduce((total, college) => total + college.visitCount, 0)) },
        ];
      }
      case 'TeleCaller':
        return [
          { label: 'Student records', value: String(telecallerRecords.length) },
          { label: 'Interested', value: String(telecallerRecords.filter((record) => record.callOutcome === 'Interested').length) },
          { label: 'Callbacks', value: String(telecallerRecords.filter((record) => record.callOutcome === 'Call Back').length) },
          { label: 'Converted', value: String(telecallerRecords.filter((record) => record.conversionStatus === 'Converted').length) },
        ];
      case 'Trainer': {
        const activeBatches = batches.filter((batch) => batch.batchStatus === 'Ongoing');
        const activeBatchIds = new Set(activeBatches.map((batch) => batch.id));
        return [
          { label: 'Active batches', value: String(activeBatches.length) },
          { label: 'Students in active batches', value: formatNumber(activeBatches.reduce((total, batch) => total + batch.studentCount, 0)) },
          { label: 'At-risk students', value: String(students.filter((student) => student.status === 'At Risk' && activeBatchIds.has(student.batchId)).length) },
          { label: 'Sessions completed', value: `${activeBatches.reduce((total, batch) => total + batch.completedSessions, 0)} / ${activeBatches.reduce((total, batch) => total + batch.totalSessions, 0)}` },
        ];
      }
      case 'Counselor':
        return [
          { label: 'Counseling sessions', value: String(counselingSessions.length) },
          { label: 'Enrolled', value: String(counselingSessions.filter((session) => session.outcome === 'Enrolled').length) },
          { label: 'Follow-up needed', value: String(counselingSessions.filter((session) => session.outcome === 'Follow-up Needed').length) },
          { label: 'Restricted notes', value: String(counselingSessions.filter((session) => session.restrictedSensitiveNote).length) },
        ];
      case 'Technical Team':
        return [
          { label: 'Open issues', value: String(technicalBugs.filter((bug) => bug.status !== 'Resolved').length) },
          { label: 'Critical issues', value: String(technicalBugs.filter((bug) => bug.priority === 'Critical' && bug.status !== 'Resolved').length) },
          { label: 'Resolved', value: String(technicalBugs.filter((bug) => bug.status === 'Resolved').length) },
          { label: 'Department tasks', value: String(departmentTasks.length) },
        ];
      case 'Interns': {
        const internIds = new Set(employees.filter((employee) => employee.department === 'Interns').map((employee) => employee.id));
        const internTasks = departmentTasks.filter((task) => internIds.has(task.assignedToId));
        return [
          { label: 'Interns', value: String(internIds.size) },
          { label: 'Assigned tasks', value: String(internTasks.length) },
          { label: 'Completed tasks', value: String(internTasks.filter((task) => task.status === 'Approved').length) },
          { label: 'Daily reports', value: String(dailyReports.filter((report) => internIds.has(report.employeeId)).length) },
        ];
      }
      case 'Operation Team': {
        const activeEvents = events.filter(
          (event) => event.participatingDepartments.includes('Operation Team') && event.status !== 'Completed'
        );
        const activeCampaigns = campaigns.filter(
          (campaign) => campaign.participatingDepartments.includes('Operation Team') && campaign.status !== 'Completed'
        );
        return [
          { label: 'Active events', value: String(activeEvents.length) },
          { label: 'Active campaigns', value: String(activeCampaigns.length) },
          { label: 'Pending tasks', value: String(departmentTasks.filter((task) => task.status !== 'Approved').length) },
          { label: 'Daily reports', value: String(dailyReports.filter((report) => report.department === 'Operation Team').length) },
        ];
      }
    }
  };

  return (
    <div className="department-workspace space-y-6">
      <PageHeader
        title="Department Dashboard"
        subtitle="Select a department to view its current work, workflows and team members without leaving this dashboard."
        icon={Building2}
        badge={`${visibleDepartments.length} Authorized Units`}
      />

      {currentRole === 'DIRECTOR' && (
        <div className="p-3 rounded-xl bg-surface-2/60 border border-border text-xs text-text flex items-center gap-2">
          <Lock className="w-4 h-4 text-accent shrink-0" />
          Showing only departments assigned to <b>{currentEmployee.name}</b>. Other Directors&apos; departments and private metrics are hidden.
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {visibleDepartments.map((department) => (
            <button
              type="button"
              key={department.id}
              onClick={() => {
                const route = departmentRoutes[department.name];
                if (route) {
                  router.push(route);
                  return;
                }
                setSelectedMemberId(null);
                setSelectedDept(department.name);
              }}
              aria-label={`Open ${department.name} workspace`}
              className="group w-full overflow-hidden rounded-2xl border border-border bg-card p-0 text-left shadow-sm transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="h-1 bg-primary" />
              <div className="flex min-h-[250px] flex-col p-5">
                <div className="flex items-start justify-between gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-surface-2 text-primary">
                  <Building2 className="h-5 w-5" />
                </span>
                <span className="text-[10px] font-semibold text-muted">Workspace</span>
                </div>
                <span className="mt-5 block min-w-0">
                  <span className="block text-lg font-bold tracking-tight transition-colors group-hover:text-primary text-text">{department.name}</span>
                  <span className="mt-2 block text-sm leading-6 line-clamp-3 text-muted">{department.description}</span>
                </span>
                <div className="mt-auto flex items-center justify-between border-t border-border pt-3 text-xs"><span className="font-semibold text-text">Open workspace</span><span className="text-lg text-muted transition-transform group-hover:translate-x-1">→</span></div>
              </div>
            </button>
        ))}
        {false && <button
          type="button"
          onClick={() => router.push('/media')}
          aria-label="Open Podcast workspace"
          className="group w-full overflow-hidden rounded-2xl border p-0 text-left shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent border-border bg-card"
        >
          <div className="h-1.5 bg-gradient-to-r from-danger to-warning" />
          <div className="flex min-h-32 items-start gap-4 bg-gradient-to-br px-5 py-6 transition from-surface via-surface to-surface-2 group-hover:from-surface-2 group-hover:to-warning/10">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-danger/30 bg-danger/15 text-danger">🎙️</span>
            <span className="min-w-0"><span className="block text-base font-black tracking-tight transition text-text group-hover:text-danger">Podcast</span><span className="mt-2 block text-xs leading-5 line-clamp-3 text-muted">Manage podcast episodes, guests, production and publishing workflows.</span></span>
          </div>
        </button>}
      </div>

      {selectedDept && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/60 backdrop-blur-sm p-4">
          <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border p-6 text-xs shadow-2xl border-border bg-card">
            <div className="mb-5 flex shrink-0 items-center justify-between gap-3 rounded-2xl border bg-gradient-to-r p-4 border-border from-surface-2 via-surface to-accent/10">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-info text-text shadow-md">
                  {selectedMember ? selectedMember.avatarInitials : <Building2 className="h-5 w-5" />}
                </div>
                <h3 className="text-base font-bold text-text">
                  {selectedMember ? (
                    <>
                      {selectedMember.name}
                      <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-wide text-primary dark:text-primary">
                        Employee profile · {selectedMember.designation}
                      </span>
                    </>
                  ) : (
                    <>
                      {selectedDept} Department
                      <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-wide text-primary dark:text-primary">
                        Current work · workflows · team
                      </span>
                    </>
                  )}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {selectedMember && (
                  <button
                    onClick={() => setSelectedMemberId(null)}
                    className="whitespace-nowrap rounded-xl border px-3 py-2 font-bold shadow-sm transition border-muted/50 bg-surface-2 text-accent hover:bg-border"
                  >
                    Back to department
                  </button>
                )}
                <button
                  onClick={() => {
                    setSelectedDept(null);
                    setSelectedMemberId(null);
                  }}
                  className="rounded-xl border px-3 py-2 font-bold text-muted transition hover:text-danger border-border bg-surface-2 hover:bg-danger/15"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {selectedMember ? (
                <DepartmentEmployeeProfile
                  employee={selectedMember}
                  employeeDirectory={employees}
                  tasks={selectedMemberTasks}
                  dailyReports={dailyReports}
                />
              ) : (() => {
              const department = PERMANENT_DEPARTMENTS.find((item) => item.name === selectedDept);
              if (!department) return null;
              const departmentTasks = visibleTasks.filter((task) => task.department === department.name);
              const activeTasks = departmentTasks.filter((task) => task.status !== 'Approved');
              const completedDepartmentTasks = departmentTasks.filter((task) => task.status === 'Approved');
              const orderedTasks = [...activeTasks, ...completedDepartmentTasks];
              const taskAssigneeIds = new Set(departmentTasks.map((task) => task.assignedToId));
              const departmentMembers = employees.filter(
                (employee) => employee.department === department.name || taskAssigneeIds.has(employee.id)
              );

              return (
                <>
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {getDepartmentSnapshot(department.name).map((metric) => (
                      <div key={metric.label} className="rounded-2xl border bg-gradient-to-br p-4 shadow-sm border-border from-surface-2 to-accent/10">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">{metric.label}</p>
                        <p className="mt-1 text-xl font-black tracking-tight text-text">{metric.value}</p>
                      </div>
                    ))}
                  </div>

                  <div className="grid md:grid-cols-2 gap-4">
                    <section className="rounded-2xl border p-4 shadow-sm border-border bg-card">
                      <h4 className="mb-3 flex items-center gap-2 font-bold text-text">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-primary">
                          <Activity className="h-4 w-4" />
                        </span>
                        Department workflows
                      </h4>
                      <ul className="space-y-2.5 text-text">
                        {departmentWorkflows[department.name].map((workflow) => (
                          <li key={workflow} className="flex gap-2.5 rounded-xl p-2.5 bg-surface-2/70">
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-black bg-accent-soft text-primary">✓</span>
                            <span className="leading-relaxed">{workflow}</span>
                          </li>
                        ))}
                      </ul>
                      {department.name === 'Counselor' && (
                        <p className="flex items-center gap-1.5 mt-3 text-warning">
                          <Lock className="w-3.5 h-3.5" />
                          Restricted counseling notes are not displayed in this overview.
                        </p>
                      )}
                    </section>

                    <section className="rounded-2xl border p-4 shadow-sm border-border bg-card">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="font-bold text-text">Team members & contributors</h4>
                        <span className="rounded-full px-2.5 py-1 text-[10px] font-semibold bg-surface-2 text-text">
                          {departmentMembers.length} members
                        </span>
                      </div>
                      <div className="space-y-2 max-h-56 overflow-y-auto">
                        {departmentMembers.map((employee) => {
                          const employeeTasks = departmentTasks.filter((task) => task.assignedToId === employee.id);
                          const hasConflict = allConflicts.some((conflict) => conflict.employeeId === employee.id);
                          return (
                            <button
                              key={employee.id}
                              type="button"
                              onClick={() => setSelectedMemberId(employee.id)}
                              aria-label={`View profile for ${employee.name}`}
                              className="group/member flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition hover:shadow-sm border-border bg-surface-2/60 hover:border-accent/30 hover:bg-accent-soft"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${employee.avatarColor} text-[10px] font-bold text-text`}>
                                  {employee.avatarInitials}
                                </span>
                                <span className="min-w-0">
                                  <span className="block truncate font-bold text-text">{employee.name}</span>
                                  <span className="block truncate text-[10px] text-muted">{employee.designation} · {employee.department}</span>
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {hasConflict && <StatusBadge label="Conflict" variant="danger" />}
                                <span className="hidden text-[10px] text-muted sm:inline">{employeeTasks.length} tasks</span>
                                <ArrowRight className="h-4 w-4 text-muted transition group-hover/member:translate-x-0.5 group-hover/member:text-primary" />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  </div>

                  <section className="rounded-2xl border p-4 shadow-sm border-border bg-card">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-info/15 text-info">
                          <CheckSquare className="h-4 w-4" />
                        </span>
                        <div>
                          <h4 className="font-bold text-text">What {department.name} is working on</h4>
                          <p className="mt-0.5 text-muted">{activeTasks.length} active · {completedDepartmentTasks.length} completed</p>
                        </div>
                      </div>
                      <StatusBadge label={`${departmentTasks.length} total tasks`} variant="info" />
                    </div>
                    {orderedTasks.length ? (
                      <div className="space-y-2">
                        {orderedTasks.map((task) => (
                          <div key={task.id} className="rounded-xl border bg-gradient-to-r p-3 transition hover:shadow-sm border-border from-surface-2/70 to-surface hover:border-info/30">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-bold text-text">{task.title}</p>
                                <p className="mt-0.5 line-clamp-2 text-[11px] text-text">{task.description}</p>
                                <p className="mt-1 flex flex-wrap items-center gap-x-1 text-[10px] text-muted">
                                  <span>{task.project} ·</span>
                                  {employees.some((employee) => employee.id === task.assignedToId) ? (
                                    <button
                                      type="button"
                                      onClick={() => setSelectedMemberId(task.assignedToId)}
                                      className="inline-flex items-center gap-0.5 font-bold text-primary hover:text-accent"
                                    >
                                      {task.assignedToName}
                                      <ArrowRight className="h-3 w-3" />
                                    </button>
                                  ) : (
                                    <span>{task.assignedToName}</span>
                                  )}
                                  <span>· Due {formatDate(task.dueDate)}</span>
                                </p>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                <StatusBadge label={task.status} variant={task.status === 'Approved' ? 'success' : 'info'} />
                                <StatusBadge label={task.priority} variant={task.priority === 'Critical' ? 'danger' : 'warning'} />
                              </div>
                            </div>
                            <div className="mt-2 flex items-center gap-2">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
                                <div className="h-full rounded-full bg-accent" style={{ width: `${task.progressPct}%` }} />
                              </div>
                              <span className="w-9 text-right text-[10px] text-muted">{task.progressPct}%</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-muted italic">No department tasks are currently assigned.</p>
                    )}
                  </section>

                </>
              );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
