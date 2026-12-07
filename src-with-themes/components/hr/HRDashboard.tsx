'use client';

import React, { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Megaphone,
  BriefcaseBusiness,
  CalendarCheck2,
  ClipboardList,
  FileText,
  GraduationCap,
  HeartHandshake,
  LayoutDashboard,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/shared/PageHeader';
import {
  getLocalDateKey,
  OFFICE_ATTENDANCE_CHANGED_EVENT,
  readOfficeAttendanceRecords,
  OfficeAttendanceRecord,
} from '@/lib/attendance';
import {
  getLeaveRequestDays,
  getPaidLeaveStatus,
  LEAVE_REQUESTS_CHANGED_EVENT,
  LEAVE_REQUESTS_STORAGE_KEY,
  LeaveRequest,
  LeaveStatus,
  readLeaveRequests,
  writeLeaveRequests,
} from '@/lib/leave';

type FeatureKey =
  | 'employees'
  | 'recruitment'
  | 'onboarding'
  | 'attendance'
  | 'leave'
  | 'documents'
  | 'performance'
  | 'offboarding'
  | 'announcements'
  | 'reports';

type EmployeeRecord = { id: string; name: string; employeeId: string; designation: string; department: string };
type Candidate = { id: string; name: string; role: string; stage: string };
type Onboarding = { id: string; name: string; role: string; joiningDate: string; checks: { identity: boolean; equipment: boolean; orientation: boolean } };
type Attendance = { id: string; name: string; date: string; status: 'Present' | 'Absent'; hours: number };
type Leave = { id: string; name: string; leaveType: string; dates: string; days: number; status: 'Pending' | 'Approved' | 'Declined' };
type Document = { id: string; title: string; type: string; employee: string; filename: string };
type Review = { id: string; name: string; period: string; rating: number; notes: string };
type Offboarding = { id: string; name: string; role: string; lastDay: string; status: string; checks: { handover: boolean; equipment: boolean; access: boolean } };
type Announcement = { id: string; title: string; audience: string; date: string; body: string };

type Field = {
  name: string;
  label: string;
  type?: 'text' | 'date' | 'number' | 'select' | 'textarea';
  options?: string[];
  min?: number;
  max?: number;
};

const FEATURES: { key: FeatureKey; title: string; description: string; icon: typeof Users }[] = [
  { key: 'employees', title: 'Employee Management', description: 'Directory profiles and team details.', icon: Users },
  { key: 'recruitment', title: 'Recruitment', description: 'Open roles, candidates and interview stages.', icon: BriefcaseBusiness },
  { key: 'onboarding', title: 'Onboarding', description: 'Joiner progress and first-week checklists.', icon: ClipboardList },
  { key: 'attendance', title: 'Attendance', description: 'Daily attendance status and working hours.', icon: CalendarCheck2 },
  { key: 'leave', title: 'Leave Management', description: 'Review requests and track their status.', icon: HeartHandshake },
  { key: 'documents', title: 'Employee Documents', description: 'Demo document metadata and filenames.', icon: FileText },
  { key: 'performance', title: 'Performance Management', description: 'Appraisal ratings and review notes.', icon: GraduationCap },
  { key: 'offboarding', title: 'Resignation & Offboarding', description: 'Notice periods and exit checklist progress.', icon: UserRound },
  { key: 'announcements', title: 'Announcements', description: 'Internal notices for teams and departments.', icon: Megaphone },
  { key: 'reports', title: 'HR Reports', description: 'High-level headcount, attendance and leave summaries.', icon: LayoutDashboard },
];

const SEED_EMPLOYEES: EmployeeRecord[] = [
  { id: 'e1', name: 'Avery Morgan', employeeId: 'DEMO-101', designation: 'People Partner', department: 'People Operations' },
  { id: 'e2', name: 'Jordan Lee', employeeId: 'DEMO-102', designation: 'Product Designer', department: 'Product' },
  { id: 'e3', name: 'Casey Patel', employeeId: 'DEMO-103', designation: 'Operations Associate', department: 'Operations' },
];
const SEED_CANDIDATES: Candidate[] = [
  { id: 'c1', name: 'Riley Chen', role: 'People Analyst', stage: 'Screening' },
  { id: 'c2', name: 'Taylor Brooks', role: 'Product Designer', stage: 'Hiring manager' },
];
const SEED_ONBOARDING: Onboarding[] = [
  { id: 'o1', name: 'Morgan Ellis', role: 'Support Associate', joiningDate: '2026-12-08', checks: { identity: true, equipment: false, orientation: false } },
];
const SEED_ATTENDANCE: Attendance[] = [
  { id: 'a1', name: 'Avery Morgan', date: '2026-12-01', status: 'Present', hours: 7.5 },
  { id: 'a2', name: 'Jordan Lee', date: '2026-12-01', status: 'Present', hours: 8 },
  { id: 'a3', name: 'Casey Patel', date: '2026-12-01', status: 'Absent', hours: 0 },
];
const SEED_LEAVES: Leave[] = [
  { id: 'l1', name: 'Jordan Lee', leaveType: 'Personal', dates: 'Dec 12–13', days: 2, status: 'Pending' },
  { id: 'l2', name: 'Avery Morgan', leaveType: 'Annual', dates: 'Dec 18', days: 1, status: 'Approved' },
];
const SEED_DOCUMENTS: Document[] = [
  { id: 'd1', title: 'Welcome guide', type: 'Onboarding', employee: 'Morgan Ellis', filename: 'welcome-guide-demo.pdf' },
  { id: 'd2', title: 'Role outline', type: 'Role profile', employee: 'Jordan Lee', filename: 'product-role-demo.docx' },
];
const SEED_REVIEWS: Review[] = [
  { id: 'r1', name: 'Casey Patel', period: 'H2 2026', rating: 4, notes: 'Strong cross-team collaboration and dependable delivery.' },
];
const SEED_OFFBOARDING: Offboarding[] = [
  { id: 'x1', name: 'Jamie Rivera', role: 'Project Coordinator', lastDay: '2026-12-20', status: 'In progress', checks: { handover: true, equipment: false, access: false } },
];
const SEED_ANNOUNCEMENTS: Announcement[] = [
  { id: 'n1', title: 'Winter team gathering', audience: 'All teams', date: '2026-12-15', body: 'Save the date for our end-of-year team gathering.' },
  { id: 'n2', title: 'Office hours update', audience: 'Operations', date: '2026-12-03', body: 'Shared office hours begin at 10:00 this Thursday.' },
];

const cardClass = 'rounded-2xl border border-border bg-surface';
const inputClass = 'mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm outline-none transition focus:ring-2 border-border bg-surface text-text focus:ring-accent/30';
const primaryButtonClass = 'inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-contrast transition hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
const secondaryButtonClass = 'inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent border-border bg-surface text-text hover:text-accent';

function Badge({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'green' | 'amber' | 'red' | 'violet' }) {
  const tones = {
    slate: 'bg-surface-2 text-text',
    green: 'bg-success/15 text-success',
    amber: 'bg-warning/15 text-warning',
    red: 'bg-danger/15 text-danger',
    violet: 'bg-accent-soft text-accent',
  };
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

function Stat({ label, value, note }: { label: string; value: string | number; note: string }) {
  return (
    <article className={`${cardClass} p-4`}>
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-2 text-2xl font-bold tracking-tight text-text">{value}</p>
      <p className="mt-1 text-xs text-muted">{note}</p>
    </article>
  );
}

function escapeCsvCell(value: string | number) {
  let text = String(value);
  const trimmed = text.trimStart();
  if (/^[=+\-@]/.test(trimmed) || /^[\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm border-border text-muted">{children}</p>;
}

export default function HRDashboard() {
  const { isChairperson, employees: appEmployees } = useApp();
  const [activeFeature, setActiveFeature] = useState<FeatureKey | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [employees, setEmployees] = useState(SEED_EMPLOYEES);
  const [candidates, setCandidates] = useState(SEED_CANDIDATES);
  const [onboarding, setOnboarding] = useState(SEED_ONBOARDING);
  const [attendance, setAttendance] = useState(SEED_ATTENDANCE);
  const [localAttendanceRecords, setLocalAttendanceRecords] = useState<OfficeAttendanceRecord[]>([]);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);
  const [attendanceLoaded, setAttendanceLoaded] = useState(false);
  const [leaves, setLeaves] = useState(SEED_LEAVES);
  const [employeeLeaveRequests, setEmployeeLeaveRequests] = useState<LeaveRequest[]>([]);
  const [employeeLeaveError, setEmployeeLeaveError] = useState<string | null>(null);
  const [employeeLeavesLoaded, setEmployeeLeavesLoaded] = useState(false);
  const [selectedAttendanceDate, setSelectedAttendanceDate] = useState(() => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    return getLocalDateKey(yesterday);
  });
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    return new Date(yesterday.getFullYear(), yesterday.getMonth(), 1);
  });
  const [documents, setDocuments] = useState(SEED_DOCUMENTS);
  const [reviews, setReviews] = useState(SEED_REVIEWS);
  const [offboarding, setOffboarding] = useState(SEED_OFFBOARDING);
  const [announcements, setAnnouncements] = useState(SEED_ANNOUNCEMENTS);
  const [editingReview, setEditingReview] = useState<string | null>(null);
  const [expandedAttendanceGroups, setExpandedAttendanceGroups] = useState<Record<'Present' | 'Weekly Off' | 'On Leave' | 'Absent', boolean>>({
    Present: false,
    'Weekly Off': false,
    'On Leave': false,
    Absent: false,
  });

  useEffect(() => {
    if (!isChairperson) return;
    const refresh = () => {
      try {
        setLocalAttendanceRecords(readOfficeAttendanceRecords());
        setAttendanceError(null);
      } catch {
        setLocalAttendanceRecords([]);
        setAttendanceError(
          'Self-marked attendance could not be loaded from this browser. Saved data may be invalid or browser storage may be unavailable; it has not been changed.'
        );
      } finally {
        setAttendanceLoaded(true);
      }
    };
    refresh();
    window.addEventListener('storage', refresh);
    window.addEventListener(OFFICE_ATTENDANCE_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener(OFFICE_ATTENDANCE_CHANGED_EVENT, refresh);
    };
  }, [isChairperson]);

  useEffect(() => {
    if (!isChairperson) return;
    const refresh = () => {
      try {
        setEmployeeLeaveRequests(readLeaveRequests());
        setEmployeeLeaveError(null);
      } catch {
        setEmployeeLeaveRequests([]);
        setEmployeeLeaveError(
          'Employee leave requests could not be loaded from this browser. Saved data may be invalid or browser storage may be unavailable; it has not been changed.'
        );
      } finally {
        setEmployeeLeavesLoaded(true);
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === LEAVE_REQUESTS_STORAGE_KEY || event.key === null) refresh();
    };
    refresh();
    window.addEventListener('storage', handleStorage);
    window.addEventListener(LEAVE_REQUESTS_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(LEAVE_REQUESTS_CHANGED_EVENT, refresh);
    };
  }, [isChairperson]);

  useEffect(() => {
    setExpandedAttendanceGroups({
      Present: false,
      'Weekly Off': false,
      'On Leave': false,
      Absent: false,
    });
  }, [selectedAttendanceDate]);

  if (!isChairperson) {
    return (
      <main className="mx-auto max-w-2xl py-10">
        <section className={`${cardClass} p-6 sm:p-8`}>
          <div className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-warning/15 text-warning">
            <X className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-text">Founder access only</h1>
          <p className="mt-2 text-sm leading-6 text-text">
            This HR demo workspace is available to the Founder role only. No HR sample records are displayed here.
          </p>
          <p className="mt-3 text-xs leading-5 text-muted">
            This is client-side interface gating for a prototype, not secure authorization. It does not protect data or replace server-side access controls.
          </p>
          <Link href="/" className={`${secondaryButtonClass} mt-5`}>
            <ArrowLeft className="h-4 w-4" /> Back to Home
          </Link>
        </section>
      </main>
    );
  }

  const currentFeature = FEATURES.find((feature) => feature.key === activeFeature) || FEATURES[0];
  const fields: Record<FeatureKey, Field[]> = {
    employees: [
      { name: 'name', label: 'Name' }, { name: 'employeeId', label: 'Employee ID' },
      { name: 'designation', label: 'Designation' }, { name: 'department', label: 'Department' },
    ],
    recruitment: [
      { name: 'name', label: 'Candidate name' },
      { name: 'role', label: 'Job opening', type: 'select', options: ['People Analyst', 'Product Designer', 'Operations Associate'] },
      { name: 'stage', label: 'Interview stage', type: 'select', options: ['Screening', 'Interview scheduled', 'Hiring manager', 'Final review'] },
    ],
    onboarding: [
      { name: 'name', label: 'Joiner name' }, { name: 'role', label: 'Role' }, { name: 'joiningDate', label: 'Joining date', type: 'date' },
    ],
    attendance: [
      { name: 'name', label: 'Employee name' }, { name: 'date', label: 'Date', type: 'date' },
      { name: 'status', label: 'Status', type: 'select', options: ['Present', 'Absent'] },
      { name: 'hours', label: 'Hours', type: 'number', min: 0, max: 24 },
    ],
    leave: [
      { name: 'name', label: 'Employee name' }, { name: 'leaveType', label: 'Leave type', type: 'select', options: ['Annual', 'Personal', 'Sick'] },
      { name: 'dates', label: 'Dates' }, { name: 'days', label: 'Number of days', type: 'number', min: 1, max: 60 },
    ],
    documents: [
      { name: 'title', label: 'Document title' }, { name: 'type', label: 'Document type', type: 'select', options: ['Onboarding', 'Role profile', 'Policy acknowledgement', 'Other'] },
      { name: 'employee', label: 'Employee name' },
    ],
    performance: [
      { name: 'name', label: 'Employee name' }, { name: 'period', label: 'Review period' },
      { name: 'rating', label: 'Rating (1–5)', type: 'number', min: 1, max: 5 }, { name: 'notes', label: 'Review notes', type: 'textarea' },
    ],
    offboarding: [
      { name: 'name', label: 'Employee name' }, { name: 'role', label: 'Role' },
      { name: 'lastDay', label: 'Last working day', type: 'date' }, { name: 'status', label: 'Status', type: 'select', options: ['Notice period', 'In progress', 'Complete'] },
    ],
    announcements: [
      { name: 'title', label: 'Announcement title' },
      { name: 'audience', label: 'Audience', type: 'select', options: ['All teams', 'People Operations', 'Product', 'Operations'] },
      { name: 'date', label: 'Publish date', type: 'date' }, { name: 'body', label: 'Message', type: 'textarea' },
    ],
    reports: [],
  };

  const openForm = (feature: FeatureKey) => {
    setActiveFeature(feature);
    setEditingReview(null);
    setFormValues(feature === 'attendance' ? { date: '2026-12-01', status: 'Present', hours: '8' } : {});
    setFormOpen(true);
  };
  const closeForm = () => {
    setFormOpen(false);
    setEditingReview(null);
    setFormValues({});
  };
  const updateFormValue = (name: string, value: string) => setFormValues((current) => ({ ...current, [name]: value }));
  const submitForm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = formValues;
    const id = `${Date.now()}`;
    if (activeFeature === 'employees') {
      setEmployees((current) => [...current, { id, name: value.name, employeeId: value.employeeId, designation: value.designation, department: value.department }]);
    } else if (activeFeature === 'recruitment') {
      setCandidates((current) => [...current, { id, name: value.name, role: value.role, stage: value.stage }]);
    } else if (activeFeature === 'onboarding') {
      setOnboarding((current) => [...current, { id, name: value.name, role: value.role, joiningDate: value.joiningDate, checks: { identity: false, equipment: false, orientation: false } }]);
    } else if (activeFeature === 'attendance') {
      setAttendance((current) => [...current, { id, name: value.name, date: value.date, status: value.status as Attendance['status'], hours: Number(value.hours) }]);
    } else if (activeFeature === 'leave') {
      setLeaves((current) => [...current, { id, name: value.name, leaveType: value.leaveType, dates: value.dates, days: Number(value.days), status: 'Pending' }]);
    } else if (activeFeature === 'documents') {
      setDocuments((current) => [...current, { id, title: value.title, type: value.type, employee: value.employee, filename: value.filename || 'No filename selected' }]);
    } else if (activeFeature === 'performance') {
      const review = { id: editingReview || id, name: value.name, period: value.period, rating: Number(value.rating), notes: value.notes };
      setReviews((current) => editingReview ? current.map((item) => item.id === editingReview ? review : item) : [...current, review]);
    } else if (activeFeature === 'offboarding') {
      setOffboarding((current) => [...current, { id, name: value.name, role: value.role, lastDay: value.lastDay, status: value.status, checks: { handover: false, equipment: false, access: false } }]);
    } else if (activeFeature === 'announcements') {
      setAnnouncements((current) => [{ id, title: value.title, audience: value.audience, date: value.date, body: value.body }, ...current]);
    }
    closeForm();
  };

  const startReviewEdit = (review: Review) => {
    setActiveFeature('performance');
    setFormValues({ name: review.name, period: review.period, rating: String(review.rating), notes: review.notes });
    setEditingReview(review.id);
    setFormOpen(true);
  };

  const toggleOnboardingCheck = (recordId: string, key: keyof Onboarding['checks']) => {
    setOnboarding((current) => current.map((record) => record.id === recordId ? { ...record, checks: { ...record.checks, [key]: !record.checks[key] } } : record));
  };
  const toggleExitCheck = (recordId: string, key: keyof Offboarding['checks']) => {
    setOffboarding((current) => current.map((record) => record.id === recordId ? { ...record, checks: { ...record.checks, [key]: !record.checks[key] } } : record));
  };

  const renderForm = () => {
    if (!formOpen || !activeFeature || activeFeature === 'reports') return null;
    return (
      <form onSubmit={submitForm} className={`${cardClass} space-y-4 p-5`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-text">{editingReview ? 'Edit review' : `Add ${currentFeature?.title.toLowerCase()}`}</h3>
            <p className="mt-1 text-xs text-muted">Changes stay in this page session only.</p>
          </div>
          <button type="button" onClick={closeForm} aria-label="Cancel form" className="rounded-lg p-1.5 text-muted hover:bg-surface-2"><X className="h-4 w-4" /></button>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {fields[activeFeature].map((field) => (
            <label key={field.name} className={`block text-xs font-semibold text-text ${field.type === 'textarea' ? 'sm:col-span-2' : ''}`}>
              {field.label}
              {field.type === 'select' ? (
                <select required value={formValues[field.name] || ''} onChange={(event) => updateFormValue(field.name, event.target.value)} className={inputClass}>
                  <option value="" disabled>Select {field.label.toLowerCase()}</option>
                  {field.options?.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              ) : field.type === 'textarea' ? (
                <textarea required value={formValues[field.name] || ''} onChange={(event) => updateFormValue(field.name, event.target.value)} rows={3} className={inputClass} />
              ) : (
                <input required type={field.type || 'text'} min={field.min} max={field.max} step={field.type === 'number' ? 'any' : undefined} value={formValues[field.name] || ''} onChange={(event) => updateFormValue(field.name, event.target.value)} className={inputClass} />
              )}
            </label>
          ))}
          {activeFeature === 'documents' && (
            <label className="block text-xs font-semibold text-text sm:col-span-2">
              Local demo filename
              <input type="file" onChange={(event) => updateFormValue('filename', event.target.files?.[0]?.name || '')} className={`${inputClass} file:mr-3 file:rounded-lg file:border-0 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:bg-accent-soft file:text-accent`} />
              <span className="mt-1 block font-normal text-muted">Only the selected filename is shown; the file is not uploaded or stored.</span>
            </label>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t pt-4 border-border">
          <button type="button" onClick={closeForm} className={secondaryButtonClass}>Cancel</button>
          <button type="submit" className={primaryButtonClass}>{editingReview ? 'Save review' : 'Save record'}</button>
        </div>
      </form>
    );
  };

  if (!activeFeature) {
    return (
      <div className="dashboard-spotlight-stage -mx-4 -my-6 space-y-5 sm:-mx-6 lg:-mx-8 lg:-my-8">
        <PageHeader
          title="HR – Human Resources"
          subtitle="A local demo workspace for people operations and team administration."
          icon={Users}
          badge="Founder only"
          actions={<Link href="/" className={secondaryButtonClass}><ArrowLeft className="h-4 w-4" /> Back to Home</Link>}
        />
        <p className="rounded-xl border px-4 py-3 text-sm leading-6 border-accent/40 bg-surface/90 text-accent">
          Founder-only demo interface with fictional sample records. Other HR demo changes remain in page state for this session only; self-marked attendance is stored locally in this browser. This client-side UI gate is not real authorization, and browser-local storage is not secure.
        </p>
        <section aria-label="HR workspaces" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {FEATURES.map(({ key, title, description, icon: Icon }) => (
            <button key={key} type="button" onClick={() => { setActiveFeature(key); setFormOpen(false); }} className={`${cardClass} group flex min-h-28 flex-col justify-between p-3.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-accent hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:p-4`}>
              <div className="flex items-start justify-between gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent-soft text-accent"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                <ArrowRight className="mt-1 h-4 w-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden="true" />
              </div>
              <span className="mt-2.5">
                <span className="block text-base font-bold text-text">{title}</span>
                <span className="mt-1 block text-sm font-medium leading-5 text-text">{description}</span>
              </span>
            </button>
          ))}
        </section>
      </div>
    );
  }

  const today = getLocalDateKey();
  const attendanceCalendarDataAvailable =
    attendanceLoaded && employeeLeavesLoaded && !attendanceError && !employeeLeaveError;
  const getDayRoster = (dateKey: string) => {
    const presentEmployeeIds = new Set(
      localAttendanceRecords
        .filter((record) => record.date === dateKey)
        .map((record) => record.employeeId)
    );
    const requestsForDay = employeeLeaveRequests.filter(
      (request) => request.startDate <= dateKey && request.endDate >= dateKey
    );
    const approvedRequests = requestsForDay.filter((request) => request.status === 'Approved');
    const pendingRequests = requestsForDay.filter((request) => request.status === 'Pending');
    const roster = appEmployees.map((employee) => {
      const employeeApprovedRequests = approvedRequests.filter(
        (request) => request.employeeId === employee.id
      );
      const employeePendingRequests = pendingRequests.filter(
        (request) => request.employeeId === employee.id
      );
      const attendanceRecord = localAttendanceRecords.find(
        (record) => record.employeeId === employee.id && record.date === dateKey
      );
      const status = presentEmployeeIds.has(employee.id)
        ? 'Present'
        : employeeApprovedRequests.some((request) => request.leaveType === 'Weekly Off')
        ? 'Weekly Off'
        : employeeApprovedRequests.length
        ? 'On Leave'
        : 'Absent';
      return {
        employee,
        status,
        checkInTime: attendanceRecord?.checkInTime || '',
        approvedRequests: employeeApprovedRequests,
        pendingRequests: employeePendingRequests,
      };
    });
    const requests = appEmployees.flatMap((employee) =>
      pendingRequests
        .filter((request) => request.employeeId === employee.id)
        .map((request) => ({ employee, request }))
    );

    return {
      present: roster.filter((entry) => entry.status === 'Present'),
      weeklyOff: roster.filter((entry) => entry.status === 'Weekly Off'),
      onLeave: roster.filter((entry) => entry.status === 'On Leave'),
      absent: roster.filter((entry) => entry.status === 'Absent'),
      pendingRequests: requests,
    };
  };
  const selectedDayRoster =
    attendanceCalendarDataAvailable && selectedAttendanceDate <= today
      ? getDayRoster(selectedAttendanceDate)
      : null;
  const calendarYear = calendarMonth.getFullYear();
  const calendarMonthIndex = calendarMonth.getMonth();
  const calendarDayCount = new Date(calendarYear, calendarMonthIndex + 1, 0).getDate();
  const calendarStartOffset = new Date(calendarYear, calendarMonthIndex, 1).getDay();
  const isFutureMonth =
    calendarYear > new Date().getFullYear() ||
    (calendarYear === new Date().getFullYear() && calendarMonthIndex > new Date().getMonth());
  const changeCalendarMonth = (offset: number) => {
    setCalendarMonth((month) => new Date(month.getFullYear(), month.getMonth() + offset, 1));
  };
  const formatAttendanceDate = (dateKey: string) => {
    const [year, month, day] = dateKey.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  };
  const handleSelectedDateChange = (dateKey: string) => {
    if (!dateKey || dateKey > today) return;
    const [year, month, day] = dateKey.split('-').map(Number);
    const parsed = new Date(year, month - 1, day);
    if (
      !Number.isFinite(parsed.getTime()) ||
      getLocalDateKey(parsed) !== dateKey
    ) return;
    setSelectedAttendanceDate(dateKey);
    setExpandedAttendanceGroups({
      Present: false,
      'Weekly Off': false,
      'On Leave': false,
      Absent: false,
    });
    setCalendarMonth(new Date(year, month - 1, 1));
  };
  const downloadSelectedDateReport = () => {
    if (!selectedDayRoster || !attendanceCalendarDataAvailable || selectedAttendanceDate > today) return;

    const formatLeaveDetails = (
      approvedRequests: LeaveRequest[],
      pendingLeaveRequests: LeaveRequest[]
    ) => {
      const approved = approvedRequests.map((request) =>
        `${request.leaveType}${request.portion ? ` (${request.portion})` : ''}: ${request.startDate}${request.endDate !== request.startDate ? `–${request.endDate}` : ''}`
      );
      const pending = pendingLeaveRequests.map((request) =>
        `${request.leaveType}${request.portion ? ` (${request.portion})` : ''}: ${request.startDate}${request.endDate !== request.startDate ? `–${request.endDate}` : ''}`
      );
      return [
        approved.length ? `Approved — ${approved.join('; ')}` : '',
        pending.length ? `Pending — ${pending.join('; ')}` : '',
      ].filter(Boolean).join(' | ');
    };

    const rows: Array<Array<string | number>> = [
      ['Report', 'Selected-date HR attendance'],
      ['Date', selectedAttendanceDate],
      [],
      ['Metric', 'Value'],
      ['Total Employees', appEmployees.length],
      ['Present', selectedDayRoster.present.length],
      ['On Leave', selectedDayRoster.onLeave.length],
      ['Weekly Off', selectedDayRoster.weeklyOff.length],
      ['Absent', selectedDayRoster.absent.length],
      [],
      ['Name', 'Employee ID', 'Status', 'Check-in Time', 'Leave Details', 'Leave Status'],
      ...selectedDayRoster.present
        .concat(selectedDayRoster.weeklyOff)
        .concat(selectedDayRoster.onLeave)
        .concat(selectedDayRoster.absent)
        .map((entry) => {
          const leaveDetails = formatLeaveDetails(entry.approvedRequests, entry.pendingRequests);
          const leaveStatus = [
            entry.approvedRequests.length ? 'Approved' : '',
            entry.pendingRequests.length ? 'Pending' : '',
          ].filter(Boolean).join(', ');
          return [
            entry.employee.name,
            entry.employee.permanentId || entry.employee.id,
            entry.status,
            entry.checkInTime,
            leaveDetails,
            leaveStatus,
          ];
        }),
    ];
    const csv = '\ufeff' + rows
      .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
      .join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = `hr-attendance-${selectedAttendanceDate}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  };
  const downloadDisabledReason =
    !attendanceLoaded || !employeeLeavesLoaded
      ? 'Loading attendance and leave data.'
      : !attendanceCalendarDataAvailable
      ? 'Download unavailable: browser-local attendance or leave data could not be read.'
      : selectedAttendanceDate > today
      ? 'Download unavailable: choose today or a past date.'
      : selectedDayRoster
      ? ''
      : 'Download unavailable for this date.';
  const localAttendanceAsDemo: Array<Attendance & { checkInTime?: string }> = localAttendanceRecords
    .filter((record) => record.date === today)
    .map((record) => ({
      id: `local-${record.employeeId}-${record.date}`,
      name: record.employeeName,
      date: record.date,
      status: 'Present',
      hours: 0,
      checkInTime: record.checkInTime,
    }));
  const combinedAttendance: Array<Attendance & { checkInTime?: string }> = [
    ...attendance.filter((record) => !localAttendanceAsDemo.some((local) => local.name === record.name)),
    ...localAttendanceAsDemo,
  ];
  const deptCounts = employees.reduce<Record<string, number>>((summary, employee) => {
    summary[employee.department] = (summary[employee.department] || 0) + 1;
    return summary;
  }, {});
  const statusTone = (status: string): 'green' | 'amber' | 'red' | 'slate' => status === 'Approved' || status === 'Present' || status === 'Complete' ? 'green' : status === 'Pending' || status === 'In progress' || status === 'Notice period' ? 'amber' : status === 'Declined' || status === 'Absent' ? 'red' : 'slate';
  const updateCandidateStage = (id: string, stage: string) => setCandidates((current) => current.map((item) => item.id === id ? { ...item, stage } : item));
  const updateAttendance = (id: string, updates: Partial<Pick<Attendance, 'status' | 'hours'>>) => setAttendance((current) => current.map((item) => item.id === id ? { ...item, ...updates } : item));
  const updateLeave = (id: string, status: Leave['status']) => setLeaves((current) => current.map((item) => item.id === id ? { ...item, status } : item));
  const updateEmployeeLeave = (id: string, status: LeaveStatus) => {
    try {
      const currentRequests = readLeaveRequests();
      const nextRequests = currentRequests.map((request) => request.id === id ? { ...request, status } : request);
      writeLeaveRequests(nextRequests);
      setEmployeeLeaveRequests(nextRequests);
      setEmployeeLeaveError(null);
    } catch {
      setEmployeeLeaveError(
        'The employee request status could not be saved in this browser. Check browser storage availability and try again.'
      );
    }
  };
  const updateExitStatus = (id: string, status: string) => setOffboarding((current) => current.map((item) => item.id === id ? { ...item, status } : item));

  return (
    <div className="hr-feature-workspace space-y-5">
      <PageHeader
        title={currentFeature.title}
        subtitle="Fictional demo workspace · self-marked attendance persists in this browser"
        icon={currentFeature.icon}
        actions={
          <>
            <button type="button" onClick={() => { setActiveFeature(null); closeForm(); }} className={secondaryButtonClass}><ArrowLeft className="h-4 w-4" /> Back to HR overview</button>
            <Link href="/" className={secondaryButtonClass}><ArrowLeft className="h-4 w-4" /> Back to Home</Link>
          </>
        }
      />
      {attendanceError && (
        <p role="alert" className="rounded-xl border px-4 py-3 text-sm border-danger/30 bg-danger/15 text-danger">
          {attendanceError}
        </p>
      )}
      {employeeLeaveError && (
        <p role="alert" className="rounded-xl border px-4 py-3 text-sm border-danger/30 bg-danger/15 text-danger">
          {employeeLeaveError}
        </p>
      )}
      {renderForm()}

      {activeFeature === 'employees' && (
        <section className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-sm font-bold text-text">Employee directory</h2><p className="mt-1 text-xs text-muted">Sample profile details only.</p></div>
            <button type="button" onClick={() => openForm('employees')} className={primaryButtonClass}>Add profile</button>
          </div>
          {employees.length ? <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm">
            <thead className="border-b text-xs text-muted border-border"><tr>{['Name', 'Employee ID', 'Designation', 'Department'].map((label) => <th key={label} className="px-3 py-3 font-semibold">{label}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">{employees.map((employee) => <tr key={employee.id} className="text-text">{[employee.name, employee.employeeId, employee.designation, employee.department].map((value) => <td key={value} className="px-3 py-3">{value}</td>)}</tr>)}</tbody>
          </table></div> : <EmptyState>No sample employee profiles yet.</EmptyState>}
        </section>
      )}

      {activeFeature === 'recruitment' && (
        <div className="space-y-4">
          <section className={`${cardClass} p-4 sm:p-5`}>
            <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="text-sm font-bold text-text">Open roles</h2><p className="mt-1 text-xs text-muted">Fictional hiring pipeline examples.</p></div><Badge tone="violet">3 openings</Badge></div>
            <div className="grid gap-3 sm:grid-cols-3">{['People Analyst', 'Product Designer', 'Operations Associate'].map((role) => <article key={role} className="rounded-xl p-3 bg-surface-2/60"><p className="text-sm font-semibold text-text">{role}</p><p className="mt-1 text-xs text-muted">Full-time · Sample opening</p></article>)}</div>
          </section>
          <section className={`${cardClass} p-4 sm:p-5`}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-sm font-bold text-text">Candidates</h2><button type="button" onClick={() => openForm('recruitment')} className={primaryButtonClass}>Add candidate</button></div>
            {candidates.length ? <div className="space-y-2">{candidates.map((candidate) => <article key={candidate.id} className="flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center border-border"><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-text">{candidate.name}</p><p className="mt-0.5 text-xs text-muted">{candidate.role}</p></div><select aria-label={`Interview stage for ${candidate.name}`} value={candidate.stage} onChange={(event) => updateCandidateStage(candidate.id, event.target.value)} className={`${inputClass} mt-0 sm:w-52`}><option>Screening</option><option>Interview scheduled</option><option>Hiring manager</option><option>Final review</option></select></article>)}</div> : <EmptyState>No candidates have been added.</EmptyState>}
          </section>
        </div>
      )}

      {activeFeature === 'onboarding' && (
        <section className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-bold text-text">Joiners and checklist</h2><p className="mt-1 text-xs text-muted">Mark demo onboarding steps as they are completed.</p></div><button type="button" onClick={() => openForm('onboarding')} className={primaryButtonClass}>Add joiner</button></div>
          {onboarding.length ? <div className="space-y-3">{onboarding.map((record) => <article key={record.id} className="rounded-xl border p-4 border-border"><div className="flex flex-wrap justify-between gap-2"><div><h3 className="text-sm font-semibold text-text">{record.name}</h3><p className="mt-1 text-xs text-muted">{record.role} · Joining {record.joiningDate}</p></div><Badge tone={Object.values(record.checks).every(Boolean) ? 'green' : 'amber'}>{Object.values(record.checks).filter(Boolean).length}/3 complete</Badge></div><div className="mt-4 grid gap-2 sm:grid-cols-3">{([{ key: 'identity', label: 'Identity check' }, { key: 'equipment', label: 'Equipment ready' }, { key: 'orientation', label: 'Orientation' }] as const).map(({ key, label }) => <label key={key} className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs bg-surface-2/60 text-text"><input type="checkbox" checked={record.checks[key]} onChange={() => toggleOnboardingCheck(record.id, key)} className="accent-accent" />{label}</label>)}</div></article>)}</div> : <EmptyState>No upcoming joiners.</EmptyState>}
        </section>
      )}

      {activeFeature === 'attendance' && (
        <section className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-bold text-text">Daily attendance</h2><p className="mt-1 text-xs text-muted">Edit sample attendance and hours directly.</p></div><button type="button" onClick={() => openForm('attendance')} className={primaryButtonClass}>Add attendance</button></div>
          {!attendanceLoaded ? <p role="status" className="text-sm text-muted">Loading attendance data…</p> : combinedAttendance.length ? <div className="space-y-2">{combinedAttendance.map((record) => {
            const isSelfMarked = record.id.startsWith('local-');
            return (
              <article key={record.id} className="grid gap-3 rounded-xl border p-3 sm:grid-cols-[1fr_auto_auto] sm:items-center border-border">
                <div>
                  <p className="text-sm font-semibold text-text">{record.name}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {record.date}{record.checkInTime ? ` · Checked in ${record.checkInTime}` : ''}
                  </p>
                </div>
                {isSelfMarked ? (
                  <Badge tone="green">Present · self-marked</Badge>
                ) : (
                  <select aria-label={`Attendance status for ${record.name}`} value={record.status} onChange={(event) => updateAttendance(record.id, { status: event.target.value as Attendance['status'], hours: event.target.value === 'Absent' ? 0 : record.hours })} className={`${inputClass} mt-0 sm:w-36`}><option>Present</option><option>Absent</option></select>
                )}
                {isSelfMarked ? (
                  <span className="text-xs font-medium text-muted">Browser record</span>
                ) : (
                  <label className="text-xs font-medium text-muted">Hours<input aria-label={`Hours worked by ${record.name}`} type="number" min="0" max="24" step="0.5" value={record.hours} onChange={(event) => updateAttendance(record.id, { hours: Number(event.target.value) })} className={`${inputClass} mt-1 w-full sm:w-24`} /></label>
                )}
              </article>
            );
          })}</div> : attendanceError ? null : <EmptyState>No attendance entries yet.</EmptyState>}
        </section>
      )}

      {activeFeature === 'leave' && (
        <div className="space-y-4">
          <section className={`${cardClass} p-4 sm:p-5`}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-bold text-text">Leave applications</h2><p className="mt-1 text-xs text-muted">Review demo requests; no sensitive leave details included.</p></div><button type="button" onClick={() => openForm('leave')} className={primaryButtonClass}>Add request</button></div>
            {leaves.length ? <div className="space-y-2">{leaves.map((leave) => <article key={leave.id} className="flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center border-border"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-text">{leave.name}</p><Badge tone={statusTone(leave.status)}>{leave.status}</Badge></div><p className="mt-1 text-xs text-muted">{leave.leaveType} · {leave.dates} · {leave.days} {leave.days === 1 ? 'day' : 'days'}</p></div>{leave.status === 'Pending' && <div className="flex gap-2"><button type="button" onClick={() => updateLeave(leave.id, 'Approved')} className={`${secondaryButtonClass} text-success`}>Approve</button><button type="button" onClick={() => updateLeave(leave.id, 'Declined')} className={`${secondaryButtonClass} text-danger`}>Decline</button></div>}</article>)}</div> : <EmptyState>No leave applications have been recorded.</EmptyState>}
          </section>
          <section className={`${cardClass} p-4 sm:p-5`}>
            <div className="mb-4">
              <h2 className="text-sm font-bold text-text">Paid leave balances</h2>
              <p className="mt-1 text-xs text-muted">Uses each employee&apos;s joining date and approved browser-local requests.</p>
            </div>
            {employeeLeaveError ? (
              <p className="text-sm text-danger">Balances may be incomplete because browser-local leave requests could not be loaded.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {appEmployees.map((employee) => {
                  const status = getPaidLeaveStatus(employee.joiningDate, employee.id, employeeLeaveRequests, new Date());
                  return (
                    <article key={employee.id} className="rounded-xl border p-3 border-border">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-text">{employee.name}</p>
                          <p className="mt-0.5 text-[11px] text-muted">
                            Joined {employee.joiningDate ? new Date(`${employee.joiningDate}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Not provided'}
                          </p>
                        </div>
                        <Badge tone={status.isEligible ? 'green' : 'amber'}>
                          {status.isEligible ? 'Eligible' : status.joiningDate ? 'Probation' : 'Missing date'}
                        </Badge>
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                        <div><p className="text-muted">Available</p><p className="mt-1 font-bold text-text">{status.remainingDays}</p></div>
                        <div><p className="text-muted">Approved</p><p className="mt-1 font-bold text-text">{status.approvedPaidDays}</p></div>
                        <div><p className="text-muted">Pending</p><p className="mt-1 font-bold text-text">{status.pendingPaidDays}</p></div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          <section className={`${cardClass} p-4 sm:p-5`}>
            <div className="mb-4">
              <h2 className="text-sm font-bold text-text">Employee-submitted requests</h2>
              <p className="mt-1 text-xs text-muted">Requests submitted through My Leave in this browser.</p>
            </div>
            {!employeeLeavesLoaded ? (
              <p role="status" className="text-sm text-muted">Loading employee requests…</p>
            ) : employeeLeaveError ? (
              <p className="text-sm text-danger">Employee requests are unavailable until browser storage can be read.</p>
            ) : employeeLeaveRequests.length ? (
              <div className="space-y-2">
                {employeeLeaveRequests.map((request) => (
                  <article key={request.id} className="flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center border-border">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-text">{request.employeeName}</p>
                        <Badge tone={statusTone(request.status)}>{request.status}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        {request.leaveType} · {request.startDate}{request.endDate !== request.startDate ? ` – ${request.endDate}` : ''}
                        {request.portion ? ` · ${request.portion}` : ''}
                        {' · '}{getLeaveRequestDays(request)} {getLeaveRequestDays(request) === 1 ? 'day' : 'days'}
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-text">{request.reason}</p>
                    </div>
                    {request.status === 'Pending' && (
                      <div className="flex gap-2">
                        <button type="button" onClick={() => updateEmployeeLeave(request.id, 'Approved')} className={`${secondaryButtonClass} text-success`}>Approve</button>
                        <button type="button" onClick={() => updateEmployeeLeave(request.id, 'Declined')} className={`${secondaryButtonClass} text-danger`}>Decline</button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState>No employee-submitted leave requests yet.</EmptyState>
            )}
          </section>
        </div>
      )}

      {activeFeature === 'documents' && (
        <section className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-bold text-text">Document register</h2><p className="mt-1 text-xs text-muted">Metadata and filenames only—no files are uploaded or securely stored.</p></div><button type="button" onClick={() => openForm('documents')} className={primaryButtonClass}>Add document</button></div>
          {documents.length ? <div className="divide-y divide-border">{documents.map((document) => <article key={document.id} className="flex flex-col gap-2 py-3 first:pt-0 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-semibold text-text">{document.title}</p><p className="mt-1 text-xs text-muted">{document.type} · {document.employee}</p></div><code className="break-all rounded-lg px-2.5 py-1.5 text-xs bg-surface-2 text-text">{document.filename}</code></article>)}</div> : <EmptyState>No document metadata has been added.</EmptyState>}
        </section>
      )}

      {activeFeature === 'performance' && (
        <section className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-bold text-text">Appraisal and review notes</h2><p className="mt-1 text-xs text-muted">Demo ratings and notes; do not enter sensitive information.</p></div><button type="button" onClick={() => openForm('performance')} className={primaryButtonClass}>Add review</button></div>
          {reviews.length ? <div className="space-y-2">{reviews.map((review) => <article key={review.id} className="flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-start border-border"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-text">{review.name}</p><Badge tone="violet">{review.rating}/5</Badge></div><p className="mt-1 text-xs text-muted">{review.period}</p><p className="mt-2 text-sm leading-5 text-text">{review.notes}</p></div><button type="button" onClick={() => startReviewEdit(review)} className={secondaryButtonClass}>Edit review</button></article>)}</div> : <EmptyState>No appraisal records yet.</EmptyState>}
        </section>
      )}

      {activeFeature === 'offboarding' && (
        <section className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-bold text-text">Resignation and exit checklist</h2><p className="mt-1 text-xs text-muted">Fictional notice details with editable checklist progress.</p></div><button type="button" onClick={() => openForm('offboarding')} className={primaryButtonClass}>Add exit record</button></div>
          {offboarding.length ? <div className="space-y-3">{offboarding.map((record) => <article key={record.id} className="rounded-xl border p-4 border-border"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-sm font-semibold text-text">{record.name} · {record.role}</h3><p className="mt-1 text-xs text-muted">Notice period ends {record.lastDay}</p></div><select aria-label={`Offboarding status for ${record.name}`} value={record.status} onChange={(event) => updateExitStatus(record.id, event.target.value)} className={`${inputClass} mt-0 w-40`}><option>Notice period</option><option>In progress</option><option>Complete</option></select></div><div className="mt-4 grid gap-2 sm:grid-cols-3">{([{ key: 'handover', label: 'Knowledge handover' }, { key: 'equipment', label: 'Equipment returned' }, { key: 'access', label: 'Access closed' }] as const).map(({ key, label }) => <label key={key} className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs bg-surface-2/60 text-text"><input type="checkbox" checked={record.checks[key]} onChange={() => toggleExitCheck(record.id, key)} className="accent-accent" />{label}</label>)}</div></article>)}</div> : <EmptyState>No exit records have been added.</EmptyState>}
        </section>
      )}

      {activeFeature === 'announcements' && (
        <section className={`${cardClass} p-4 sm:p-5`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-bold text-text">Company notices</h2><p className="mt-1 text-xs text-muted">Short internal demo announcements.</p></div><button type="button" onClick={() => openForm('announcements')} className={primaryButtonClass}>Add notice</button></div>
          {announcements.length ? <div className="space-y-3">{announcements.map((announcement) => <article key={announcement.id} className="rounded-xl border p-4 border-border"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-text">{announcement.title}</h3><Badge>{announcement.audience}</Badge></div><p className="mt-1 text-xs text-muted">{announcement.date}</p><p className="mt-3 text-sm leading-6 text-text">{announcement.body}</p></article>)}</div> : <EmptyState>No announcements yet.</EmptyState>}
        </section>
      )}

      {activeFeature === 'reports' && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {selectedDayRoster ? (
              <>
                <Stat label="Total Employees" value={appEmployees.length} note={formatAttendanceDate(selectedAttendanceDate)} />
                <Stat label="Present" value={selectedDayRoster.present.length} note="Recorded mark for selected date" />
                <Stat label="On Leave" value={selectedDayRoster.onLeave.length} note="Approved leave, excluding weekly off" />
                <Stat label="Weekly Off" value={selectedDayRoster.weeklyOff.length} note="Approved weekly off" />
                <Stat label="Absent" value={selectedDayRoster.absent.length} note="No mark and no approved leave" />
              </>
            ) : (
              <>
                <Stat label="Total Employees" value="—" note={formatAttendanceDate(selectedAttendanceDate)} />
                <Stat label="Present" value="—" note="Unavailable for selected date" />
                <Stat label="On Leave" value="—" note="Unavailable for selected date" />
                <Stat label="Weekly Off" value="—" note="Unavailable for selected date" />
                <Stat label="Absent" value="—" note="Unavailable for selected date" />
              </>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className={`${cardClass} p-4 sm:p-5`}><h2 className="text-sm font-bold text-text">Employee strength by department</h2><p className="mt-1 text-xs text-muted">Calculated from local demo profiles.</p><div className="mt-4 space-y-3">{Object.entries(deptCounts).length ? Object.entries(deptCounts).map(([department, count]) => <div key={department} className="flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 bg-surface-2/60"><span className="text-sm text-text">{department}</span><Badge tone="violet">{count}</Badge></div>) : <EmptyState>No department data available.</EmptyState>}</div></section>
            <section className={`${cardClass} p-4 sm:p-5`}><h2 className="text-sm font-bold text-text">Selected-date roster</h2><p className="mt-1 text-xs text-muted">{formatAttendanceDate(selectedAttendanceDate)}</p><div className="mt-4 space-y-3">{selectedDayRoster ? ([{ label: 'Present', count: selectedDayRoster.present.length, tone: 'green' }, { label: 'On leave', count: selectedDayRoster.onLeave.length, tone: 'violet' }, { label: 'Weekly off', count: selectedDayRoster.weeklyOff.length, tone: 'slate' }, { label: 'Absent', count: selectedDayRoster.absent.length, tone: 'amber' }, { label: 'Pending requests', count: selectedDayRoster.pendingRequests.length, tone: 'violet' }] as const).map((item) => <div key={item.label} className="flex items-center justify-between rounded-lg px-3 py-2.5 bg-surface-2/60"><span className="text-sm text-text">{item.label}</span><Badge tone={item.tone}>{item.count}</Badge></div>) : <EmptyState>Selected-date counts are unavailable.</EmptyState>}</div></section>
          </div>
          <section className={`${cardClass} p-4 sm:p-5`} aria-labelledby="day-wise-attendance-heading">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="day-wise-attendance-heading" className="text-sm font-bold text-text">Day-wise attendance</h2>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Actual app employees and browser-local self-marked attendance. Present marks take precedence over approved leave; pending requests are listed separately.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <label className="block text-xs font-semibold text-text" htmlFor="attendance-report-date">
                  Report date
                  <input
                    id="attendance-report-date"
                    type="date"
                    max={today}
                    value={selectedAttendanceDate}
                    onChange={(event) => handleSelectedDateChange(event.target.value)}
                    aria-describedby="attendance-report-date-help"
                    className="mt-1 block min-w-44 rounded-xl border px-3 py-2 text-sm outline-none transition focus:ring-2 border-border bg-bg text-text focus:ring-accent/30"
                  />
                </label>
                <button
                  type="button"
                  onClick={downloadSelectedDateReport}
                  disabled={Boolean(downloadDisabledReason)}
                  title={downloadDisabledReason || `Download report for ${selectedAttendanceDate}`}
                  aria-describedby="attendance-report-date-help"
                  className={primaryButtonClass}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download report
                </button>
              </div>
              <p id="attendance-report-date-help" className="w-full text-xs text-muted">
                {downloadDisabledReason || `CSV report for ${formatAttendanceDate(selectedAttendanceDate)}.`}
              </p>
            </div>
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-text">Attendance calendar</h3>
                  <div role="group" aria-label="Calendar month navigation" className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => changeCalendarMonth(-1)}
                      aria-label="Previous month"
                      className="grid h-9 w-9 place-items-center rounded-lg border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent border-border text-text hover:text-accent"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <p aria-live="polite" className="min-w-32 text-center text-sm font-semibold text-text">
                      {calendarMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                    </p>
                    <button
                      type="button"
                      onClick={() => changeCalendarMonth(1)}
                      aria-label="Next month"
                      disabled={isFutureMonth || (calendarYear === new Date().getFullYear() && calendarMonthIndex === new Date().getMonth())}
                      className="grid h-9 w-9 place-items-center rounded-lg border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40 border-border text-text hover:text-accent"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wide text-muted" aria-hidden="true">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span key={day} className="py-1">{day}</span>)}
                </div>
                <div className="grid grid-cols-7 gap-1" aria-label="Attendance calendar dates">
                  {Array.from({ length: calendarStartOffset }, (_, index) => (
                    <span key={`empty-${index}`} aria-hidden="true" className="min-h-[76px]" />
                  ))}
                  {Array.from({ length: calendarDayCount }, (_, index) => {
                    const date = new Date(calendarYear, calendarMonthIndex, index + 1);
                    const dateKey = getLocalDateKey(date);
                    const isFutureDate = dateKey > today;
                    const isSelected = dateKey === selectedAttendanceDate;
                    const dayRoster = !isFutureDate && attendanceCalendarDataAvailable ? getDayRoster(dateKey) : null;
                    const dayCountsLabel = dayRoster
                      ? `, ${dayRoster.present.length} present, ${dayRoster.weeklyOff.length} weekly off, ${dayRoster.onLeave.length} on leave, ${dayRoster.absent.length} absent`
                      : '';
                    return (
                      <button
                        key={dateKey}
                        type="button"
                        onClick={() => {
                          setSelectedAttendanceDate(dateKey);
                          setExpandedAttendanceGroups({
                            Present: false,
                            'Weekly Off': false,
                            'On Leave': false,
                            Absent: false,
                          });
                        }}
                        disabled={isFutureDate}
                        aria-label={`${formatAttendanceDate(dateKey)}${dayCountsLabel}${isFutureDate ? ', future date not selectable' : ''}`}
                        aria-pressed={isSelected}
                        aria-current={dateKey === today ? 'date' : undefined}
                        className={`min-h-[76px] min-w-0 rounded-lg border p-1 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                          isSelected
                            ? 'ring-1 border-accent bg-accent-soft ring-accent/30'
                            : isFutureDate
                            ? 'cursor-not-allowed border-border bg-bg/40 text-bg'
                            : 'border-border bg-surface text-text hover:border-accent'
                        }`}
                      >
                        <span className="block text-xs font-semibold">{index + 1}</span>
                        {dayRoster && (
                          <span aria-hidden="true" className="mt-1 grid grid-cols-2 gap-x-0.5 gap-y-0.5 text-[9px] leading-3">
                            <span className="truncate font-semibold text-success">P{dayRoster.present.length}</span>
                            <span className="truncate font-semibold text-info">W{dayRoster.weeklyOff.length}</span>
                            <span className="truncate font-semibold text-accent">L{dayRoster.onLeave.length}</span>
                            <span className="truncate font-semibold text-danger">A{dayRoster.absent.length}</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted" aria-label="Calendar status legend">
                  <span><span className="font-bold text-success">P</span> Present</span>
                  <span><span className="font-bold text-info">W</span> Weekly Off</span>
                  <span><span className="font-bold text-accent">L</span> On Leave</span>
                  <span><span className="font-bold text-danger">A</span> Absent</span>
                </div>
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-text">Selected day</h3>
                <p aria-live="polite" className="mt-1 text-xs text-muted">{formatAttendanceDate(selectedAttendanceDate)}</p>
                {!attendanceLoaded || !employeeLeavesLoaded ? (
                  <p role="status" className="mt-4 rounded-lg px-3 py-3 text-sm bg-surface-2/60 text-text">Loading attendance and leave data…</p>
                ) : !attendanceCalendarDataAvailable ? (
                  <p role="alert" className="mt-4 rounded-lg border px-3 py-3 text-sm leading-5 border-danger/30 bg-danger/15 text-danger">The day-wise report is unavailable because browser-local attendance or leave data could not be read. Counts are withheld so missing data is not reported as absence.</p>
                ) : !selectedDayRoster ? (
                  <p role="alert" className="mt-4 rounded-lg border px-3 py-3 text-sm border-warning/30 bg-warning/15 text-warning">Future dates cannot be reported.</p>
                ) : (
                  <>
                    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <div className="rounded-lg border px-3 py-2 border-border bg-surface-2/60">
                        <p className="text-[11px] font-medium text-muted">Total employees</p>
                        <p className="mt-1 text-lg font-bold text-text">{appEmployees.length}</p>
                      </div>
                      <div className="rounded-lg border px-3 py-2 border-danger/30 bg-danger/15">
                        <p className="text-[11px] font-medium text-danger">Absent</p>
                        <p className="mt-1 text-lg font-bold text-danger">{selectedDayRoster.absent.length}</p>
                      </div>
                      <div className="rounded-lg border px-3 py-2 border-success/30 bg-success/15">
                        <p className="text-[11px] font-medium text-success">Present</p>
                        <p className="mt-1 text-lg font-bold text-success">{selectedDayRoster.present.length}</p>
                      </div>
                      <div className="rounded-lg border px-3 py-2 border-info/30 bg-info/15">
                        <p className="text-[11px] font-medium text-info">Weekly Off</p>
                        <p className="mt-1 text-lg font-bold text-info">{selectedDayRoster.weeklyOff.length}</p>
                      </div>
                      <div className="rounded-lg border px-3 py-2 border-accent/50 bg-accent-soft">
                        <p className="text-[11px] font-medium text-accent">On Leave</p>
                        <p className="mt-1 text-lg font-bold text-accent">{selectedDayRoster.onLeave.length}</p>
                      </div>
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        {([
                          { label: 'Present', tone: 'green', entries: selectedDayRoster.present },
                          { label: 'Weekly Off', tone: 'slate', entries: selectedDayRoster.weeklyOff },
                          { label: 'On Leave', tone: 'violet', entries: selectedDayRoster.onLeave },
                          { label: 'Absent', tone: 'red', entries: selectedDayRoster.absent },
                        ] as const).map(({ label, tone, entries }) => (
                          <section key={label} className="rounded-lg border p-3 border-border" aria-label={`${label} employees`}>
                            <h4>
                              <button
                                type="button"
                                onClick={() => setExpandedAttendanceGroups((current) => ({ ...current, [label]: !current[label] }))}
                                aria-expanded={expandedAttendanceGroups[label]}
                                aria-controls={`attendance-group-${label.toLowerCase().replace(/\s+/g, '-')}`}
                                aria-label={`${expandedAttendanceGroups[label] ? 'Collapse' : 'Expand'} ${label} employees, ${entries.length} ${entries.length === 1 ? 'employee' : 'employees'}`}
                                className="flex w-full items-center justify-between gap-2 rounded-md text-left text-xs font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 text-text hover:text-accent dark:focus-visible:ring-offset-surface"
                              >
                                <span>{label}</span>
                                <span className="flex items-center gap-1.5">
                                  <Badge tone={tone}>{entries.length}</Badge>
                                  <ChevronDown
                                    className={`h-3.5 w-3.5 transition-transform ${expandedAttendanceGroups[label] ? 'rotate-180' : ''}`}
                                    aria-hidden="true"
                                  />
                                </span>
                              </button>
                            </h4>
                            <div id={`attendance-group-${label.toLowerCase().replace(/\s+/g, '-')}`} hidden={!expandedAttendanceGroups[label]} className="mt-2">
                              {entries.length ? (
                                <ul className="space-y-2">
                                  {entries.map(({ employee }) => (
                                    <li key={employee.id} className="min-w-0 border-t pt-2 first:border-0 first:pt-0 border-border">
                                      <p className="truncate text-xs font-medium text-text">{employee.name}</p>
                                      <p className="mt-0.5 break-all text-[10px] text-muted">Employee ID: {employee.id}</p>
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-[11px] text-muted">No employees</p>
                              )}
                            </div>
                          </section>
                        ))}
                    </div>
                    <section className="mt-4 rounded-lg border p-3 border-warning/30 bg-warning/15" aria-label="Pending leave requests">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-warning">Pending requests · not counted as approved leave</h4>
                        <Badge tone="amber">{selectedDayRoster.pendingRequests.length}</Badge>
                      </div>
                      {selectedDayRoster.pendingRequests.length ? (
                        <ul className="mt-2 space-y-2">
                          {selectedDayRoster.pendingRequests.map(({ employee, request }) => (
                            <li key={request.id} className="border-t pt-2 first:border-0 first:pt-0 border-warning/30">
                              <p className="text-xs font-medium text-text">{employee.name} · {request.leaveType}</p>
                              <p className="mt-0.5 break-words text-[11px] text-muted">
                                {employee.permanentId || employee.id} · {request.startDate}{request.endDate !== request.startDate ? ` – ${request.endDate}` : ''}
                                {request.portion ? ` · ${request.portion}` : ''}
                              </p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-[11px] text-muted">No pending requests cover this date.</p>
                      )}
                    </section>
                  </>
                )}
              </div>
            </div>
          </section>
          <section className={`${cardClass} p-4 sm:p-5`}>
            <h2 className="text-sm font-bold text-text">Employee-submitted leave requests</h2>
            <p className="mt-1 text-xs text-muted">Includes current browser-local requests and their latest status.</p>
            <div className="mt-4 space-y-2">
              {!employeeLeavesLoaded ? (
                <p role="status" className="text-sm text-muted">Loading employee requests…</p>
              ) : employeeLeaveError ? (
                <p className="text-sm text-danger">Employee requests are unavailable until browser storage can be read.</p>
              ) : employeeLeaveRequests.length ? employeeLeaveRequests.map((request) => (
                <div key={request.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2.5 bg-surface-2/60">
                  <span className="text-sm text-text">{request.employeeName} · {request.leaveType} · {request.startDate}{request.endDate !== request.startDate ? ` – ${request.endDate}` : ''}</span>
                  <Badge tone={statusTone(request.status)}>{request.status}</Badge>
                </div>
              )) : (
                <EmptyState>No employee-submitted leave requests yet.</EmptyState>
              )}
            </div>
          </section>
          <p className="rounded-xl border px-4 py-3 text-xs leading-5 border-border bg-surface text-muted">Reports contain only high-level fictional headcount, attendance and leave summaries. No payroll or salary information is included.</p>
        </section>
      )}
      <p className="text-center text-[11px] leading-5 text-muted">Demo content only. Client-side UI gating is not secure authorization; do not enter real personal data.</p>
    </div>
  );
}
