'use client';

import { FormEvent, ReactNode, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  CheckSquare,
  Clock3,
  FileText,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Mail,
  Megaphone,
  MessageCircle,
  Pause,
  Play,
  Plus,
  Search,
  Send,
  Settings,
  Sparkles,
  StopCircle,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { MOCK_EMPLOYEE_ANNOUNCEMENTS, MOCK_EMPLOYEE_COURSE_PROGRESS, MOCK_EMPLOYEE_MEETINGS } from '@/data/mock/employeeWorkspace';
import { canEmployeeViewDocument } from '@/lib/employeeAccess';
import {
  getLocalCheckInTime,
  getLocalDateKey,
  getWorkingDuration,
  OFFICE_ATTENDANCE_CHANGED_EVENT,
  OfficeAttendanceRecord,
  readOfficeAttendanceRecords,
  setEmployeeCheckedOut,
  setEmployeePresent,
} from '@/lib/attendance';
import {
  getPaidLeaveStatus,
  getLeaveRequestDays,
  LEAVE_REQUESTS_CHANGED_EVENT,
  LeaveRequest,
  readLeaveRequests,
  writeLeaveRequests,
} from '@/lib/leave';
import type { TaskItem } from '@/types';

type RouteKey =
  | 'dashboard'
  | 'my-tasks'
  | 'attendance'
  | 'leave'
  | 'my-projects'
  | 'meetings'
  | 'documents'
  | 'my-learning'
  | 'announcements'
  | 'my-profile'
  | 'settings'
  | 'help';

const employeeNavigation = [
  { key: 'dashboard', label: 'Overview', href: '/dashboard', icon: LayoutDashboard },
  { key: 'my-tasks', label: 'My Tasks', href: '/my-tasks', icon: CheckSquare },
  { key: 'attendance', label: 'Attendance', href: '/attendance', icon: Clock3 },
  { key: 'leave', label: 'Leave Management', href: '/leave', icon: CalendarDays },
  { key: 'my-projects', label: 'My Projects', href: '/my-projects', icon: BriefcaseBusiness },
  { key: 'meetings', label: 'Meetings', href: '/meetings', icon: CalendarDays },
  { key: 'documents', label: 'Documents', href: '/documents', icon: FileText },
  { key: 'my-learning', label: 'Learning & Development', href: '/my-learning', icon: BookOpen },
  { key: 'announcements', label: 'Announcements', href: '/announcements', icon: Megaphone },
  { key: 'my-profile', label: 'My Profile', href: '/my-profile', icon: UserRound },
] as const;

const routeTitles: Record<RouteKey, { title: string; subtitle: string }> = {
  dashboard: { title: 'Overview', subtitle: "Here's your work overview for today." },
  'my-tasks': { title: 'My Tasks', subtitle: 'Manage your assigned work and track your progress.' },
  attendance: { title: 'Attendance', subtitle: 'Your check-ins, work hours, and attendance history.' },
  leave: { title: 'Leave Management', subtitle: 'Review your balance and manage leave requests.' },
  'my-projects': { title: 'My Projects', subtitle: 'Projects connected to your assigned work.' },
  meetings: { title: 'Meetings', subtitle: 'Your upcoming team meetings and reviews.' },
  documents: { title: 'Documents', subtitle: 'Workplace documents available to you.' },
  'my-learning': { title: 'Learning & Development', subtitle: 'Continue your learning and follow course progress.' },
  announcements: { title: 'Announcements', subtitle: 'Company news and updates for your workplace.' },
  'my-profile': { title: 'My Profile', subtitle: 'Your employee and contact information.' },
  settings: { title: 'Settings', subtitle: 'Choose how your employee workspace behaves.' },
  help: { title: 'Help', subtitle: 'Answers and shortcuts for your workspace.' },
};
const taskFilters = ['All', 'To Do', 'In Progress', 'Completed'] as const;
type TaskFilter = (typeof taskFilters)[number];

function routeFromPath(pathname: string): RouteKey {
  if (pathname === '/' || pathname === '/dashboard') return 'dashboard';
  const found = employeeNavigation.find((item) => item.href === pathname);
  if (found) return found.key;
  return pathname === '/settings' ? 'settings' : pathname === '/help' ? 'help' : 'dashboard';
}

function formatShortDate(value?: string) {
  if (!value) return '—';
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function taskStatusClass(status: string) {
  if (status === 'Approved' || status === 'Completed') return 'cx-pill';
  if (status === 'In Progress' || status === 'Submitted') return 'cx-pill cx-pill-progress';
  return 'cx-pill cx-pill-pending';
}

function progressFor(tasks: TaskItem[]) {
  return tasks.length
    ? Math.round(tasks.reduce((total, task) => total + task.progressPct, 0) / tasks.length)
    : 0;
}

function countArc(percent: number) {
  const value = Math.min(100, Math.max(0, percent));
  return `${value} ${100 - value}`;
}

export default function CodexrEmployeeWorkspace() {
  const pathname = usePathname();
  const router = useRouter();
  const {
    currentEmployee,
    employees,
    tasks,
    counselingSessions,
    telecallerRecords,
    technicalBugs,
    batches,
    students,
    documents,
    courses,
    notifications,
    addTask,
    updateTaskStatus,
    updateEmployee,
  } = useApp();
  const isTrainerEmployee = currentEmployee.department === 'Trainer';
  const isCounselorEmployee = currentEmployee.department === 'Counselor';
  const isTelecallerEmployee = currentEmployee.department === 'TeleCaller';
  const isTechnicalEmployee = currentEmployee.department === 'Technical Team';
  const isInternEmployee = currentEmployee.role === 'INTERN' && currentEmployee.department === 'Interns';
  const route = routeFromPath(pathname);
  const page = routeTitles[route];
  const today = getLocalDateKey();
  const now = new Date();
  const assignedTasks = useMemo(
    () => tasks.filter((task) => task.assignedToId === currentEmployee.id),
    [tasks, currentEmployee.id]
  );
  const pendingTasks = assignedTasks.filter((task) => task.status !== 'Approved');
  const completedTasks = assignedTasks.filter((task) => task.status === 'Approved');
  const overdueTasks = pendingTasks.filter((task) => task.dueDate < today);
  const dueTodayTasks = pendingTasks.filter((task) => task.dueDate === today);
  const projects = useMemo(() => {
    const groups = new Map<string, TaskItem[]>();
    assignedTasks.forEach((task) => {
      const name = task.project || 'Unassigned';
      groups.set(name, [...(groups.get(name) ?? []), task]);
    });
    return Array.from(groups.entries()).map(([name, projectTasks]) => ({
      name,
      tasks: projectTasks,
      progress: progressFor(projectTasks),
      completed: projectTasks.every((task) => task.status === 'Approved'),
      nextDueDate: projectTasks.map((task) => task.dueDate).sort()[0],
    })).sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
  }, [assignedTasks]);
  const trainerBatches = currentEmployee.department === 'Trainer'
    ? batches.filter((batch) => batch.assignedFacultyId === currentEmployee.id)
    : [];
  const trainerBatchIds = new Set(trainerBatches.map((batch) => batch.id));
  const trainerStudents = students.filter((student) => trainerBatchIds.has(student.batchId));
  const atRiskTrainerStudents = trainerStudents.filter(
    (student) => student.status === 'At Risk' || student.attendancePct < 75
  );
  const trainerAverageAttendance = trainerBatches.length
    ? Math.round(
        trainerBatches.reduce((total, batch) => total + batch.attendanceAvgPct, 0) /
          trainerBatches.length
      )
    : 0;
  const counselorSessions = isCounselorEmployee
    ? counselingSessions.filter((session) => session.counselorName === currentEmployee.name)
    : [];
  const counselorFollowUps = counselorSessions
    .filter((session) => session.outcome === 'Follow-up Needed')
    .sort((a, b) => a.followUpDate.localeCompare(b.followUpDate));
  const counselorFollowUpsDue = counselorFollowUps.filter((session) => session.followUpDate <= today);
  const counselorEnrolled = counselorSessions.filter((session) => session.outcome === 'Enrolled').length;
  const counselorConsidering = counselorSessions.filter((session) => session.outcome === 'Considering').length;
  const telecallerCalls = isTelecallerEmployee
    ? telecallerRecords.filter((record) => record.assignedTelecallerId === currentEmployee.id)
    : [];
  const telecallerOpenProspects = telecallerCalls.filter((record) => record.conversionStatus === 'Open');
  const telecallerConverted = telecallerCalls.filter((record) => record.conversionStatus === 'Converted');
  const telecallerFollowUps = telecallerOpenProspects
    .filter((record) => record.followUpDate <= today)
    .sort((a, b) => a.followUpDate.localeCompare(b.followUpDate));
  const telecallerScheduledCounseling = telecallerCalls.filter(
    (record) => record.counselingStatus === 'Scheduled'
  );
  const employeeBugs = isTechnicalEmployee
    ? technicalBugs.filter((bug) => bug.assignedDeveloper === currentEmployee.name)
    : [];
  const activeEmployeeBugs = employeeBugs.filter((bug) => bug.status !== 'Resolved');
  const overdueTechnicalWork = overdueTasks.length +
    activeEmployeeBugs.filter((bug) => bug.deadline < today).length;
  const nextTechnicalBug = activeEmployeeBugs
    .slice()
    .sort((a, b) => a.deadline.localeCompare(b.deadline))[0];
  const internshipMentor = employees.find((employee) => employee.id === currentEmployee.reportingManagerId);
  const internshipChecklist = currentEmployee.offboardingChecklist
    ? [
        { label: 'Assets returned', done: currentEmployee.offboardingChecklist.assetsReturned },
        { label: 'Knowledge handover', done: currentEmployee.offboardingChecklist.knowledgeHandoverDone },
        { label: 'Credentials revoked', done: currentEmployee.offboardingChecklist.credentialsRevoked },
        { label: 'Exit interview', done: currentEmployee.offboardingChecklist.exitInterviewCompleted },
        { label: 'Financial settlement', done: currentEmployee.offboardingChecklist.financialSettlementDone },
      ]
    : [];
  const completedInternshipSteps = internshipChecklist.filter((item) => item.done).length;
  const activeProjects = projects.filter((project) => !project.completed);
  const finishedProjects = projects.filter((project) => project.completed);
  const nextMeeting = MOCK_EMPLOYEE_MEETINGS
    .filter((meeting) => meeting.attendeeIds.includes(currentEmployee.id) && new Date(meeting.startsAt).getTime() >= now.getTime())
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  const teamMembers = employees
    .filter((employee) => employee.id !== currentEmployee.id && employee.department === currentEmployee.department && employee.team === currentEmployee.team)
    .slice(0, 4);
  const visibleDocuments = documents.filter((document) => canEmployeeViewDocument(currentEmployee, document));

  const [attendanceRecords, setAttendanceRecords] = useState<OfficeAttendanceRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [storageError, setStorageError] = useState('');
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('All');
  const [taskSearch, setTaskSearch] = useState('');
  const [globalSearch, setGlobalSearch] = useState('');
  const [popover, setPopover] = useState<'notifications' | 'messages' | 'profile' | null>(null);
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [activeKpi, setActiveKpi] = useState('attendance');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [trackerSeconds, setTrackerSeconds] = useState(0);
  const [trackerRunning, setTrackerRunning] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatText, setChatText] = useState('');
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskProject, setNewTaskProject] = useState('');
  const [newTaskDueDate, setNewTaskDueDate] = useState('');
  const [chatMessages, setChatMessages] = useState<string[]>([
    `Hi ${currentEmployee.name.split(' ')[0]}! I’m Mint, your demo workplace assistant.`,
  ]);
  const [leaveType, setLeaveType] = useState<'Paid Leave' | 'Unpaid Leave'>('Paid Leave');
  const [leaveStart, setLeaveStart] = useState('');
  const [leaveEnd, setLeaveEnd] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [profileEmail, setProfileEmail] = useState(currentEmployee.email);
  const [profilePhone, setProfilePhone] = useState(currentEmployee.phone);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const refreshStorage = () => {
      try {
        setAttendanceRecords(readOfficeAttendanceRecords());
        setLeaveRequests(readLeaveRequests());
        setStorageError('');
      } catch {
        setStorageError('Some saved attendance or leave data could not be read from this browser.');
      }
    };
    refreshStorage();
    window.addEventListener(OFFICE_ATTENDANCE_CHANGED_EVENT, refreshStorage);
    window.addEventListener(LEAVE_REQUESTS_CHANGED_EVENT, refreshStorage);
    window.addEventListener('storage', refreshStorage);
    return () => {
      window.removeEventListener(OFFICE_ATTENDANCE_CHANGED_EVENT, refreshStorage);
      window.removeEventListener(LEAVE_REQUESTS_CHANGED_EVENT, refreshStorage);
      window.removeEventListener('storage', refreshStorage);
    };
  }, []);

  useEffect(() => {
    if (!trackerRunning) return;
    const timer = window.setInterval(() => setTrackerSeconds((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(timer);
  }, [trackerRunning]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target;
      const typing = target instanceof HTMLElement
        && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if (event.key === '/' && !typing) {
        event.preventDefault();
        setChatOpen(true);
      }
      if (event.key === 'Escape') {
        setChatOpen(false);
        setPopover(null);
        setSelectedProject(null);
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('.cx-search input')?.focus();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  const employeeAttendance = attendanceRecords.filter((record) => record.employeeId === currentEmployee.id);
  const todayAttendance = employeeAttendance.find((record) => record.date === today);
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const weekDays = Array.from({ length: 5 }, (_, index) => {
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + index);
    const key = getLocalDateKey(date);
    return {
      key,
      label: date.toLocaleDateString('en-IN', { weekday: 'short' }),
      percent: employeeAttendance.some((record) => record.date === key) ? 100 : key > today ? 38 : 18,
      future: key > today,
      present: employeeAttendance.some((record) => record.date === key),
    };
  });
  const weeklyAttendance = weekDays.filter((day) => day.present).length;
  const leaveForEmployee = leaveRequests.filter((request) => request.employeeId === currentEmployee.id);
  const pendingLeave = leaveForEmployee.filter((request) => request.status === 'Pending');
  const leaveBalance = getPaidLeaveStatus(currentEmployee.joiningDate, currentEmployee.id, leaveRequests);
  const relevantNotifications = notifications
    .filter((notification) => !notification.userId || notification.userId === currentEmployee.id)
    .filter((notification) => notification.category !== 'Finance')
    .slice(0, 5);
  const unreadNotifications = relevantNotifications.filter((notification) => !notification.isRead).length;
  const filteredTasks = assignedTasks.filter((task) => {
    const matchesTab =
      taskFilter === 'All' ||
      (taskFilter === 'To Do' && (task.status === 'Assigned' || task.status === 'Returned')) ||
      (taskFilter === 'In Progress' && task.status === 'In Progress') ||
      (taskFilter === 'Completed' && task.status === 'Approved');
    const searchable = `${task.title} ${task.project} ${task.assignedByName}`.toLowerCase();
    return matchesTab && searchable.includes(taskSearch.trim().toLowerCase());
  });
  const searchResults = globalSearch.trim()
    ? [
        ...assignedTasks.filter((task) => `${task.title} ${task.project}`.toLowerCase().includes(globalSearch.toLowerCase())).slice(0, 4).map((task) => ({ label: task.title, detail: task.project, href: '/my-tasks' })),
        ...projects.filter((project) => project.name.toLowerCase().includes(globalSearch.toLowerCase())).slice(0, 3).map((project) => ({ label: project.name, detail: 'Project', href: '/my-projects' })),
      ]
    : [];
  const greeting = now.getHours() < 12 ? 'Good Morning' : now.getHours() < 17 ? 'Good Afternoon' : 'Good Evening';
  const minutes = Math.floor(trackerSeconds / 60);
  const timeText = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:${String(trackerSeconds % 60).padStart(2, '0')}`;

  const checkIn = () => {
    try {
      setEmployeePresent({ id: currentEmployee.id, name: currentEmployee.name }, true);
      setNotice('Checked in successfully.');
    } catch {
      setStorageError('Check-in could not be saved in this browser.');
    }
  };
  const checkOut = () => {
    try {
      setEmployeeCheckedOut(currentEmployee.id);
      setNotice('Checked out successfully.');
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : 'Check-out could not be saved.');
    }
  };
  const submitLeave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!leaveStart || !leaveEnd || leaveEnd < leaveStart || !leaveReason.trim()) {
      setStorageError('Enter a valid date range and a reason before submitting.');
      return;
    }
    const nextRequest: LeaveRequest = {
      id: `LEAVE-${Date.now()}`,
      employeeId: currentEmployee.id,
      employeeName: currentEmployee.name,
      leaveType,
      startDate: leaveStart,
      endDate: leaveEnd,
      portion: null,
      reason: leaveReason.trim(),
      status: 'Pending',
      submittedAt: new Date().toISOString(),
    };
    try {
      const nextRequests = [...readLeaveRequests(), nextRequest];
      writeLeaveRequests(nextRequests);
      setLeaveRequests(nextRequests);
      setLeaveReason('');
      setNotice('Leave request submitted.');
      setStorageError('');
    } catch {
      setStorageError('Leave request could not be saved in this browser.');
    }
  };
  const submitProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    updateEmployee(currentEmployee.id, { email: profileEmail.trim(), phone: profilePhone.trim() });
    setNotice('Profile changes saved for this demo session.');
  };
  const submitTask = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const taskTitle = newTaskTitle.trim();
    if (!taskTitle || !newTaskDueDate) return;
    addTask({
      title: taskTitle,
      description: '',
      assignedById: currentEmployee.id,
      assignedByName: currentEmployee.name,
      assignedToId: currentEmployee.id,
      assignedToName: currentEmployee.name,
      department: currentEmployee.department,
      team: currentEmployee.team,
      project: newTaskProject.trim() || 'Personal Tasks',
      category: 'Project-Based',
      visibility: 'Personal',
      priority: 'Medium',
      directorPriority: 'Priority 3',
      startDate: today,
      dueDate: newTaskDueDate,
      status: 'Assigned',
      progressPct: 0,
      attachments: [],
    });
    setTaskModalOpen(false);
    setNewTaskTitle('');
    setNewTaskProject('');
    setNewTaskDueDate('');
    setNotice('Task created in your employee workspace.');
  };
  const sendMintMessage = (message: string) => {
    const question = message.trim();
    if (!question) return;
    const query = question.toLowerCase();
    const answer = query.includes('leave')
      ? `You have ${leaveBalance.remainingDays} paid leave days available and ${pendingLeave.length} pending request${pendingLeave.length === 1 ? '' : 's'}.`
      : query.includes('meeting')
      ? nextMeeting ? `Your next meeting is ${nextMeeting.title} at ${nextMeeting.time}.` : 'You have no upcoming meetings.'
      : query.includes('attendance')
      ? `You have ${weeklyAttendance} attendance day${weeklyAttendance === 1 ? '' : 's'} recorded this week.`
      : query.includes('today') || query.includes('due')
      ? dueTodayTasks.length ? `Due today: ${dueTodayTasks.map((task) => task.title).join('; ')}.` : 'You have no pending tasks due today.'
      : `You have ${pendingTasks.length} pending tasks and ${overdueTasks.length} overdue.`;
    setChatMessages((messages) => [...messages, `You: ${question}`, answer]);
    setChatText('');
  };

  const cxHeader = (title: string, subtitle: string, actions?: ReactNode) => (
    <div className="cx-head">
      <div><h1>{title}</h1><p>{subtitle}</p></div>
      {actions && <div className="cx-actions">{actions}</div>}
    </div>
  );

  const projectModal = selectedProject && projects.find((project) => project.name === selectedProject);

  const dashboardContent = (
    <>
      {cxHeader(`${greeting}, ${currentEmployee.name.split(' ')[0]}`, "Here's your work overview for today.", (
        <button className="cx-btn" type="button" onClick={() => setTaskModalOpen(true)}><Plus /> New Task</button>
      ))}
      <div className="cx-dashboard-grid">
        {[
          { key: 'attendance', label: 'Attendance', value: `${weeklyAttendance}/5`, foot: `${Math.round(weeklyAttendance / 5 * 100)}% this week`, href: '/attendance' },
          { key: 'tasks', label: 'Pending Tasks', value: String(pendingTasks.length), foot: `${overdueTasks.length} overdue · ${dueTodayTasks.length} due today`, href: '/my-tasks' },
          { key: 'leave', label: 'Leave Balance', value: `${leaveBalance.remainingDays}`, foot: `${leaveBalance.approvedPaidDays} used · ${pendingLeave.length} pending`, href: '/leave' },
          { key: 'projects', label: 'Projects', value: String(projects.length), foot: `${activeProjects.length} active · ${finishedProjects.length} completed`, href: '/my-projects' },
        ].map((item) => (
          <Link
            href={item.href}
            key={item.key}
            className={`cx-card cx-kpi ${activeKpi === item.key ? 'cx-kpi-active' : ''}`}
            onMouseEnter={() => setActiveKpi(item.key)}
            onFocus={() => setActiveKpi(item.key)}
            onClick={() => setActiveKpi(item.key)}
          >
            <div className="cx-kpi-head">{item.label}<span className="cx-kpi-arrow"><ArrowUpRight /></span></div>
            <div className="cx-kpi-number">{item.value}</div>
            <div className="cx-kpi-foot">{item.foot}</div>
          </Link>
        ))}

        <section className="cx-card cx-analytics">
          <h2 className="cx-card-title">My Work Analytics</h2>
          <div className="cx-bars" aria-label="Task status chart">
            {[
              { label: 'To Do', count: assignedTasks.filter((task) => task.status === 'Assigned').length, style: 'cx-bar-hatch' },
              { label: 'Progress', count: assignedTasks.filter((task) => task.status === 'In Progress').length, style: 'cx-bar-green' },
              { label: 'Review', count: assignedTasks.filter((task) => task.status === 'Submitted').length, style: 'cx-bar-light' },
              { label: 'Done', count: completedTasks.length, style: 'cx-bar-dark' },
              { label: 'Overdue', count: overdueTasks.length, style: 'cx-bar-hatch' },
            ].map((bar, index, list) => (
              <div className="cx-bar-wrap" key={bar.label} title={`${bar.label}: ${bar.count}`}>
                <div className={`cx-bar ${bar.style}`} style={{ height: `${Math.max(8, (bar.count / Math.max(1, ...list.map((item) => item.count))) * 82)}%`, animationDelay: `${index * 70}ms` }} />
                <span className="cx-bar-label">{bar.label}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="cx-card cx-reminder">
          <h2 className="cx-card-title">Reminders</h2>
          {nextMeeting ? (
            <>
              <h3 className="cx-reminder-title">{nextMeeting.title}</h3>
              <p className="cx-muted">Time: {nextMeeting.time}</p>
              <p className="cx-muted">Organizer: {nextMeeting.organizer}</p>
              <Link className="cx-btn" href="/meetings"><CalendarDays /> View Meeting</Link>
            </>
          ) : (
            <>
              <h3 className="cx-reminder-title">No upcoming meetings</h3>
              <p className="cx-muted">Your schedule is clear for now.</p>
              <Link className="cx-btn cx-btn-outline" href="/meetings">Open Calendar</Link>
            </>
          )}
        </section>

        <div className="cx-right-stack">
          <section className="cx-card">
            <h2 className="cx-card-title">My Projects<Link href="/my-projects" className="cx-btn cx-btn-outline cx-btn-small"><Plus /> View</Link></h2>
            {projects.slice(0, 5).map((project) => (
              <button type="button" className="cx-row-link" key={project.name} onClick={() => setSelectedProject(project.name)}>
                <span className="cx-project-mark">{project.name.charAt(0)}</span>
                <span><b>{project.name}</b><small>Due {formatShortDate(project.nextDueDate)}</small></span>
              </button>
            ))}
            {!projects.length && <div className="cx-empty">Assigned projects will appear here.</div>}
          </section>
          <section className="cx-tracker">
            <h3>Time Tracker</h3>
            <time>{timeText}</time>
            <div className="cx-tracker-actions">
              <button type="button" onClick={() => setTrackerRunning((running) => !running)} aria-label={trackerRunning ? 'Pause time tracker' : 'Start time tracker'}>
                {trackerRunning ? <Pause /> : <Play />}
              </button>
              <button type="button" className="stop" onClick={() => { setTrackerRunning(false); setTrackerSeconds(0); }} aria-label="Stop and reset time tracker"><StopCircle /></button>
            </div>
          </section>
        </div>

        <section className="cx-card cx-team-card">
          <h2 className="cx-card-title">Team Collaboration<Link href="/my-profile" className="cx-btn cx-btn-outline cx-btn-small">My Team</Link></h2>
          {teamMembers.map((member) => {
            const memberTask = tasks.find((task) => task.assignedToId === member.id && task.status !== 'Approved');
            return (
              <div className="cx-team-row" key={member.id}>
                <span className="cx-avatar">{member.avatarUrl ? <img src={member.avatarUrl} alt="" /> : member.avatarInitials}</span>
                <div className="cx-team-copy"><b>{member.name}</b><small>{memberTask ? `Working on ${memberTask.title}` : member.designation}</small></div>
                <span className={taskStatusClass(memberTask?.status ?? 'Completed')}>{memberTask?.status ?? 'Available'}</span>
              </div>
            );
          })}
          {!teamMembers.length && <div className="cx-empty">Your team information will appear here.</div>}
        </section>

        <section className="cx-card cx-gauge-card">
          <h2 className="cx-card-title">Task Progress</h2>
          <div className="cx-gauge">
            <svg viewBox="0 0 240 130" aria-label={`${progressFor(assignedTasks)}% task progress`}>
              <path className="cx-gauge-track" pathLength="100" d="M30 120A90 90 0 0 1 210 120" />
              <path className="cx-gauge-value" pathLength="100" strokeDasharray={countArc(progressFor(assignedTasks))} d="M30 120A90 90 0 0 1 210 120" />
            </svg>
            <div className="cx-gauge-label"><b>{progressFor(assignedTasks)}%</b><small>Tasks Completed</small></div>
          </div>
          <div className="cx-legend"><span><i />Completed</span><span><i className="dark" />In Progress</span><span><i className="hatch" />To Do</span></div>
        </section>

        <section className="cx-card cx-task-card">
          <h2 className="cx-card-title">My Tasks<Link href="/my-tasks" className="cx-btn cx-btn-outline cx-btn-small">View All <ArrowUpRight /></Link></h2>
          <div className="cx-list">
            {assignedTasks.slice(0, 4).map((task) => (
              <div className="cx-list-row" key={task.id}>
                <span className="cx-project-mark"><CheckSquare size={14} /></span>
                <div className="cx-list-row-main"><b>{task.title}</b><small>{task.project} · Due {formatShortDate(task.dueDate)}</small></div>
                <span className={taskStatusClass(task.status)}>{task.status === 'Approved' ? 'Completed' : task.status}</span>
              </div>
            ))}
            {!assignedTasks.length && <div className="cx-empty">No tasks assigned yet.</div>}
          </div>
        </section>

        <section className="cx-card cx-span-3">
          <h2 className="cx-card-title">Attendance This Week</h2>
          <div className="cx-bars">
            {weekDays.map((day) => (
              <div className="cx-bar-wrap" key={day.key}>
                <div className={`cx-bar ${day.present ? 'cx-bar-green' : day.future ? 'cx-bar-light' : 'cx-bar-hatch'}`} style={{ height: `${day.percent}%` }} />
                <span className="cx-bar-label">{day.label}</span>
              </div>
            ))}
          </div>
          <p className="cx-muted">{weeklyAttendance} of 5 working days recorded.</p>
        </section>

        <section className="cx-card cx-span-9">
          <h2 className="cx-card-title">Latest Announcements<Link href="/announcements" className="cx-btn cx-btn-outline cx-btn-small">See all <ArrowUpRight /></Link></h2>
          <div className="cx-list">
            {MOCK_EMPLOYEE_ANNOUNCEMENTS.slice(0, 2).map((announcement) => (
              <div className="cx-list-row" key={announcement.id}>
                <span className="cx-project-mark"><Megaphone size={14} /></span>
                <div className="cx-list-row-main"><b>{announcement.title}</b><small>{announcement.publisher} · {formatShortDate(announcement.publishedDate)}</small></div>
                <span className="cx-pill">{announcement.category}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );

  const trainerDashboardContent = (
    <>
      {cxHeader(
        `${greeting}, ${currentEmployee.name.replace(/^Dr\.\s*/, '').split(' ')[0]}`,
        'Trainer dashboard · Your teaching workload and learner progress.'
      )}
      <div className="cx-dashboard-grid cx-role-dashboard-grid">
        {[
          { label: 'My Batches', value: trainerBatches.length, foot: 'Assigned to you' },
          { label: 'Learners', value: trainerBatches.reduce((total, batch) => total + batch.studentCount, 0), foot: 'Across your batches' },
          { label: 'At-risk Learners', value: atRiskTrainerStudents.length, foot: 'Below 75% attendance or flagged at risk' },
          { label: 'Avg. Attendance', value: `${trainerAverageAttendance}%`, foot: 'Across assigned batches' },
        ].map((item) => (
          <section className="cx-card cx-kpi" key={item.label}>
            <div className="cx-kpi-head">{item.label}</div>
            <div className="cx-kpi-number">{item.value}</div>
            <div className="cx-kpi-foot">{item.foot}</div>
          </section>
        ))}

        <section className="cx-card cx-analytics">
          <h2 className="cx-card-title">Session Progress</h2>
          {trainerBatches.length ? (
            <div className="cx-bars" aria-label="Teaching session progress by batch">
              {trainerBatches.map((batch) => {
                const progress = batch.totalSessions
                  ? Math.round((batch.completedSessions / batch.totalSessions) * 100)
                  : 0;
                return (
                  <div className="cx-bar-wrap" key={batch.id} title={`${batch.batchName}: ${progress}%`}>
                    <div className="cx-bar cx-bar-green" style={{ height: `${Math.max(8, progress * 0.82)}%` }} />
                    <span className="cx-bar-label">{batch.course}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="cx-empty">No batches are assigned to you yet.</div>
          )}
        </section>

        <section className="cx-card cx-reminder">
          <h2 className="cx-card-title">Teaching Schedule</h2>
          {trainerBatches.length ? trainerBatches.slice(0, 2).map((batch) => (
            <div key={batch.id} style={{ marginBottom: 16 }}>
              <h3 className="cx-reminder-title">{batch.batchName}</h3>
              <p className="cx-muted">{batch.schedule}</p>
            </div>
          )) : (
            <>
              <h3 className="cx-reminder-title">No batches assigned</h3>
              <p className="cx-muted">Your teaching schedule will appear here when a batch is assigned.</p>
            </>
          )}
        </section>

        <section className="cx-card cx-span-6">
          <h2 className="cx-card-title">My Batches</h2>
          {trainerBatches.map((batch) => {
            const progress = batch.totalSessions
              ? Math.round((batch.completedSessions / batch.totalSessions) * 100)
              : 0;
            return (
              <div className="cx-list-row" key={batch.id}>
                <span className="cx-project-mark"><BookOpen size={14} /></span>
                <div className="cx-list-row-main">
                  <b>{batch.batchName}</b>
                  <small>{batch.course} · {batch.studentCount} learners · {batch.schedule}</small>
                  <small>{batch.completedSessions} of {batch.totalSessions} sessions completed ({progress}%)</small>
                </div>
                <span className={batch.batchStatus === 'Ongoing' ? 'cx-pill cx-pill-progress' : 'cx-pill'}>{batch.batchStatus}</span>
              </div>
            );
          })}
          {!trainerBatches.length && <div className="cx-empty">Assigned batches will appear here.</div>}
        </section>

        <section className="cx-card cx-span-6">
          <h2 className="cx-card-title">Learners to Follow Up</h2>
          {atRiskTrainerStudents.map((student) => (
            <div className="cx-list-row" key={student.id}>
              <span className="cx-avatar">{initials(student.name)}</span>
              <div className="cx-list-row-main">
                <b>{student.name}</b>
                <small>{student.course} · Attendance {student.attendancePct}% · Progress {student.progressPct}%</small>
              </div>
              <span className="cx-pill cx-pill-pending">{student.status === 'At Risk' ? 'At Risk' : 'Low Attendance'}</span>
            </div>
          ))}
          {!atRiskTrainerStudents.length && <div className="cx-empty">No learners currently need follow-up.</div>}
        </section>
      </div>
    </>
  );

  const counselorDashboardContent = (
    <>
      {cxHeader(
        `${greeting}, ${currentEmployee.name.split(' ')[0]}`,
        'Counselor dashboard · Your student conversations and follow-ups.'
      )}
      <div className="cx-dashboard-grid cx-role-dashboard-grid">
        {[
          { label: 'Counseling Sessions', value: counselorSessions.length, foot: 'Student conversations assigned to you' },
          { label: 'Enrolled', value: counselorEnrolled, foot: 'Students enrolled after counseling' },
          { label: 'Follow-ups Due', value: counselorFollowUpsDue.length, foot: `${counselorFollowUps.length} open follow-up${counselorFollowUps.length === 1 ? '' : 's'}` },
          { label: 'Considering', value: counselorConsidering, foot: 'Students still evaluating options' },
        ].map((item) => (
          <section className="cx-card cx-kpi" key={item.label}>
            <div className="cx-kpi-head">{item.label}</div>
            <div className="cx-kpi-number">{item.value}</div>
            <div className="cx-kpi-foot">{item.foot}</div>
          </section>
        ))}

        <section className="cx-card cx-analytics">
          <h2 className="cx-card-title">Counseling Outcomes</h2>
          {counselorSessions.length ? (
            <div className="cx-bars" aria-label="Counseling outcomes">
              {[
                { label: 'Enrolled', count: counselorEnrolled, style: 'cx-bar-green' },
                { label: 'Considering', count: counselorConsidering, style: 'cx-bar-light' },
                { label: 'Follow-up', count: counselorFollowUps.length, style: 'cx-bar-hatch' },
              ].map((item) => (
                <div className="cx-bar-wrap" key={item.label} title={`${item.label}: ${item.count}`}>
                  <div className={`cx-bar ${item.style}`} style={{ height: `${Math.max(8, (item.count / Math.max(1, counselorSessions.length)) * 82)}%` }} />
                  <span className="cx-bar-label">{item.label}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="cx-empty">Counseling outcomes will appear when sessions are assigned to you.</div>
          )}
        </section>

        <section className="cx-card cx-reminder">
          <h2 className="cx-card-title">Next Follow-up</h2>
          {counselorFollowUps.length ? (
            <>
              <h3 className="cx-reminder-title">{counselorFollowUps[0].studentName}</h3>
              <p className="cx-muted">Due {formatShortDate(counselorFollowUps[0].followUpDate)}</p>
              <p className="cx-muted">Interested in {counselorFollowUps[0].interests.join(', ')}</p>
              <span className="cx-pill cx-pill-pending">
                {counselorFollowUps[0].followUpDate < today ? 'Overdue' : counselorFollowUps[0].followUpDate === today ? 'Due today' : 'Upcoming'}
              </span>
            </>
          ) : (
            <>
              <h3 className="cx-reminder-title">No open follow-ups</h3>
              <p className="cx-muted">Your student follow-up queue is clear.</p>
            </>
          )}
        </section>

        <section className="cx-card cx-span-12">
          <h2 className="cx-card-title">Recent Counseling Sessions</h2>
          {counselorSessions.slice().sort((a, b) => b.sessionDate.localeCompare(a.sessionDate)).map((session) => (
            <div className="cx-list-row" key={session.id}>
              <span className="cx-avatar">{initials(session.studentName)}</span>
              <div className="cx-list-row-main">
                <b>{session.studentName}</b>
                <small>{session.interests.join(' · ')} · Session {formatShortDate(session.sessionDate)}</small>
              </div>
              <span className={session.outcome === 'Follow-up Needed' ? 'cx-pill cx-pill-pending' : session.outcome === 'Enrolled' ? 'cx-pill' : 'cx-pill cx-pill-progress'}>
                {session.outcome}
              </span>
            </div>
          ))}
          {!counselorSessions.length && <div className="cx-empty">No counseling sessions are assigned to you yet.</div>}
        </section>
      </div>
    </>
  );

  const telecallerDashboardContent = (
    <>
      {cxHeader(
        `${greeting}, ${currentEmployee.name.split(' ')[0]}`,
        'Telecaller dashboard · Your outreach activity and prospect follow-ups.'
      )}
      <div className="cx-dashboard-grid cx-role-dashboard-grid">
        {[
          { label: 'Call Records', value: telecallerCalls.length, foot: 'Assigned outreach records' },
          { label: 'Open Prospects', value: telecallerOpenProspects.length, foot: 'Not yet converted or closed' },
          { label: 'Follow-ups Due', value: telecallerFollowUps.length, foot: 'Open prospects due for another touch' },
          { label: 'Conversions', value: telecallerConverted.length, foot: 'Converted from your assigned calls' },
        ].map((item) => (
          <section className="cx-card cx-kpi" key={item.label}>
            <div className="cx-kpi-head">{item.label}</div>
            <div className="cx-kpi-number">{item.value}</div>
            <div className="cx-kpi-foot">{item.foot}</div>
          </section>
        ))}

        <section className="cx-card cx-analytics">
          <h2 className="cx-card-title">Call Outcomes</h2>
          {telecallerCalls.length ? (
            <div className="cx-bars" aria-label="Call outcomes">
              {[
                { label: 'Interested', count: telecallerCalls.filter((record) => record.callOutcome === 'Interested').length, style: 'cx-bar-green' },
                { label: 'Callback', count: telecallerCalls.filter((record) => record.callOutcome === 'Call Back').length, style: 'cx-bar-light' },
                { label: 'Unreachable', count: telecallerCalls.filter((record) => record.callOutcome === 'Not Reachable').length, style: 'cx-bar-hatch' },
                { label: 'Not interested', count: telecallerCalls.filter((record) => record.callOutcome === 'Not Interested').length, style: 'cx-bar-hatch' },
                { label: 'Converted', count: telecallerCalls.filter((record) => record.callOutcome === 'Converted').length, style: 'cx-bar-dark' },
              ].map((item) => (
                <div className="cx-bar-wrap" key={item.label} title={`${item.label}: ${item.count}`}>
                  <div className={`cx-bar ${item.style}`} style={{ height: `${Math.max(8, (item.count / Math.max(1, telecallerCalls.length)) * 82)}%` }} />
                  <span className="cx-bar-label">{item.label}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="cx-empty">Call outcomes will appear when prospects are assigned to you.</div>
          )}
        </section>

        <section className="cx-card cx-reminder">
          <h2 className="cx-card-title">Next Follow-up</h2>
          {telecallerFollowUps.length ? (
            <>
              <h3 className="cx-reminder-title">{telecallerFollowUps[0].studentName}</h3>
              <p className="cx-muted">{telecallerFollowUps[0].interestedCourse}</p>
              <p className="cx-muted">Due {formatShortDate(telecallerFollowUps[0].followUpDate)}</p>
              <span className="cx-pill cx-pill-pending">
                {telecallerFollowUps[0].followUpDate < today ? 'Overdue' : 'Due today'}
              </span>
            </>
          ) : (
            <>
              <h3 className="cx-reminder-title">No follow-ups due</h3>
              <p className="cx-muted">Your open prospect follow-up queue is clear.</p>
            </>
          )}
        </section>

        <section className="cx-card cx-span-6">
          <h2 className="cx-card-title">Follow-up Queue</h2>
          {telecallerFollowUps.map((record) => (
            <div className="cx-list-row" key={record.id}>
              <span className="cx-avatar">{initials(record.studentName)}</span>
              <div className="cx-list-row-main">
                <b>{record.studentName}</b>
                <small>{record.interestedCourse} · {record.callOutcome} · Due {formatShortDate(record.followUpDate)}</small>
              </div>
              <span className="cx-pill cx-pill-pending">{record.followUpDate < today ? 'Overdue' : 'Due today'}</span>
            </div>
          ))}
          {!telecallerFollowUps.length && <div className="cx-empty">No prospects need a follow-up today.</div>}
        </section>

        <section className="cx-card cx-span-6">
          <h2 className="cx-card-title">Recent Call Activity</h2>
          {telecallerCalls.slice().sort((a, b) => b.callDate.localeCompare(a.callDate)).map((record) => (
            <div className="cx-list-row" key={record.id}>
              <span className="cx-project-mark"><MessageCircle size={14} /></span>
              <div className="cx-list-row-main">
                <b>{record.studentName}</b>
                <small>{record.interestedCourse} · {formatShortDate(record.callDate)}</small>
              </div>
              <span className={record.callOutcome === 'Converted' ? 'cx-pill' : record.callOutcome === 'Interested' ? 'cx-pill cx-pill-progress' : 'cx-pill cx-pill-pending'}>
                {record.callOutcome}
              </span>
            </div>
          ))}
          {!telecallerCalls.length && <div className="cx-empty">Your call activity will appear here.</div>}
          {telecallerScheduledCounseling.length > 0 && (
            <p className="cx-muted" style={{ marginTop: 12 }}>
              {telecallerScheduledCounseling.length} counseling session{telecallerScheduledCounseling.length === 1 ? '' : 's'} scheduled.
            </p>
          )}
        </section>
      </div>
    </>
  );

  const technicalDashboardContent = (
    <>
      {cxHeader(
        `${greeting}, ${currentEmployee.name.split(' ')[0]}`,
        'Technical dashboard · Your delivery tasks, bug queue, and deadlines.'
      )}
      <div className="cx-dashboard-grid cx-role-dashboard-grid">
        {[
          { label: 'Active Tasks', value: pendingTasks.length, foot: `${completedTasks.length} completed` },
          { label: 'Open Bug Tickets', value: activeEmployeeBugs.length, foot: 'Assigned to you' },
          { label: 'Overdue Work Items', value: overdueTechnicalWork, foot: 'Tasks and active bugs past due' },
          { label: 'Task Progress', value: `${progressFor(assignedTasks)}%`, foot: 'Average across your assigned tasks' },
        ].map((item) => (
          <section className="cx-card cx-kpi" key={item.label}>
            <div className="cx-kpi-head">{item.label}</div>
            <div className="cx-kpi-number">{item.value}</div>
            <div className="cx-kpi-foot">{item.foot}</div>
          </section>
        ))}

        <section className="cx-card cx-analytics">
          <h2 className="cx-card-title">Task Status</h2>
          {assignedTasks.length ? (
            <div className="cx-bars" aria-label="Technical task status">
              {[
                { label: 'To Do', count: assignedTasks.filter((task) => task.status === 'Assigned' || task.status === 'Returned').length, style: 'cx-bar-hatch' },
                { label: 'Progress', count: assignedTasks.filter((task) => task.status === 'In Progress').length, style: 'cx-bar-green' },
                { label: 'Review', count: assignedTasks.filter((task) => task.status === 'Submitted').length, style: 'cx-bar-light' },
                { label: 'Done', count: completedTasks.length, style: 'cx-bar-dark' },
              ].map((item) => (
                <div className="cx-bar-wrap" key={item.label} title={`${item.label}: ${item.count}`}>
                  <div className={`cx-bar ${item.style}`} style={{ height: `${Math.max(8, (item.count / Math.max(1, assignedTasks.length)) * 82)}%` }} />
                  <span className="cx-bar-label">{item.label}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="cx-empty">Assigned technical tasks will appear here.</div>
          )}
        </section>

        <section className="cx-card cx-reminder">
          <h2 className="cx-card-title">Next Bug Deadline</h2>
          {nextTechnicalBug ? (
            <>
              <h3 className="cx-reminder-title">{nextTechnicalBug.title}</h3>
              <p className="cx-muted">{nextTechnicalBug.project} · Due {formatShortDate(nextTechnicalBug.deadline)}</p>
              <span className={nextTechnicalBug.priority === 'Critical' || nextTechnicalBug.priority === 'High' ? 'cx-pill cx-pill-pending' : 'cx-pill cx-pill-progress'}>
                {nextTechnicalBug.priority} priority · {nextTechnicalBug.status}
              </span>
            </>
          ) : (
            <>
              <h3 className="cx-reminder-title">No open bug tickets</h3>
              <p className="cx-muted">Your assigned bug queue is clear.</p>
            </>
          )}
        </section>

        <section className="cx-card cx-span-6">
          <h2 className="cx-card-title">My Technical Tasks</h2>
          {assignedTasks.slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 5).map((task) => (
            <div className="cx-list-row" key={task.id}>
              <span className="cx-project-mark"><CheckSquare size={14} /></span>
              <div className="cx-list-row-main">
                <b>{task.title}</b>
                <small>{task.project} · Due {formatShortDate(task.dueDate)}</small>
              </div>
              <span className={taskStatusClass(task.status)}>{task.status}</span>
            </div>
          ))}
          {!assignedTasks.length && <div className="cx-empty">No technical tasks assigned yet.</div>}
        </section>

        <section className="cx-card cx-span-6">
          <h2 className="cx-card-title">Assigned Bug Tickets</h2>
          {employeeBugs.slice().sort((a, b) => a.deadline.localeCompare(b.deadline)).map((bug) => (
            <div className="cx-list-row" key={bug.id}>
              <span className="cx-project-mark"><BriefcaseBusiness size={14} /></span>
              <div className="cx-list-row-main">
                <b>{bug.title}</b>
                <small>{bug.project} · {bug.priority} · Due {formatShortDate(bug.deadline)}</small>
              </div>
              <span className={bug.status === 'Resolved' ? 'cx-pill' : bug.priority === 'Critical' || bug.priority === 'High' ? 'cx-pill cx-pill-pending' : 'cx-pill cx-pill-progress'}>
                {bug.status}
              </span>
            </div>
          ))}
          {!employeeBugs.length && <div className="cx-empty">No bug tickets assigned to you.</div>}
        </section>
      </div>
    </>
  );

  const internDashboardContent = (
    <>
      {cxHeader(
        `${greeting}, ${currentEmployee.name.split(' ')[0]}`,
        'Intern dashboard · Your assignments, mentor, and internship progress.'
      )}
      <div className="cx-dashboard-grid cx-role-dashboard-grid">
        {[
          { label: 'Open Assignments', value: pendingTasks.length, foot: `${completedTasks.length} completed` },
          { label: 'Task Progress', value: `${progressFor(assignedTasks)}%`, foot: 'Average across your assignments' },
          { label: 'Overdue Assignments', value: overdueTasks.length, foot: 'Needs your attention' },
          { label: 'Mentor', value: internshipMentor?.name.split(' ')[0] ?? 'Not assigned', foot: internshipMentor?.designation ?? 'Ask your manager for support' },
        ].map((item) => (
          <section className="cx-card cx-kpi" key={item.label}>
            <div className="cx-kpi-head">{item.label}</div>
            <div className="cx-kpi-number">{item.value}</div>
            <div className="cx-kpi-foot">{item.foot}</div>
          </section>
        ))}

        <section className="cx-card cx-analytics">
          <h2 className="cx-card-title">Assignment Status</h2>
          {assignedTasks.length ? (
            <div className="cx-bars" aria-label="Intern assignment status">
              {[
                { label: 'To Do', count: assignedTasks.filter((task) => task.status === 'Assigned' || task.status === 'Returned').length, style: 'cx-bar-hatch' },
                { label: 'Progress', count: assignedTasks.filter((task) => task.status === 'In Progress').length, style: 'cx-bar-green' },
                { label: 'Review', count: assignedTasks.filter((task) => task.status === 'Submitted').length, style: 'cx-bar-light' },
                { label: 'Done', count: completedTasks.length, style: 'cx-bar-dark' },
              ].map((item) => (
                <div className="cx-bar-wrap" key={item.label} title={`${item.label}: ${item.count}`}>
                  <div className={`cx-bar ${item.style}`} style={{ height: `${Math.max(8, (item.count / Math.max(1, assignedTasks.length)) * 82)}%` }} />
                  <span className="cx-bar-label">{item.label}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="cx-empty">Your assignments will appear here.</div>
          )}
        </section>

        <section className="cx-card cx-reminder">
          <h2 className="cx-card-title">Your Mentor</h2>
          {internshipMentor ? (
            <>
              <h3 className="cx-reminder-title">{internshipMentor.name}</h3>
              <p className="cx-muted">{internshipMentor.designation}</p>
              <p className="cx-muted">Ask your mentor for feedback or help prioritizing your next assignment.</p>
            </>
          ) : (
            <>
              <h3 className="cx-reminder-title">Mentor not assigned</h3>
              <p className="cx-muted">Contact your manager to confirm your mentor.</p>
            </>
          )}
        </section>

        <section className="cx-card cx-span-6">
          <h2 className="cx-card-title">My Assignments</h2>
          {assignedTasks.slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((task) => (
            <div className="cx-list-row" key={task.id}>
              <span className="cx-project-mark"><CheckSquare size={14} /></span>
              <div className="cx-list-row-main">
                <b>{task.title}</b>
                <small>{task.project} · Due {formatShortDate(task.dueDate)} · {task.progressPct}%</small>
              </div>
              <span className={taskStatusClass(task.status)}>{task.status}</span>
            </div>
          ))}
          {!assignedTasks.length && <div className="cx-empty">No assignments have been given yet.</div>}
        </section>

        <section className="cx-card cx-span-6">
          <h2 className="cx-card-title">Internship Focus</h2>
          <p className="cx-muted">{currentEmployee.designation} · {currentEmployee.team}</p>
          <h3 className="cx-card-title" style={{ marginTop: 16 }}>Responsibilities</h3>
          {currentEmployee.responsibilities.map((responsibility) => (
            <div className="cx-list-row" key={responsibility}>
              <span className="cx-project-mark"><Check size={14} /></span>
              <div className="cx-list-row-main"><b>{responsibility}</b></div>
            </div>
          ))}
          <h3 className="cx-card-title" style={{ marginTop: 16 }}>Skills in Focus</h3>
          <div className="cx-actions">
            {currentEmployee.skills.map((skill) => <span className="cx-pill" key={skill}>{skill}</span>)}
          </div>
        </section>

        {internshipChecklist.length > 0 && (
          <section className="cx-card cx-span-12">
            <h2 className="cx-card-title">Internship Exit & Handover</h2>
            <p className="cx-muted">
              {currentEmployee.employmentStatus} · {completedInternshipSteps} of {internshipChecklist.length} steps complete
            </p>
            <div className="cx-page-grid">
              {internshipChecklist.map((item) => (
                <div className="cx-list-row cx-span-4" key={item.label}>
                  <span className={item.done ? 'cx-pill' : 'cx-pill cx-pill-pending'}>{item.done ? 'Complete' : 'Pending'}</span>
                  <div className="cx-list-row-main"><b>{item.label}</b></div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );

  const pageContent = (() => {
    if (route === 'dashboard') {
      if (isTrainerEmployee) return trainerDashboardContent;
      if (isCounselorEmployee) return counselorDashboardContent;
      if (isTelecallerEmployee) return telecallerDashboardContent;
      if (isTechnicalEmployee) return technicalDashboardContent;
      if (isInternEmployee) return internDashboardContent;
      return dashboardContent;
    }
    if (route === 'my-tasks') {
      const filterCount = (filter: TaskFilter) => assignedTasks.filter((task) =>
        filter === 'All' ||
        (filter === 'To Do' && (task.status === 'Assigned' || task.status === 'Returned')) ||
        (filter === 'In Progress' && task.status === 'In Progress') ||
        (filter === 'Completed' && task.status === 'Approved')
      ).length;
      return (
        <>
          {cxHeader(page.title, page.subtitle)}
          <section className="cx-card">
            <div className="cx-card-title">
              <div className="cx-tabs" role="tablist" aria-label="Filter tasks by status">
                {taskFilters.map((filter) => (
                  <button type="button" key={filter} role="tab" aria-selected={taskFilter === filter} onClick={() => setTaskFilter(filter)}>
                    {filter}<small>{filterCount(filter)}</small>
                  </button>
                ))}
              </div>
              <input className="cx-search-inline" aria-label="Search tasks" placeholder="Filter tasks" value={taskSearch} onChange={(event) => setTaskSearch(event.target.value)} />
            </div>
            <div className="cx-list">
              {filteredTasks.map((task) => (
                <div className="cx-list-row" key={task.id}>
                  <button
                    className="cx-icon-btn"
                    type="button"
                    disabled={task.status === 'Submitted' || task.status === 'Approved'}
                    aria-label={task.status === 'In Progress' ? `Submit ${task.title} for review` : `Start ${task.title}`}
                    title={task.status === 'In Progress' ? 'Submit for review' : task.status === 'Assigned' || task.status === 'Returned' ? 'Start task' : task.status}
                    onClick={() => {
                      if (task.status === 'Assigned' || task.status === 'Returned') {
                        updateTaskStatus(task.id, 'In Progress', Math.max(task.progressPct, 10));
                      } else if (task.status === 'In Progress') {
                        updateTaskStatus(task.id, 'Submitted', 100);
                      }
                    }}
                  >
                    {task.status === 'Approved' ? <Check /> : <CheckSquare />}
                  </button>
                  <div className="cx-list-row-main"><b>{task.title}</b><small>{task.project} · Assigned by {task.assignedByName}</small></div>
                  <span className={`cx-priority cx-priority-${task.priority.toLowerCase()}`}>{task.priority}</span>
                  <span className="cx-avatar" aria-label={`Assigned to ${currentEmployee.name}`}>{initials(currentEmployee.name)}</span>
                  <span className="cx-muted">{formatShortDate(task.dueDate)}</span>
                  <span className={taskStatusClass(task.status)}>{task.status}</span>
                </div>
              ))}
              {!filteredTasks.length && <div className="cx-empty">No tasks match the selected filter.</div>}
            </div>
          </section>
        </>
      );
    }
    if (route === 'attendance') {
      return (
        <>
          {cxHeader(page.title, page.subtitle, <button type="button" className="cx-btn" disabled={Boolean(todayAttendance?.checkOutTime)} onClick={todayAttendance ? checkOut : checkIn}>{todayAttendance?.checkOutTime ? <Check /> : todayAttendance ? <StopCircle /> : <Plus />}{todayAttendance?.checkOutTime ? 'Checked Out' : todayAttendance ? 'Check Out' : 'Check In'}</button>)}
          <div className="cx-page-grid">
            <section className="cx-card cx-span-4"><div className="cx-muted">Today’s status</div><div className="cx-stat-number">{todayAttendance?.checkOutTime ? 'Checked Out' : todayAttendance ? 'Checked In' : 'Not Checked In'}</div><p className="cx-muted">Check-in: {todayAttendance?.checkInTime ?? '—'}</p><p className="cx-muted">Check-out: {todayAttendance?.checkOutTime ?? '—'}</p></section>
            <section className="cx-card cx-span-4"><div className="cx-muted">Working hours today</div><div className="cx-stat-number">{todayAttendance?.checkOutTime ? getWorkingDuration(todayAttendance.checkInTime, todayAttendance.checkOutTime) ?? '—' : todayAttendance ? 'In progress' : '—'}</div></section>
            <section className="cx-card cx-span-4"><div className="cx-muted">Days this week</div><div className="cx-stat-number">{weeklyAttendance}/5</div></section>
            <section className="cx-card cx-span-12"><h2 className="cx-card-title">Attendance History</h2><table className="cx-table"><thead><tr><th>Date</th><th>Check In</th><th>Check Out</th><th>Working Hours</th></tr></thead><tbody>{employeeAttendance.slice().sort((a,b)=>b.date.localeCompare(a.date)).map((record) => <tr key={record.date}><td>{formatShortDate(record.date)}</td><td>{record.checkInTime}</td><td>{record.checkOutTime ?? '—'}</td><td>{record.checkOutTime ? getWorkingDuration(record.checkInTime, record.checkOutTime) ?? '—' : 'In progress'}</td></tr>)}</tbody></table>{!employeeAttendance.length && <div className="cx-empty">No attendance records yet.</div>}</section>
          </div>
        </>
      );
    }
    if (route === 'leave') {
      return (
        <>
          {cxHeader(page.title, page.subtitle)}
          <div className="cx-page-grid">
            <section className="cx-card cx-span-4"><div className="cx-muted">Available paid leave</div><div className="cx-stat-number">{leaveBalance.remainingDays} days</div><p className="cx-muted">{leaveBalance.approvedPaidDays} used · {leaveBalance.pendingPaidDays} pending</p></section>
            <section className="cx-card cx-span-8">
              <h2 className="cx-card-title">Apply for Leave</h2>
              <form onSubmit={submitLeave}>
                <div className="cx-form-row">
                  <label><span className="cx-label">Leave type</span><select className="cx-input" value={leaveType} onChange={(event) => setLeaveType(event.target.value as 'Paid Leave' | 'Unpaid Leave')}><option>Paid Leave</option><option>Unpaid Leave</option></select></label>
                  <label><span className="cx-label">From date</span><input className="cx-input" type="date" required value={leaveStart} onChange={(event) => setLeaveStart(event.target.value)} /></label>
                  <label><span className="cx-label">To date</span><input className="cx-input" type="date" required min={leaveStart} value={leaveEnd} onChange={(event) => setLeaveEnd(event.target.value)} /></label>
                  <label><span className="cx-label">Reason</span><input className="cx-input" required value={leaveReason} onChange={(event) => setLeaveReason(event.target.value)} /></label>
                </div>
                <button className="cx-btn" type="submit" style={{ marginTop: 12 }}>Submit Request</button>
              </form>
            </section>
            <section className="cx-card cx-span-12"><h2 className="cx-card-title">Leave History</h2><table className="cx-table"><thead><tr><th>Type</th><th>Dates</th><th>Days</th><th>Status</th></tr></thead><tbody>{leaveForEmployee.map((request) => <tr key={request.id}><td>{request.leaveType}</td><td>{formatShortDate(request.startDate)} – {formatShortDate(request.endDate)}</td><td>{getLeaveRequestDays(request)}</td><td><span className={taskStatusClass(request.status)}>{request.status}</span></td></tr>)}</tbody></table>{!leaveForEmployee.length && <div className="cx-empty">No leave requests yet.</div>}</section>
          </div>
        </>
      );
    }
    if (route === 'my-projects') {
      return (
        <>
          {cxHeader(page.title, page.subtitle)}
          <div className="cx-page-grid">
            {projects.map((project) => <button type="button" className="cx-card cx-span-4" key={project.name} onClick={() => setSelectedProject(project.name)} style={{ textAlign: 'left' }}>
              <h2 className="cx-card-title">{project.name}<span className="cx-pill">{project.completed ? 'Completed' : 'Active'}</span></h2>
              <div className="cx-muted">{project.tasks.length} assigned tasks · {project.progress}% progress</div>
              <div className="cx-list" style={{ marginTop: 8 }}><span className="cx-muted">Next deadline: {formatShortDate(project.nextDueDate)}</span></div>
            </button>)}
            {!projects.length && <section className="cx-card cx-span-12"><div className="cx-empty">No projects have been assigned yet.</div></section>}
          </div>
        </>
      );
    }
    if (route === 'meetings') {
      const meetings = MOCK_EMPLOYEE_MEETINGS.filter((meeting) => meeting.attendeeIds.includes(currentEmployee.id));
      return (
        <>
          {cxHeader(page.title, page.subtitle)}
          <div className="cx-page-grid">{meetings.map((meeting) => <section className="cx-card cx-span-6" key={meeting.id}><h2 className="cx-card-title">{meeting.title}<span className="cx-pill">{new Date(meeting.startsAt).getTime() < now.getTime() ? 'Completed' : 'Upcoming'}</span></h2><p className="cx-muted">{meeting.time}</p><p className="cx-muted">Organizer: {meeting.organizer}</p><p className="cx-muted">{meeting.location}</p></section>)}{!meetings.length && <section className="cx-card cx-span-12"><div className="cx-empty">No meetings assigned to you.</div></section>}</div>
        </>
      );
    }
    if (route === 'documents') {
      return (
        <>
          {cxHeader(page.title, page.subtitle)}
          <section className="cx-card"><table className="cx-table"><thead><tr><th>Name</th><th>Category</th><th>Uploaded By</th><th>Uploaded Date</th></tr></thead><tbody>{visibleDocuments.map((document) => <tr key={document.id}><td>{document.name}</td><td>{document.category}</td><td>{document.owner}</td><td>{formatShortDate(document.uploadDate)}</td></tr>)}</tbody></table>{!visibleDocuments.length && <div className="cx-empty">No documents are available to you.</div>}</section>
        </>
      );
    }
    if (route === 'my-learning') {
      const enrollments = MOCK_EMPLOYEE_COURSE_PROGRESS.map((progress) => ({ progress, course: courses.find((course) => course.id === progress.courseId) })).filter((item) => item.course);
      return (
        <>
          {cxHeader(page.title, page.subtitle)}
          <div className="cx-page-grid">{enrollments.map(({ progress, course }) => course && <section className="cx-card cx-span-6" key={course.id}><h2 className="cx-card-title">{course.name}<span className="cx-pill cx-pill-progress">In Progress</span></h2><p className="cx-muted">{progress.nextLesson}</p><div className="cx-list-row" style={{ marginTop: 10 }}><div className="cx-list-row-main"><b>{progress.progressPct}% complete</b><small>Continue where you left off</small></div><Link href="/learning/dashboard" className="cx-btn cx-btn-outline cx-btn-small">Continue</Link></div></section>)}{!enrollments.length && <section className="cx-card cx-span-12"><div className="cx-empty">No enrolled courses yet.</div></section>}</div>
        </>
      );
    }
    if (route === 'announcements') {
      return (
        <>
          {cxHeader(page.title, page.subtitle)}
          <div className="cx-page-grid">{MOCK_EMPLOYEE_ANNOUNCEMENTS.map((announcement) => <article className="cx-card cx-span-6" key={announcement.id}><h2 className="cx-card-title">{announcement.title}<span className="cx-pill">{announcement.category}</span></h2><p>{announcement.description}</p><p className="cx-muted">Published by {announcement.publisher} · {formatShortDate(announcement.publishedDate)}</p></article>)}</div>
        </>
      );
    }
    if (route === 'my-profile') {
      return (
        <>
          {cxHeader(page.title, page.subtitle)}
          <section className="cx-card">
            <div className="cx-team-row"><span className="cx-avatar">{currentEmployee.avatarUrl ? <img src={currentEmployee.avatarUrl} alt="" /> : currentEmployee.avatarInitials}</span><div className="cx-team-copy"><b>{currentEmployee.name}</b><small>{currentEmployee.designation} · {currentEmployee.department}</small></div></div>
            <form onSubmit={submitProfile} className="cx-form-row">
              <label><span className="cx-label">Employee ID</span><input className="cx-input" value={currentEmployee.permanentId} readOnly /></label>
              <label><span className="cx-label">Reporting Manager</span><input className="cx-input" value={currentEmployee.reportingManagerName} readOnly /></label>
              <label><span className="cx-label">Email</span><input className="cx-input" type="email" value={profileEmail} onChange={(event) => setProfileEmail(event.target.value)} /></label>
              <label><span className="cx-label">Phone</span><input className="cx-input" value={profilePhone} onChange={(event) => setProfilePhone(event.target.value)} /></label>
              <button type="submit" className="cx-btn">Save Profile</button>
            </form>
          </section>
        </>
      );
    }
    if (route === 'settings') {
      return <>{cxHeader(page.title, page.subtitle)}<div className="cx-page-grid"><section className="cx-card cx-span-6"><h2 className="cx-card-title">Appearance</h2><button className="cx-btn cx-btn-outline" type="button" onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}>Toggle light / dark theme</button></section><section className="cx-card cx-span-6"><h2 className="cx-card-title">Assistant</h2><p className="cx-muted">Mint is a simulated assistant using your current employee workspace data.</p><button className="cx-btn" type="button" onClick={() => setChatOpen(true)}>Open Mint</button></section></div></>;
    }
    return <>{cxHeader(page.title, page.subtitle)}<section className="cx-card"><h2 className="cx-card-title">Common questions</h2><p className="cx-muted">Use the sidebar to move between tasks, attendance, leave, projects, meetings, documents, and learning.</p><p className="cx-muted">Keyboard shortcuts: Ctrl+F to search · / to open Mint · Esc to close windows.</p></section></>;
  })();

  return (
    <div className="cx-page" data-theme={theme}>
      <div className="cx-bezel">
        <div className="cx-shell">
          <aside className="cx-side">
            <div className="cx-logo"><span className="cx-logo-mark">A</span> AWfisHub</div>
            <div className="cx-nav-label">Menu</div>
            <nav className="cx-nav" aria-label="Employee navigation">
              {employeeNavigation.map((item) => {
                const Icon = item.icon;
                return <Link key={item.key} className="cx-nav-link" data-active={route === item.key} href={item.href}><Icon /><span>{item.label}</span>{item.key === 'my-tasks' && pendingTasks.length > 0 && <span className="cx-nav-badge">{pendingTasks.length > 12 ? '12+' : pendingTasks.length}</span>}</Link>;
              })}
            </nav>
            <div className="cx-nav-label">General</div>
            <nav className="cx-nav" aria-label="General navigation">
              <Link className="cx-nav-link" data-active={route === 'settings'} href="/settings"><Settings /><span>Settings</span></Link>
              <Link className="cx-nav-link" data-active={route === 'help'} href="/help"><HelpCircle /><span>Help</span></Link>
              <button className="cx-nav-link" type="button" onClick={() => setNotice('Logout is not connected in this demo.') }><LogOut /><span>Logout</span></button>
            </nav>
            <div className="cx-promo"><Sparkles size={14} /><b>AWfisHub<br />Employee Workspace</b><small>Your work, in one place</small><Link href="/dashboard">Open workspace</Link></div>
          </aside>

          <div className="cx-col">
            <header className="cx-top">
              <label className="cx-search">
                <Search />
                <input type="search" value={globalSearch} onChange={(event) => setGlobalSearch(event.target.value)} placeholder="Search tasks and projects..." aria-label="Search tasks and projects" />
                <span className="cx-kbd">Ctrl F</span>
                {globalSearch && <div className="cx-pop" style={{ left: 0, top: 44 }}>
                  {searchResults.length ? searchResults.map((result, index) => <Link className="cx-pop-row" key={`${result.href}-${result.label}-${index}`} href={result.href} onClick={() => setGlobalSearch('')}><Search size={14} /><span><b>{result.label}</b><small>{result.detail}</small></span></Link>) : <div className="cx-empty">No matching tasks or projects.</div>}
                </div>}
              </label>
              <div className="cx-spacer" />
              <button type="button" className={`cx-icon-btn ${unreadNotifications ? 'cx-dot' : ''}`} aria-label="Notifications" onClick={() => setPopover(popover === 'notifications' ? null : 'notifications')}><Bell /></button>
              <button type="button" className="cx-icon-btn" aria-label="Messages" onClick={() => setPopover(popover === 'messages' ? null : 'messages')}><Mail /></button>
              <button type="button" className="cx-user" onClick={() => setPopover(popover === 'profile' ? null : 'profile')}>
                <span className="cx-avatar">{currentEmployee.avatarUrl ? <img src={currentEmployee.avatarUrl} alt="" /> : currentEmployee.avatarInitials}</span>
                <span><b>{currentEmployee.name}</b><small>{currentEmployee.email}</small></span>
              </button>
              {popover && <div className="cx-pop" style={{ right: 12 }}>
                {popover === 'profile'
                  ? <><Link className="cx-pop-row" href="/my-profile" onClick={() => setPopover(null)}><UserRound size={15} /><span><b>My Profile</b><small>View employee information</small></span></Link><Link className="cx-pop-row" href="/settings" onClick={() => setPopover(null)}><Settings size={15} /><span><b>Settings</b><small>Workspace preferences</small></span></Link></>
                  : popover === 'notifications'
                  ? <><h3>Notifications</h3>{relevantNotifications.length ? relevantNotifications.map((item) => <div className="cx-pop-row" key={item.id}><Bell size={14} /><span><b>{item.title}</b><small>{item.message}</small></span></div>) : <div className="cx-empty">You are all caught up.</div>}</>
                  : <><h3>Messages</h3><div className="cx-pop-row"><MessageCircle size={14} /><span><b>{currentEmployee.reportingManagerName}</b><small>Message center is a demo view.</small></span></div></>}
              </div>}
            </header>

            <main className="cx-main">
              {storageError && <p role="alert" className="cx-muted" style={{ color: '#d32f3f' }}>{storageError}</p>}
              {notice && <p role="status" className="cx-muted" onClick={() => setNotice('')}>{notice}</p>}
              {pageContent}
            </main>
          </div>
        </div>
      </div>

      {projectModal && <div className="cx-overlay" onClick={() => setSelectedProject(null)}>
        <section className="cx-modal" role="dialog" aria-modal="true" aria-labelledby="cx-project-title" onClick={(event) => event.stopPropagation()}>
          <div className="cx-modal-head"><div><h2 id="cx-project-title">{projectModal.name}</h2><p>{projectModal.tasks.length} assigned tasks · {projectModal.progress}% average progress</p></div><button className="cx-modal-close" type="button" aria-label="Close project" onClick={() => setSelectedProject(null)}><X size={14} /></button></div>
          {projectModal.tasks.map((task) => <div className="cx-list-row" key={task.id}><div className="cx-list-row-main"><b>{task.title}</b><small>Due {formatShortDate(task.dueDate)}</small></div><span className={taskStatusClass(task.status)}>{task.status}</span></div>)}
        </section>
      </div>}

      {taskModalOpen && <div className="cx-overlay" onClick={() => setTaskModalOpen(false)}>
        <section className="cx-modal" role="dialog" aria-modal="true" aria-labelledby="cx-new-task-title" onClick={(event) => event.stopPropagation()}>
          <div className="cx-modal-head">
            <div><h2 id="cx-new-task-title">New Task</h2><p>Create a task for your own work list.</p></div>
            <button className="cx-modal-close" type="button" aria-label="Close new task dialog" onClick={() => setTaskModalOpen(false)}><X size={14} /></button>
          </div>
          <form onSubmit={submitTask}>
            <label><span className="cx-label">Task name</span><input className="cx-input" required autoFocus value={newTaskTitle} onChange={(event) => setNewTaskTitle(event.target.value)} placeholder="What needs to be done?" /></label>
            <label><span className="cx-label">Project</span><input className="cx-input" value={newTaskProject} onChange={(event) => setNewTaskProject(event.target.value)} placeholder="Project name (optional)" list="cx-project-options" /><datalist id="cx-project-options">{projects.map((project) => <option key={project.name} value={project.name} />)}</datalist></label>
            <label><span className="cx-label">Due date</span><input className="cx-input" type="date" min={today} required value={newTaskDueDate} onChange={(event) => setNewTaskDueDate(event.target.value)} /></label>
            <button className="cx-btn" type="submit" style={{ width: '100%', marginTop: 14 }}>Create Task</button>
          </form>
        </section>
      </div>}

      {chatOpen && <section className="cx-mint-chat" aria-label="Mint assistant">
        <header className="cx-mint-head"><span className="cx-avatar">M</span><span><b>Mint</b><small style={{ display: 'block', opacity: .8 }}>Your employee assistant</small></span><button type="button" className="cx-modal-close" aria-label="Close Mint" onClick={() => setChatOpen(false)}><X size={14} /></button></header>
        <div className="cx-mint-messages" aria-live="polite">{chatMessages.map((message, index) => <div className={`cx-mint-message ${message.startsWith('You:') ? 'user' : ''}`} key={`${index}-${message}`}>{message}</div>)}
          {chatMessages.length === 1 && <div>{['What tasks are due today?', 'How many leaves do I have?', 'What meetings do I have?'].map((question) => <button type="button" className="cx-btn cx-btn-outline cx-btn-small" style={{ margin: 3 }} key={question} onClick={() => sendMintMessage(question)}>{question}</button>)}</div>}
        </div>
        <form className="cx-mint-form" onSubmit={(event) => { event.preventDefault(); sendMintMessage(chatText); }}><input aria-label="Message Mint" placeholder="Ask Mint..." value={chatText} onChange={(event) => setChatText(event.target.value)} /><button className="cx-icon-btn" type="submit" aria-label="Send message"><Send size={14} /></button></form>
      </section>}
      <button className="cx-mint-orb" type="button" aria-label="Open Mint assistant" aria-expanded={chatOpen} onClick={() => setChatOpen((open) => !open)}><Sparkles /></button>
    </div>
  );
}
