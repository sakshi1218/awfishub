'use client';

import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  ArrowLeft,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock3,
  ClipboardCheck,
  GraduationCap,
  Search,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import DashboardTabs from '@/components/shared/DashboardTabs';
import { PageHeader } from '@/components/shared/PageHeader';
import {
  DEMO_TODAY,
  demoAssessmentEvaluationProgress,
  demoBatches,
  demoFaculty,
  demoStudents,
  demoTrainerSessions,
  demoTrainerWorkItems,
} from '@/lib/lms-demo-data';

type TrainerTab = 'Overview' | 'Workload' | 'Sessions' | 'Batches' | 'Performance';
type WorkloadFilter = 'All workloads' | 'Balanced' | 'Busy' | 'High';

const trainerTabs: TrainerTab[] = ['Overview', 'Workload', 'Sessions', 'Batches', 'Performance'];
const dashboardTabs = [
  { id: 'team', label: 'Overview', icon: Users },
  { id: 'trainer-team', label: 'Trainers', icon: Users },
  { id: 'sessions', label: "Today's Sessions", icon: CalendarDays },
  { id: 'batches', label: 'Batches', icon: BookOpen },
  { id: 'attention', label: 'Attention Required', icon: ClipboardCheck },
] as const;
const daysToMillis = 24 * 60 * 60 * 1000;

function formatDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
}

function getBatchMetrics(batchId: string) {
  const learners = demoStudents.filter(
    (student) => student.batchId === batchId && student.status !== 'Upcoming'
  );
  const average = (selector: (value: (typeof learners)[number]) => number) =>
    learners.length
      ? Math.round(learners.reduce((total, learner) => total + selector(learner), 0) / learners.length)
      : 0;
  const batch = demoBatches.find((item) => item.id === batchId);
  const attendance = average((learner) => learner.attendance);
  const progress = average((learner) => learner.progress);
  const evaluation = batch?.assessmentCompletion ?? 0;
  let health: 'On Track' | 'Needs Attention' | 'At Risk' = 'On Track';

  if (batch?.status === 'Active') {
    if (attendance < 75 || progress < 40 || evaluation < 40) health = 'At Risk';
    else if (attendance < 85 || progress < 60 || evaluation < 70) health = 'Needs Attention';
  }

  return { learners, attendance, progress, evaluation, health };
}

function getTrainerMetrics(facultyId: string) {
  const batches = demoBatches.filter((batch) => batch.facultyId === facultyId);
  const activeBatches = batches.filter((batch) => batch.status === 'Active');
  const students = demoStudents.filter(
    (student) =>
      batches.some((batch) => batch.id === student.batchId) &&
      student.status !== 'Completed'
  );
  const activeLearners = students.filter(
    (student) => student.status === 'Active' || student.status === 'At risk'
  );
  const sessions = demoTrainerSessions.filter((session) => session.facultyId === facultyId);
  const assignedSessions = sessions.filter(
    (session) => session.status !== 'Cancelled' && session.status !== 'Rescheduled'
  );
  const conductedSessions = sessions.filter((session) => session.status === 'Completed');
  const scheduledSessions = sessions.filter(
    (session) => session.status === 'Scheduled' || session.status === 'In Progress'
  );
  const work = demoTrainerWorkItems.filter((item) => item.facultyId === facultyId);
  const pendingWork = work.filter((item) => item.status !== 'Completed');
  const overdueWork = pendingWork.filter((item) => item.dueDate < DEMO_TODAY);
  const priorityPoints = pendingWork.reduce(
    (total, item) => total + (item.priority === 'High' ? 3 : item.priority === 'Medium' ? 2 : 1),
    0
  );
  const nextWeek = new Date(`${DEMO_TODAY}T00:00:00`).getTime() + 7 * daysToMillis;
  const scheduledNextWeek = sessions.filter((session) => {
    const date = new Date(`${session.sessionDate}T00:00:00`).getTime();
    return (
      date >= new Date(`${DEMO_TODAY}T00:00:00`).getTime() &&
      date <= nextWeek &&
      (session.status === 'Scheduled' || session.status === 'In Progress')
    );
  }).length;
  const workloadScore = Math.min(100, activeBatches.length * 20 + scheduledNextWeek * 10 + priorityPoints * 5);
  const workload =
    workloadScore >= 66 ? 'High' : workloadScore >= 36 ? 'Busy' : 'Balanced';
  const reportableSessions = conductedSessions;
  const reportsSubmitted = reportableSessions.filter((session) => session.reportSubmitted).length;
  const evaluations = demoAssessmentEvaluationProgress.find(
    (entry) => entry.trainer === demoFaculty.find((member) => member.id === facultyId)?.name
  );
  const averageProgress = activeLearners.length
    ? Math.round(activeLearners.reduce((total, student) => total + student.progress, 0) / activeLearners.length)
    : 0;

  return {
    batches,
    activeBatches,
    students,
    sessions,
    assignedSessions,
    conductedSessions,
    scheduledSessions,
    pendingWork,
    overdueWork,
    workloadScore,
    workload,
    trainingHours: conductedSessions.reduce((total, session) => total + session.durationHours, 0),
    reportRate: reportableSessions.length
      ? Math.round((reportsSubmitted / reportableSessions.length) * 100)
      : 100,
    evaluationRate: evaluations?.assigned
      ? Math.round((evaluations.evaluated / evaluations.assigned) * 100)
      : 0,
    averageProgress,
  };
}

function statusStyle(status: string) {
  if (status === 'Completed' || status === 'On Track') {
    return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300';
  }
  if (status === 'In Progress' || status === 'Needs Attention' || status === 'Rescheduled') {
    return 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300';
  }
  if (status === 'At Risk' || status === 'Cancelled') {
    return 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300';
  }
  return 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300';
}

function Badge({ children, tone }: { children: ReactNode; tone?: string }) {
  return (
    <span className={`inline-flex w-fit items-center rounded-full px-2.5 py-1 text-xs font-semibold ${tone ?? statusStyle(String(children))}`}>
      {children}
    </span>
  );
}

function Panel({
  title,
  subtitle,
  action,
  children,
  id,
  className = '',
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  id?: string;
  className?: string;
}) {
  return (
    <section id={id} className={`scroll-mt-6 rounded-2xl border border-[#ece9f4] bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 ${className}`}>
      <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-4 py-4 dark:border-slate-800 sm:flex-row sm:items-center sm:px-5">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{title}</h2>
          {subtitle && <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tone,
  href,
  onClick,
}: {
  label: string;
  value: number | string;
  detail: string;
  icon: LucideIcon;
  tone: 'violet' | 'blue' | 'emerald' | 'amber' | 'rose';
  href?: string;
  onClick?: () => void;
}) {
  const toneClass = {
    violet: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
    blue: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
    emerald: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
    amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
    rose: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  }[tone];

  const content = (
    <>
      <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${toneClass}`}>
        <Icon className="h-4 w-4" />
      </span>
      <p className="mt-4 text-2xl font-bold tracking-tight text-slate-950 dark:text-white">{value}</p>
      <p className="mt-1 text-xs font-semibold leading-4 text-slate-800 dark:text-slate-100">{label}</p>
      <p className="mt-1 text-[11px] leading-4 text-slate-500 dark:text-slate-400">{detail}</p>
    </>
  );
  const className = "group flex min-h-[120px] w-full flex-col rounded-2xl border border-[#e7e2ef] bg-white p-3.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-violet-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:border-slate-800 dark:bg-slate-900";

  if (onClick) return <button type="button" onClick={onClick} className={className}>{content}</button>;
  return <a href={href} className={className}>{content}</a>;
}

function MetricSummary({
  items,
}: {
  items: Array<{ label: string; value: number | string; icon: LucideIcon; tone: 'violet' | 'blue' | 'emerald' | 'amber' | 'rose'; onClick?: () => void }>;
}) {
  const tones = { violet: 'text-violet-600', blue: 'text-blue-600', emerald: 'text-emerald-600', amber: 'text-amber-600', rose: 'text-rose-600' };
  return (
    <section className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900" aria-label="Trainer overview summary">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:divide-x sm:divide-slate-200 dark:sm:divide-slate-800">
        {items.map(({ label, value, icon: Icon, tone, onClick }) => {
          const content = <><Icon className={`h-4 w-4 shrink-0 ${tones[tone]}`} aria-hidden="true" /><span className="text-xs text-slate-500 dark:text-slate-400">{label}</span><strong className="ml-auto text-lg text-slate-950 dark:text-white">{value}</strong></>;
          return <div key={label} className="sm:flex-1 sm:px-4 first:sm:pl-0 last:sm:pr-0">{onClick ? <button type="button" onClick={onClick} className="flex w-full items-center gap-2.5 rounded-lg px-1 py-1 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/60">{content}</button> : <div className="flex items-center gap-2.5 px-1 py-1">{content}</div>}</div>;
        })}
      </div>
    </section>
  );
}

function SessionRow({ session }: { session: (typeof demoTrainerSessions)[number] }) {
  const trainer = demoFaculty.find((member) => member.id === session.facultyId);
  const sessionNotHeld = session.status === 'Cancelled' || session.status === 'Rescheduled';
  const attendanceStatus = session.attendanceSubmitted
    ? 'submitted'
    : sessionNotHeld
      ? 'not required'
      : session.status === 'Scheduled'
        ? 'not due'
        : 'pending';
  const reportStatus = session.reportSubmitted
    ? 'submitted'
    : sessionNotHeld
      ? 'not required'
      : session.status === 'Completed'
        ? 'pending'
        : 'not due';
  const badgeTone = (value: string) =>
    value === 'submitted'
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
      : value === 'pending'
        ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
  return (
    <article className="grid gap-3 px-4 py-4 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] sm:items-center sm:px-5">
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-5 text-slate-900 dark:text-white">{session.title}</p>
        <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-400">{session.course}</p>
        <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-400">
          {session.batchId} · {trainer?.name ?? 'Trainer unassigned'}
        </p>
      </div>
      <div className="text-xs leading-5 text-slate-700 dark:text-slate-300">
        <p className="flex items-center gap-1"><Clock3 className="h-3.5 w-3.5 shrink-0" />{formatDate(session.sessionDate)} · {session.startTime}–{session.endTime}</p>
        <p className="mt-1">{session.location} · {session.mode}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        <Badge>{session.status}</Badge>
        <Badge tone={badgeTone(attendanceStatus)}>Attendance {attendanceStatus}</Badge>
        <Badge tone={badgeTone(reportStatus)}>Report {reportStatus}</Badge>
        {session.rescheduledTo && (
          <span className="w-full text-right text-xs text-amber-700 dark:text-amber-300">
            Rescheduled to {formatDate(session.rescheduledTo)}
          </span>
        )}
      </div>
    </article>
  );
}

function WorkItemRow({ item }: { item: (typeof demoTrainerWorkItems)[number] }) {
  const overdue = item.status !== 'Completed' && item.dueDate < DEMO_TODAY;
  return (
    <article className="flex flex-col justify-between gap-3 border-b border-slate-100 px-4 py-4 last:border-b-0 dark:border-slate-800 sm:flex-row sm:items-center sm:px-5">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-slate-900 dark:text-white">{item.title}</p>
        <p className="mt-1 text-[10px] text-slate-500">
          {item.category} · {item.batchId} · due {formatDate(item.dueDate)}
          {item.sessionDate && item.sessionTime && ` · session ${formatDate(item.sessionDate)} at ${item.sessionTime}`}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Badge tone={item.priority === 'High'
            ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
            : item.priority === 'Medium'
              ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}>
            {item.priority} priority
          </Badge>
          {overdue && <Badge tone="bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200">Overdue</Badge>}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Badge>{item.status}</Badge>
        <Link href={`/learning/batches/${item.batchId}`} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-violet-700 hover:border-violet-300 dark:border-slate-700 dark:text-violet-300">
          Batch <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
    </article>
  );
}

export default function TrainerDashboard() {
  const [selectedTrainerId, setSelectedTrainerId] = useState<string | null>(null);
  const [selectedTab, setSelectedTab] = useState<TrainerTab>('Overview');
  const [activeDashboardTab, setActiveDashboardTab] = useState('team');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All statuses');
  const [workloadFilter, setWorkloadFilter] = useState<WorkloadFilter>('All workloads');
  const todaySessions = demoTrainerSessions.filter((session) => session.sessionDate === DEMO_TODAY);
  const completedToday = todaySessions.filter((session) => session.status === 'Completed').length;
  const pendingReports = demoTrainerSessions.filter(
    (session) => session.status === 'Completed' && !session.reportSubmitted
  ).length;
  const pendingEvaluations = demoTrainerWorkItems.filter(
    (item) => item.category === 'Assessment review' && item.status !== 'Completed'
  ).length;
  const activeTrainers = demoFaculty.filter((trainer) => trainer.status === 'Assigned').length;
  const activeBatches = demoBatches.filter((batch) => batch.status === 'Active');
  const activeStudents = demoStudents.filter(
    (student) => student.status === 'Active' || student.status === 'At risk'
  );
  const batchMetrics = demoBatches.map((batch) => ({ batch, ...getBatchMetrics(batch.id) }));
  const batchesNeedingAttention = batchMetrics.filter(
    ({ batch, health }) => batch.status === 'Active' && health !== 'On Track'
  ).length;
  const averageAttendance = activeStudents.length
    ? Math.round(activeStudents.reduce((total, student) => total + student.attendance, 0) / activeStudents.length)
    : 0;
  const interventions = demoStudents.flatMap((student) => {
    if (student.status === 'Upcoming' || student.status === 'Completed') return [];
    const reasons = [
      ...(student.attendance < 80 ? ['Low attendance'] : []),
      ...(student.assessmentScore !== undefined && student.assessmentScore < 60
        ? ['Low assessment performance']
        : []),
      ...(student.progress < 50 ? ['Delayed course progress'] : []),
      ...(student.evaluationPending ? ['Missing evaluation'] : []),
    ];
    return reasons.length ? [{ student, reasons }] : [];
  });
  const filteredTrainers = useMemo(
    () =>
      demoFaculty.filter((trainer) => {
        const metrics = getTrainerMetrics(trainer.id);
        const searchMatches = `${trainer.name} ${trainer.designation} ${trainer.expertise}`
          .toLowerCase()
          .includes(search.toLowerCase());
        const statusMatches = statusFilter === 'All statuses' || trainer.status === statusFilter;
        const workloadMatches = workloadFilter === 'All workloads' || metrics.workload === workloadFilter;
        return searchMatches && statusMatches && workloadMatches;
      }),
    [search, statusFilter, workloadFilter]
  );
  const selectedTrainer = demoFaculty.find((trainer) => trainer.id === selectedTrainerId);
  const selectedMetrics = selectedTrainer ? getTrainerMetrics(selectedTrainer.id) : undefined;
  const selectedWork = demoTrainerWorkItems.filter((item) => item.facultyId === selectedTrainerId);
  const selectedSessions = demoTrainerSessions.filter((session) => session.facultyId === selectedTrainerId);
  const selectedBatches = demoBatches.filter((batch) => batch.facultyId === selectedTrainerId);

  return (
    <div className="-m-4 min-h-full space-y-6 bg-[#f8f7ff] p-4 sm:p-6 lg:-m-8 lg:p-8 dark:bg-slate-950">
      <PageHeader title="Trainer Workspace" subtitle="Training delivery, batch health, learner outcomes and trainer workload." icon={BookOpen} actions={<><Link href="/departments" className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:border-primary dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"><ArrowLeft className="h-4 w-4" /> Back</Link><Link href="/trainer/schedule" className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-3.5 py-2.5 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90"><CalendarDays className="h-4 w-4" /> View schedule</Link></>} />

      <DashboardTabs id="trainer-dashboard" ariaLabel="Trainer dashboard sections" tabs={dashboardTabs} value={activeDashboardTab} onChange={setActiveDashboardTab}>
      {activeDashboardTab === 'team' && <MetricSummary items={[{ label: 'Active trainers', value: activeTrainers, icon: Users, tone: 'violet' }, { label: 'Active batches', value: activeBatches.length, icon: BookOpen, tone: 'blue', onClick: () => setActiveDashboardTab('batches') }, { label: 'Learners', value: activeStudents.length, icon: GraduationCap, tone: 'emerald', onClick: () => setActiveDashboardTab('batches') }, { label: 'Today', value: todaySessions.length, icon: CalendarDays, tone: 'amber', onClick: () => setActiveDashboardTab('sessions') }, { label: 'Attendance', value: `${averageAttendance}%`, icon: CheckCircle2, tone: 'blue', onClick: () => setActiveDashboardTab('batches') }, { label: 'Pending reports', value: pendingReports, icon: ClipboardCheck, tone: 'rose', onClick: () => setActiveDashboardTab('sessions') }]} />}
      {activeDashboardTab === 'trainer-team' && <Panel
        title="Trainers"
        subtitle="Trainer assignments and weighted workload."
        id="trainer-team"
      >
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 dark:border-slate-800 sm:flex-row">
          <label className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search trainer, role or expertise" className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100 dark:border-slate-700 dark:bg-slate-950 dark:focus:ring-violet-950" />
          </label>
          <select aria-label="Filter trainers by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
            <option>All statuses</option><option>Assigned</option><option>Available</option>
          </select>
          <select aria-label="Filter trainers by workload" value={workloadFilter} onChange={(event) => setWorkloadFilter(event.target.value as WorkloadFilter)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
            <option>All workloads</option><option>Balanced</option><option>Busy</option><option>High</option>
          </select>
        </div>
        <div className="space-y-3 p-4 lg:hidden">
          {filteredTrainers.map((trainer) => {
            const metrics = getTrainerMetrics(trainer.id);
            return (
              <article key={trainer.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => { setSelectedTrainerId(trainer.id); setSelectedTab('Overview'); }}
                    className="min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                    aria-label={`Open ${trainer.name} details`}
                  >
                    <span className="block text-base font-bold text-slate-900 dark:text-white">{trainer.name}</span>
                    <span className="mt-1 block text-[13px] text-slate-600 dark:text-slate-400">{trainer.designation} · {trainer.expertise}</span>
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={metrics.workload === 'High' ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300' : metrics.workload === 'Busy' ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'}>
                      {metrics.workload} · {metrics.workloadScore}%
                    </Badge>
                    <Badge tone={trainer.status === 'Assigned' ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}>
                      {trainer.status}
                    </Badge>
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                    <dt className="text-xs text-slate-600 dark:text-slate-400">Active batches</dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">{metrics.activeBatches.length}</dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                    <dt className="text-xs text-slate-600 dark:text-slate-400">Sessions</dt>
                    <dd className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">{metrics.conductedSessions.length} conducted · {metrics.scheduledSessions.length} scheduled</dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                    <dt className="text-xs text-slate-600 dark:text-slate-400">Open work</dt>
                    <dd className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                      {metrics.pendingWork.length} pending
                      {metrics.overdueWork.length > 0 && <span className="ml-1 text-rose-700 dark:text-rose-300">· {metrics.overdueWork.length} overdue</span>}
                    </dd>
                  </div>
                </dl>
              </article>
            );
          })}
          {!filteredTrainers.length && <p className="rounded-xl bg-slate-50 px-4 py-8 text-center text-xs text-slate-500 dark:bg-slate-800/60">No trainers match these filters.</p>}
        </div>
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-slate-50 text-slate-600 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-semibold">Trainer</th>
                <th className="px-3 py-3 font-semibold">Active batches</th>
                <th className="px-3 py-3 font-semibold">Sessions</th>
                <th className="px-3 py-3 font-semibold">Open work</th>
                <th className="px-3 py-3 font-semibold">Workload</th>
                <th className="px-3 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredTrainers.map((trainer) => {
                const metrics = getTrainerMetrics(trainer.id);
                return (
                  <tr key={trainer.id} className="hover:bg-violet-50/50 dark:hover:bg-violet-950/20">
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => { setSelectedTrainerId(trainer.id); setSelectedTab('Overview'); }} className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500" aria-label={`Open ${trainer.name} details`}>
                        <span className="block text-sm font-bold text-slate-900 dark:text-white">{trainer.name}</span>
                        <span className="mt-1 block text-[13px] text-slate-600 dark:text-slate-400">{trainer.designation} · {trainer.expertise}</span>
                      </button>
                    </td>
                    <td className="px-3 py-3 text-slate-700 dark:text-slate-200">{metrics.activeBatches.length}</td>
                    <td className="px-3 py-3 text-slate-700 dark:text-slate-200">{metrics.conductedSessions.length} conducted · {metrics.scheduledSessions.length} scheduled</td>
                    <td className="px-3 py-3 text-slate-700 dark:text-slate-200">
                      {metrics.pendingWork.length} pending
                      {metrics.overdueWork.length > 0 && <span className="ml-1 font-semibold text-rose-700 dark:text-rose-300">· {metrics.overdueWork.length} overdue</span>}
                    </td>
                    <td className="px-3 py-3"><div className="flex items-center gap-2"><Badge tone={metrics.workload === 'High' ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300' : metrics.workload === 'Busy' ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'}>{metrics.workload}</Badge><span className="text-slate-500">{metrics.workloadScore}%</span></div></td>
                    <td className="px-3 py-3"><Badge tone={trainer.status === 'Assigned' ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}>{trainer.status}</Badge></td>
                  </tr>
                );
              })}
              {!filteredTrainers.length && <tr><td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">No trainers match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
        <details className="border-t border-slate-100 px-4 py-3 dark:border-slate-800">
          <summary className="cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">How workload is scored</summary>
          <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-400">Active batch: 20 points; sessions scheduled in 7 days: 10 points each; open work: 5 points per priority point. Score is capped at 100.</p>
        </details>
      </Panel>}
      {activeDashboardTab === 'team' && <Panel
        title="Trainer Team Sessions"
        subtitle="Today's training delivery at a glance."
        id="trainer-sessions-main"
        className="min-h-[320px]"
        action={<button type="button" onClick={() => setActiveDashboardTab('sessions')} className="text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300">View all sessions <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></button>}
      >
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {todaySessions.length ? todaySessions.map((session) => <SessionRow key={session.id} session={session} />) : <p className="p-10 text-center text-sm text-slate-500">No sessions scheduled today.</p>}
        </div>
      </Panel>}

      {activeDashboardTab === 'sessions' && <Panel title="Today's sessions" subtitle="Delivery status and follow-up are shown separately so scheduled sessions are not counted as completed." id="sessions">
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {todaySessions.map((session) => <SessionRow key={session.id} session={session} />)}
        </div>
      </Panel>}

      {activeDashboardTab === 'batches' && <Panel title="Batches overview" subtitle="Illustrative thresholds: On Track ≥85% attendance, ≥60% progress and ≥70% evaluation; At Risk if attendance <75%, progress <40% or evaluation <40%. Other active batches need attention." id="batches">
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {batchMetrics.map(({ batch, learners, attendance, progress, evaluation, health }) => {
            const trainer = demoFaculty.find((member) => member.id === batch.facultyId);
            return (
              <article key={batch.id} className="rounded-xl border border-slate-200 p-4 shadow-sm transition-shadow hover:shadow-md dark:border-slate-800">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><p className="text-sm font-bold uppercase tracking-wide text-violet-700 dark:text-violet-300">{batch.provider} · {batch.id}</p><h3 className="mt-1 text-base font-bold leading-5 text-slate-900 dark:text-white">{batch.course}</h3></div>
                  <Badge>{health}</Badge>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 text-sm text-slate-700 dark:text-slate-300">
                  <span>Trainer<strong className="mt-1 block text-sm font-semibold text-slate-900 dark:text-slate-200">{trainer?.name ?? 'Unassigned'}</strong></span>
                  <span>Batch status<strong className="mt-1 block text-sm font-semibold text-slate-900 dark:text-slate-200">{batch.status}</strong></span>
                  <span>Active students<strong className="mt-1 block text-sm font-semibold text-slate-900 dark:text-slate-200">{learners.length} / {batch.capacity}</strong></span>
                  <span>Attendance<strong className="mt-1 block text-sm font-semibold text-slate-900 dark:text-slate-200">{attendance}%</strong></span>
                  <span>Course progress<strong className="mt-1 block text-sm font-semibold text-slate-900 dark:text-slate-200">{progress}%</strong></span>
                  <span>Assessment completion<strong className="mt-1 block text-sm font-semibold text-slate-900 dark:text-slate-200">{evaluation}%</strong></span>
                  <span>Start date<strong className="mt-1 block text-sm font-semibold text-slate-900 dark:text-slate-200">{formatDate(batch.startDate)}</strong></span>
                  <span>Expected completion<strong className="mt-1 block text-sm font-semibold text-slate-900 dark:text-slate-200">{formatDate(batch.endDate)}</strong></span>
                </div>
                <Link href={`/learning/batches/${batch.id}`} className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300">Open batch <ArrowRight className="h-3.5 w-3.5" /></Link>
              </article>
            );
          })}
        </div>
      </Panel>}

      {activeDashboardTab === 'attention' && <Panel title="Learner intervention indicators" subtitle="Illustrative demo signals only—not actual learner records. Thresholds: attendance <80%, assessment score <60%, progress <50%, or evaluation pending." id="interventions">
        {interventions.length ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {interventions.map(({ student, reasons }) => (
              <div key={student.id} className="flex flex-col justify-between gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-5">
                <div><p className="text-xs font-semibold text-slate-900 dark:text-white">Demo learner · {student.id}</p><p className="mt-1 text-[10px] text-slate-500">{demoBatches.find((batch) => batch.id === student.batchId)?.name}</p></div>
                <div className="flex flex-wrap gap-2">{reasons.map((reason) => <Badge key={reason} tone="bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">{reason}</Badge>)}</div>
                <Link href={`/learning/batches/${student.batchId}`} className="inline-flex items-center gap-1 text-[10px] font-semibold text-violet-700 dark:text-violet-300">Review batch <ArrowRight className="h-3 w-3" /></Link>
              </div>
            ))}
          </div>
        ) : <p className="p-5 text-xs text-slate-500">No illustrative intervention indicators.</p>}
      </Panel>}
      </DashboardTabs>

      {selectedTrainer && selectedMetrics && (
        <div className="fixed inset-0 z-[70] bg-slate-950/50 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedTrainerId(null); }}>
          <aside role="dialog" aria-modal="true" aria-labelledby="trainer-details-title" className="ml-auto flex h-full w-full max-w-3xl flex-col overflow-hidden border-l border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 dark:border-slate-800 sm:px-6">
              <div><p className="text-[10px] font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">Trainer profile</p><h2 id="trainer-details-title" className="mt-1 text-base font-bold text-slate-900 dark:text-white">{selectedTrainer.name}</h2><p className="mt-1 text-xs text-slate-500">{selectedTrainer.designation} · {selectedTrainer.expertise}</p></div>
              <button type="button" aria-label="Close trainer details" onClick={() => setSelectedTrainerId(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-4 w-4" /></button>
            </header>
            <div className="flex gap-1 overflow-x-auto border-b border-slate-100 px-4 dark:border-slate-800 sm:px-6" role="tablist" aria-label="Trainer details">
              {trainerTabs.map((tab) => <button key={tab} type="button" role="tab" aria-selected={selectedTab === tab} onClick={() => setSelectedTab(tab)} className={`shrink-0 border-b-2 px-3 py-3 text-[11px] font-semibold ${selectedTab === tab ? 'border-violet-600 text-violet-700 dark:text-violet-300' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>{tab}</button>)}
            </div>
            <div className="flex-1 overflow-y-auto">
              {selectedTab === 'Overview' && <div className="space-y-4 p-4 sm:p-6">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl bg-violet-50 p-3 dark:bg-violet-950/30"><p className="text-[10px] text-slate-500">Active batches</p><p className="mt-1 text-lg font-bold">{selectedMetrics.activeBatches.length}</p></div>
                  <div className="rounded-xl bg-blue-50 p-3 dark:bg-blue-950/30"><p className="text-[10px] text-slate-500">Assigned students</p><p className="mt-1 text-lg font-bold">{selectedMetrics.students.length}</p></div>
                  <div className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/30"><p className="text-[10px] text-slate-500">Sessions conducted</p><p className="mt-1 text-lg font-bold">{selectedMetrics.conductedSessions.length}</p></div>
                  <div className="rounded-xl bg-amber-50 p-3 dark:bg-amber-950/30"><p className="text-[10px] text-slate-500">Workload</p><p className="mt-1 text-lg font-bold">{selectedMetrics.workloadScore}%</p></div>
                </div>
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"><div className="flex items-center justify-between"><h3 className="text-xs font-bold">Current work</h3><span className="text-[10px] text-slate-500">{selectedMetrics.pendingWork.length} open · {selectedMetrics.overdueWork.length} overdue</span></div><div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">{selectedWork.slice(0, 3).map((item) => <WorkItemRow key={item.id} item={item} />)}</div>{selectedWork.length > 3 && <button type="button" onClick={() => setSelectedTab('Workload')} className="mt-3 text-[10px] font-semibold text-violet-700 dark:text-violet-300">View all work</button>}</div>
                <div><h3 className="mb-2 text-xs font-bold">Assigned batches</h3>{selectedBatches.length ? selectedBatches.map((batch) => <Link key={batch.id} href={`/learning/batches/${batch.id}`} className="mb-2 flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs hover:border-violet-300 dark:border-slate-800"><span>{batch.id} · {batch.course}</span><ArrowRight className="h-4 w-4 text-violet-600" /></Link>) : <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-500 dark:bg-slate-800">No batch currently assigned.</p>}</div>
              </div>}
              {selectedTab === 'Workload' && <div className="p-4 sm:p-6">
                <div className="mb-4 rounded-xl bg-violet-50 p-4 dark:bg-violet-950/30"><div className="flex items-center justify-between text-xs"><span>Weighted workload</span><strong>{selectedMetrics.workload} · {selectedMetrics.workloadScore}%</strong></div><div className="mt-2 h-2 rounded-full bg-white dark:bg-slate-800"><div className="h-full rounded-full bg-violet-600" style={{ width: `${selectedMetrics.workloadScore}%` }} /></div><p className="mt-2 text-[10px] text-slate-500">Combines active batches, scheduled sessions and priority-weighted open work.</p></div>
                <div className="mb-4 grid grid-cols-3 gap-2 text-center"><div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"><p className="text-[10px] text-slate-500">Pending</p><strong className="text-lg">{selectedMetrics.pendingWork.length}</strong></div><div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"><p className="text-[10px] text-slate-500">Overdue</p><strong className="text-lg text-rose-600">{selectedMetrics.overdueWork.length}</strong></div><div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"><p className="text-[10px] text-slate-500">Active batches</p><strong className="text-lg">{selectedMetrics.activeBatches.length}</strong></div></div>
                <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">{selectedWork.length ? selectedWork.map((item) => <WorkItemRow key={item.id} item={item} />) : <p className="p-6 text-center text-xs text-slate-500">No work items assigned.</p>}</div>
              </div>}
              {selectedTab === 'Sessions' && <div className="divide-y divide-slate-100 dark:divide-slate-800">{selectedSessions.length ? selectedSessions.map((session) => <SessionRow key={session.id} session={session} />) : <p className="p-6 text-center text-xs text-slate-500">No sessions assigned.</p>}</div>}
              {selectedTab === 'Batches' && <div className="space-y-3 p-4 sm:p-6">{selectedBatches.length ? selectedBatches.map((batch) => { const metrics = getBatchMetrics(batch.id); return <article key={batch.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"><div className="flex justify-between gap-3"><h3 className="text-xs font-bold">{batch.id} · {batch.course}</h3><Badge>{metrics.health}</Badge></div><p className="mt-2 text-[10px] text-slate-500">{metrics.learners.length} active students · {metrics.attendance}% attendance · {metrics.progress}% progress</p><Link href={`/learning/batches/${batch.id}`} className="mt-3 inline-flex items-center gap-1 text-[10px] font-semibold text-violet-700 dark:text-violet-300">Open batch <ArrowRight className="h-3 w-3" /></Link></article>; }) : <p className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-500 dark:bg-slate-800">No batches assigned.</p>}</div>}
              {selectedTab === 'Performance' && <div className="space-y-4 p-4 sm:p-6">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><p className="text-[10px] text-slate-500">Assigned vs conducted</p><strong className="mt-1 block text-lg">{selectedMetrics.assignedSessions.length} / {selectedMetrics.conductedSessions.length}</strong></div><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><p className="text-[10px] text-slate-500">Completion rate</p><strong className="mt-1 block text-lg">{selectedMetrics.assignedSessions.length ? Math.round(selectedMetrics.conductedSessions.length / selectedMetrics.assignedSessions.length * 100) : 0}%</strong></div><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><p className="text-[10px] text-slate-500">Training hours</p><strong className="mt-1 block text-lg">{selectedMetrics.trainingHours}</strong></div><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><p className="text-[10px] text-slate-500">Reports submitted</p><strong className="mt-1 block text-lg">{selectedMetrics.reportRate}%</strong></div><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><p className="text-[10px] text-slate-500">Evaluations completed</p><strong className="mt-1 block text-lg">{selectedMetrics.evaluationRate}%</strong></div><div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><p className="text-[10px] text-slate-500">Student progress</p><strong className="mt-1 block text-lg">{selectedMetrics.averageProgress}%</strong></div></div>
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"><p className="text-xs font-semibold">Completion context</p><p className="mt-2 text-[10px] leading-5 text-slate-500">Session completion uses conducted sessions divided by non-cancelled and non-rescheduled assignments. Training hours count completed sessions only. All displayed values are demo estimates.</p></div>
              </div>}
            </div>
            <footer className="border-t border-slate-100 px-5 py-3 dark:border-slate-800 sm:px-6"><p className="text-[10px] text-slate-500">Illustrative profile and metrics · no live trainer records</p></footer>
          </aside>
        </div>
      )}
    </div>
  );
}
