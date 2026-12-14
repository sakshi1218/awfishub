'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Building2, CalendarDays, Clock3, Loader2, LockKeyhole, Users } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { identityHolds } from '@/lib/session-identity-client';
import { EMPLOYEE_DIRECTORY_CHANGED_EVENT } from '@/lib/employee-management';
import { PageHeader } from '@/components/shared/PageHeader';
import Link from 'next/link';
import { summarizeMonthlyAttendance, type MonthlyAttendanceRecord, type MonthlyAttendanceSummary } from '@/lib/attendance-monthly-report';
import { buildMonthlyLeaveReport } from '@/lib/hr-leave-reports';

type Employee = { id: string; name: string; employeeId: string; designation: string; status: string; joiningDate?: string; department: { id: string; name: string } | null };
type Leave = { id: string; employeeId: string; status: string; employee: { id: string; employeeId: string; name: string; departmentId: string | null }; leaveNumber: string; leaveType: string; leaveTypeLabel: string; startDate: string; endDate: string; halfDayPortion: string | null; totalDays: number; currentStage: string | null; reason: string };
type Holiday = { id: string; name: string; date: string; type: string | null };
type Correction = { id: string; employee: { name: string }; workDate: string; status: string; kind: string; createdAt: string };
type Onboarding = { id: string; name: string; employeeId: string; status: string; accessReadiness: string; invitationStatus: string };
type Section<T> = { loading: boolean; error: string | null; denied: boolean; items: T[]; count: number | null };

const card = 'rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#383b35] dark:bg-[#20221f]';
const emptySection = <T,>(): Section<T> => ({ loading: true, error: null, denied: false, items: [], count: null });

async function readItems<T>(url: string): Promise<{ items: T[]; count: number }> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error = typeof body?.error === 'string' ? body.error : 'This data could not be loaded.';
    throw Object.assign(new Error(error), { status: response.status });
  }
  if (Array.isArray(body)) return { items: body as T[], count: body.length };
  if (Array.isArray(body?.items)) return { items: body.items as T[], count: Number.isInteger(body.total) ? body.total : body.items.length };
  throw new Error('The server returned an unexpected response.');
}

async function readAllItems<T>(url: string): Promise<T[]> {
  const parsed = new URL(url, window.location.origin);
  parsed.searchParams.set('page', '1');
  parsed.searchParams.set('pageSize', '100');
  const first = await readItems<T>(`${parsed.pathname}${parsed.search}`);
  const items = [...first.items];
  const pages = Math.ceil(first.count / 100);
  for (let start = 2; start <= pages; start += 10) {
    const pagesToRead = Array.from({ length: Math.min(10, pages - start + 1) }, (_, offset) => start + offset);
    const results = await Promise.all(pagesToRead.map((page) => {
      const next = new URL(parsed);
      next.searchParams.set('page', String(page));
      return readItems<T>(`${next.pathname}${next.search}`);
    }));
    items.push(...results.flatMap((result) => result.items));
  }
  return items;
}

function Metric({ label, value, detail, icon: Icon }: { label: string; value: number | string; detail: string; icon: typeof Users }) {
  return <article className={card}><div className="flex items-start justify-between gap-3"><div><p className="text-sm text-slate-500 dark:text-slate-400">{label}</p><p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">{value}</p></div><span className="grid h-10 w-10 place-items-center rounded-xl bg-lime-50 text-lime-800 dark:bg-lime-950/40 dark:text-lime-300"><Icon className="h-5 w-5" aria-hidden="true" /></span></div><p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{detail}</p></article>;
}

function LoadState<T>({ section, empty, children }: { section: Section<T>; empty: string; children: React.ReactNode }) {
  if (section.loading) return <p className="flex items-center gap-2 py-6 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>;
  if (section.denied) return <p className="py-6 text-sm text-slate-500">You do not have permission to view this information.</p>;
  if (section.error) return <p role="alert" className="flex items-center gap-2 py-6 text-sm text-rose-700 dark:text-rose-300"><AlertCircle className="h-4 w-4" />{section.error}</p>;
  if (!section.items.length) return <p className="py-6 text-sm text-slate-500">{empty}</p>;
  return <>{children}</>;
}

export default function HRDashboard() {
  const { status, identity } = useAuth();
  const [employeesState, setEmployeesState] = useState<Section<Employee>>(emptySection);
  const [leaveState, setLeaveState] = useState<Section<Leave>>(emptySection);
  const [correctionState, setCorrectionState] = useState<Section<Correction>>(emptySection);
  const [monthLeaveState, setMonthLeaveState] = useState<Section<Leave>>(emptySection);
  const [holidayState, setHolidayState] = useState<Section<Holiday>>(emptySection);
  const [todayAttendanceState, setTodayAttendanceState] = useState<Section<MonthlyAttendanceRecord>>(emptySection);
  const [onboardingState, setOnboardingState] = useState<Section<Onboarding>>(emptySection);
  const [attendanceSummary, setAttendanceSummary] = useState<{ loading: boolean; error: string | null; denied: boolean; value: MonthlyAttendanceSummary | null }>({ loading: true, error: null, denied: false, value: null });

  const authorized = status === 'signed-in' && identity?.eligible === true && identity.roles.includes('HR') && identityHolds(identity, 'employees.view');
  const canViewLeave = identityHolds(identity, 'leave.view');
  const canViewHoliday = identity?.capabilities['holidays.view']?.includes('ORG') === true;
  const canViewAttendance = identityHolds(identity, 'attendance.view');

  useEffect(() => {
    if (!authorized || !identity) return;
    let current = true;
    const load = async <T,>(url: string, permission: boolean, setState: (state: Section<T>) => void) => {
      if (!permission) {
        setState({ loading: false, error: null, denied: true, items: [], count: null });
        return;
      }
      try {
        const result = await readItems<T>(url);
        if (current) setState({ loading: false, error: null, denied: false, ...result });
      } catch (error) {
        if (!current) return;
        const statusCode = (error as { status?: number }).status;
        setState({ loading: false, error: statusCode === 403 ? null : error instanceof Error ? error.message : 'This data could not be loaded.', denied: statusCode === 403, items: [], count: null });
      }
    };
    const loadAttendanceSummary = async () => {
      if (!canViewAttendance) {
        setAttendanceSummary({ loading: false, error: null, denied: true, value: null });
        return;
      }
      setAttendanceSummary({ loading: true, error: null, denied: false, value: null });
      try {
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
        const year = parts.find((part) => part.type === 'year')?.value;
        const month = parts.find((part) => part.type === 'month')?.value;
        const from = `${year}-${month}-01`;
        const to = `${year}-${month}-${String(new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate()).padStart(2, '0')}`;
        const first = await readItems<MonthlyAttendanceRecord>(`/api/attendance?from=${from}&to=${to}&page=1&pageSize=100`);
        const records = [...first.items];
        const pages = Math.ceil(first.count / 100);
        for (let start = 2; start <= pages; start += 10) {
          const results = await Promise.all(Array.from({ length: Math.min(10, pages - start + 1) }, (_, offset) =>
            readItems<MonthlyAttendanceRecord>(`/api/attendance?from=${from}&to=${to}&page=${start + offset}&pageSize=100`)));
          records.push(...results.flatMap((result) => result.items));
        }
        if (current) setAttendanceSummary({ loading: false, error: null, denied: false, value: summarizeMonthlyAttendance(records) });
      } catch (error) {
        if (!current) return;
        const statusCode = (error as { status?: number }).status;
        setAttendanceSummary({ loading: false, error: statusCode === 403 ? null : error instanceof Error ? error.message : 'Attendance statistics could not be loaded.', denied: statusCode === 403, value: null });
      }
    };
    const loadLeaveDashboard = async () => {
      if (!canViewLeave) {
        setMonthLeaveState({ loading: false, error: null, denied: true, items: [], count: null });
        return;
      }
      setMonthLeaveState({ loading: true, error: null, denied: false, items: [], count: null });
      try {
        const now = new Date();
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
        const year = Number(parts.find((part) => part.type === 'year')?.value);
        const month = parts.find((part) => part.type === 'month')?.value ?? '01';
        const from = `${year}-${month}-01`;
        const to = `${year}-${month}-${String(new Date(Date.UTC(year, Number(month), 0)).getUTCDate()).padStart(2, '0')}`;
        const items = await readAllItems<Leave>(`/api/leave?from=${from}&to=${to}`);
        if (current) setMonthLeaveState({ loading: false, error: null, denied: false, items, count: items.length });
      } catch (error) {
        if (!current) return;
        const statusCode = (error as { status?: number }).status;
        setMonthLeaveState({ loading: false, error: statusCode === 403 ? null : error instanceof Error ? error.message : 'Monthly leave statistics could not be loaded.', denied: statusCode === 403, items: [], count: null });
      }
    };
    const loadUpcomingHolidays = async () => {
      if (!canViewHoliday) {
        setHolidayState({ loading: false, error: null, denied: true, items: [], count: null });
        return;
      }
      setHolidayState((previous) => ({ ...previous, loading: true, error: null, denied: false }));
      try {
        const result = await readItems<Holiday>('/api/holidays');
        if (current) setHolidayState({ loading: false, error: null, denied: false, ...result });
      } catch (error) {
        if (!current) return;
        const statusCode = (error as { status?: number }).status;
        setHolidayState({ loading: false, error: statusCode === 403 ? null : error instanceof Error ? error.message : 'Upcoming holidays could not be loaded.', denied: statusCode === 403, items: [], count: null });
      }
    };
    const loadTodayAttendance = async () => {
      if (!canViewAttendance) { setTodayAttendanceState({ loading: false, error: null, denied: true, items: [], count: null }); return; }
      setTodayAttendanceState(emptySection);
      try {
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
        const today = `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}-${parts.find((p) => p.type === 'day')?.value}`;
        const items = await readAllItems<MonthlyAttendanceRecord>(`/api/attendance?from=${today}&to=${today}`);
        if (current) setTodayAttendanceState({ loading: false, error: null, denied: false, items, count: items.length });
      } catch (error) {
        if (!current) return;
        const code = (error as { status?: number }).status;
        setTodayAttendanceState({ loading: false, error: code === 403 ? null : error instanceof Error ? error.message : 'Today’s attendance could not be loaded.', denied: code === 403, items: [], count: null });
      }
    };
    const loadOnboarding = async () => {
      try {
        const items = await readAllItems<Onboarding>('/api/hr/onboarding');
        if (current) setOnboardingState({ loading: false, error: null, denied: false, items, count: items.length });
      } catch (error) {
        if (!current) return;
        const code = (error as { status?: number }).status;
        setOnboardingState({ loading: false, error: code === 403 ? null : error instanceof Error ? error.message : 'Onboarding status could not be loaded.', denied: code === 403, items: [], count: null });
      }
    };
    const refreshAll = () => {
      void load<Employee>('/api/employees', true, setEmployeesState);
      void load<Leave>('/api/leave?status=PENDING&stage=HR&pageSize=100', canViewLeave, setLeaveState);
      void load<Correction>('/api/attendance/corrections?status=ESCALATED&pageSize=100', canViewAttendance, setCorrectionState);
      void loadAttendanceSummary();
      void loadLeaveDashboard();
      void loadUpcomingHolidays();
      void loadTodayAttendance();
      void loadOnboarding();
    };
    refreshAll();
    window.addEventListener(EMPLOYEE_DIRECTORY_CHANGED_EVENT, refreshAll);
    return () => { current = false; window.removeEventListener(EMPLOYEE_DIRECTORY_CHANGED_EVENT, refreshAll); };
  }, [authorized, canViewAttendance, canViewHoliday, canViewLeave, identity]);

  const employees = employeesState.items;
  const activeCount = employees.filter((employee) => employee.status === 'ACTIVE').length;
  const inactiveCount = employees.filter((employee) => employee.status === 'INACTIVE').length;
  const departments = useMemo(() => {
    const counts = new Map<string, number>();
    for (const employee of employees) {
      const name = employee.department?.name ?? 'Unassigned';
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [employees]);
  const recentJoiners = useMemo(() => [...employees].filter((employee): employee is Employee & { joiningDate: string } => typeof employee.joiningDate === 'string' && Number.isFinite(Date.parse(employee.joiningDate))).sort((a, b) => Date.parse(b.joiningDate) - Date.parse(a.joiningDate)).slice(0, 5), [employees]);
  const indiaDateParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const indiaYear = Number(indiaDateParts.find((part) => part.type === 'year')?.value);
  const indiaMonth = indiaDateParts.find((part) => part.type === 'month')?.value ?? '01';
  const indiaDay = indiaDateParts.find((part) => part.type === 'day')?.value ?? '01';
  const todayKey = `${indiaYear}-${indiaMonth}-${indiaDay}`;
  const monthKey = `${indiaYear}-${indiaMonth}`;
  const currentMonthLeave = useMemo(() => buildMonthlyLeaveReport(monthLeaveState.items, [], monthKey), [monthLeaveState.items, monthKey]);
  const currentlyOnLeave = useMemo(() => Array.from(new Map<string, Leave>(monthLeaveState.items
    .filter((leave) => leave.status === 'APPROVED' && leave.startDate <= todayKey && leave.endDate >= todayKey)
    .map((leave) => [leave.employeeId, leave])).values()), [monthLeaveState.items, todayKey]);
  const upcomingHolidays = useMemo(() => holidayState.items.filter((holiday) => holiday.date >= todayKey).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5), [holidayState.items, todayKey]);

  if (status === 'loading') return <main className="mx-auto max-w-7xl p-8"><p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Verifying HR access…</p></main>;
  if (status !== 'signed-in' || !identity?.eligible) return <main className="mx-auto max-w-2xl py-10"><section className={`${card} p-8 text-center`}><LockKeyhole className="mx-auto h-8 w-8 text-amber-600"/><h1 className="mt-4 text-xl font-bold">HR access required</h1><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Sign in with a verified employee account that has HR workspace access.</p></section></main>;
  if (!authorized) return <main className="mx-auto max-w-2xl py-10"><section className={`${card} p-8 text-center`}><LockKeyhole className="mx-auto h-8 w-8 text-amber-600"/><h1 className="mt-4 text-xl font-bold">HR access required</h1><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">This workspace requires an effective HR role and employee view permission.</p></section></main>;

  return <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <PageHeader title="HR Workspace" subtitle="Organization workforce, leave, and attendance overview." icon={Users} />
    {employeesState.error && <p role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><AlertCircle className="h-4 w-4" />{employeesState.error}</p>}
    {employeesState.denied && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Employee directory access was denied by the server.</p>}
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Workforce metrics">
      <Metric label="Total employees" value={employeesState.loading || employeesState.error || employeesState.denied ? '—' : employees.length} detail="Employees visible to your account" icon={Users} />
      <Metric label="Active employees" value={employeesState.loading || employeesState.error || employeesState.denied ? '—' : activeCount} detail="Status: active" icon={Users} />
      <Metric label="Inactive employees" value={employeesState.loading || employeesState.error || employeesState.denied ? '—' : inactiveCount} detail="Status: inactive" icon={Users} />
    </section>
    <section className={card} aria-labelledby="hr-action-center-title"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="hr-action-center-title" className="text-lg font-semibold text-slate-900 dark:text-white">HR action center</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Pending operational work and onboarding readiness.</p></div><div className="flex flex-wrap gap-3 text-sm font-semibold"><Link href="/hr/workspace/employees" className="text-primary hover:underline">Employee directory</Link><Link href="/hr/workspace/onboarding" className="text-primary hover:underline">Onboarding tracker</Link><Link href="/hr/workspace/reports" className="text-primary hover:underline">Workforce analytics</Link></div></div><div className="mt-4 grid gap-3 md:grid-cols-3">
      <Link href="/hr/workspace/leave?tab=requests&status=PENDING&stage=HR" className="rounded-xl border border-slate-200 p-4 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-900"><p className="text-sm font-medium">Pending HR leave approvals</p><p className="mt-2 text-2xl font-bold">{leaveState.loading ? '…' : leaveState.denied || leaveState.error ? 'Unavailable' : leaveState.count}</p><p className="mt-1 text-xs text-slate-500">Open leave requests</p></Link>
      <Link href="/hr/workspace/attendance?tab=corrections&status=ESCALATED" className="rounded-xl border border-slate-200 p-4 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-900"><p className="text-sm font-medium">Escalated attendance corrections</p><p className="mt-2 text-2xl font-bold">{correctionState.loading ? '…' : correctionState.denied || correctionState.error ? 'Unavailable' : correctionState.count}</p><p className="mt-1 text-xs text-slate-500">Open correction requests</p></Link>
      <Link href="/hr/workspace/onboarding" className="rounded-xl border border-slate-200 p-4 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-900"><p className="text-sm font-medium">Onboarding needing attention</p><p className="mt-2 text-2xl font-bold">{onboardingState.loading ? '…' : onboardingState.denied || onboardingState.error ? 'Unavailable' : onboardingState.items.filter((item) => item.accessReadiness !== 'READY').length}</p><p className="mt-1 text-xs text-slate-500">Open onboarding tracker</p></Link>
    </div>{(leaveState.error || correctionState.error || onboardingState.error) && <p role="alert" className="mt-3 text-sm text-rose-700">{[leaveState.error, correctionState.error, onboardingState.error].filter(Boolean).join(' ')}</p>}</section>
    <section className="grid gap-5 xl:grid-cols-2" aria-label="Daily HR operations">
      <article className={card}><div className="flex items-center justify-between gap-3"><h2 className="font-semibold text-slate-900 dark:text-white">Today’s recorded attendance</h2><Link href={`/hr/workspace/attendance?tab=daily&date=${todayKey}`} className="text-xs font-semibold text-primary hover:underline">Open today</Link></div>{todayAttendanceState.loading ? <p role="status" className="py-6 text-sm text-slate-500">Loading today’s attendance…</p> : todayAttendanceState.denied ? <p className="py-6 text-sm text-slate-500">Attendance access is unavailable for this account.</p> : todayAttendanceState.error ? <p role="alert" className="py-6 text-sm text-rose-700">{todayAttendanceState.error}</p> : !todayAttendanceState.items.length ? <p className="py-6 text-sm text-slate-500">No attendance entries have been recorded today.</p> : <div className="mt-3 grid grid-cols-3 gap-2">{Object.entries(summarizeMonthlyAttendance(todayAttendanceState.items)).filter(([key]) => key !== 'workHours').map(([key, value]) => <div key={key} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900"><p className="text-xs capitalize text-slate-500">{key.replace(/([A-Z])/g, ' $1')}</p><p className="mt-1 text-xl font-semibold">{value}</p></div>)}</div>}</article>
      <article className={card}><h2 className="font-semibold text-slate-900 dark:text-white">Employee documents</h2><p className="mt-3 rounded-xl border border-dashed border-slate-200 px-4 py-5 text-sm text-slate-500 dark:border-slate-700">Document statistics are unavailable until the document backend is deployed.</p></article>
    </section>
    <section className="grid gap-5 xl:grid-cols-2">
      <article className={card}><h2 className="font-semibold text-slate-900 dark:text-white">Recent joiners</h2><LoadState section={employeesState} empty="No employees are in your permitted directory scope.">{recentJoiners.length ? <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">{recentJoiners.map((employee) => <li key={employee.id} className="flex justify-between gap-4 py-3 text-sm"><span className="font-medium">{employee.name}</span><time className="text-slate-500" dateTime={employee.joiningDate}>{new Date(employee.joiningDate).toLocaleDateString()}</time></li>)}</ul> : <p className="py-6 text-sm text-slate-500">Joining dates are unavailable.</p>}</LoadState></article>
      <article className={card}><h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><Building2 className="h-4 w-4"/>Department distribution</h2><LoadState section={employeesState} empty="No employees are in your permitted directory scope."><ul className="mt-3 space-y-3">{departments.map(([name, count]) => <li key={name} className="flex items-center justify-between gap-4 text-sm"><span>{name}</span><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold dark:bg-slate-800">{count}</span></li>)}</ul></LoadState></article>
      <article className={card}><h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><Clock3 className="h-4 w-4"/>Pending attendance corrections</h2><LoadState section={correctionState} empty="No escalated attendance corrections are awaiting HR review."><ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">{correctionState.items.slice(0, 5).map((item) => <li key={item.id} className="flex justify-between gap-4 py-3 text-sm"><span>{item.employee.name}</span><span className="text-slate-500">{new Date(item.workDate).toLocaleDateString()}</span></li>)}</ul></LoadState></article>
      <article className={card}><div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><CalendarDays className="h-4 w-4"/>Pending HR leave approvals</h2><Link href="/hr/workspace/leave?tab=requests" className="text-xs font-semibold text-primary hover:underline">Review</Link></div><LoadState section={leaveState} empty="No leave requests are awaiting HR approval."><ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">{leaveState.items.slice(0, 5).map((item) => <li key={item.id} className="flex justify-between gap-4 py-3 text-sm"><span><span className="font-medium">{item.employee.name}</span><span className="ml-2 text-slate-500">{item.leaveNumber} · {item.leaveTypeLabel}</span></span><span className="text-slate-500">{item.totalDays} days</span></li>)}</ul></LoadState></article>
      <article className={card}><div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><CalendarDays className="h-4 w-4"/>Employees on approved leave</h2><Link href="/hr/workspace/leave?tab=requests" className="text-xs font-semibold text-primary hover:underline">Open leave requests</Link></div>{monthLeaveState.loading ? <p role="status" className="py-6 text-sm text-slate-500">Loading current leave…</p> : monthLeaveState.denied ? <p className="py-6 text-sm text-slate-500">You do not have permission to view leave records.</p> : monthLeaveState.error ? <p role="alert" className="py-6 text-sm text-rose-700">{monthLeaveState.error}</p> : !currentlyOnLeave.length ? <p className="py-6 text-sm text-slate-500">No employees are on approved leave today.</p> : <><p className="mt-3 text-3xl font-bold">{currentlyOnLeave.length}</p><ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">{currentlyOnLeave.slice(0, 5).map((item) => <li key={item.employeeId} className="flex justify-between gap-3 py-2 text-sm"><span>{item.employee.name}</span><span className="text-slate-500">{item.leaveTypeLabel} · through {item.endDate}</span></li>)}</ul></>}</article>
      <article className={card}><div className="flex items-center justify-between gap-2"><h2 className="font-semibold text-slate-900 dark:text-white">Leave this month</h2><Link href="/hr/workspace/leave?tab=reports" className="text-xs font-semibold text-primary hover:underline">View report</Link></div>{monthLeaveState.loading ? <p role="status" className="py-6 text-sm text-slate-500">Loading monthly leave…</p> : monthLeaveState.denied ? <p className="py-6 text-sm text-slate-500">You do not have permission to view leave statistics.</p> : monthLeaveState.error ? <p role="alert" className="py-6 text-sm text-rose-700">{monthLeaveState.error}</p> : <div className="mt-3 grid grid-cols-2 gap-2 text-sm"><p className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900">Requests <strong className="float-right">{currentMonthLeave.totalRequests}</strong></p><p className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900">Approved requests <strong className="float-right">{currentMonthLeave.statusCounts.APPROVED}</strong></p><p className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900">Approved days <strong className="float-right">{currentMonthLeave.approvedDays}</strong></p><p className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900">Pending <strong className="float-right">{currentMonthLeave.statusCounts.PENDING}</strong></p><p className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900">Rejected <strong className="float-right">{currentMonthLeave.statusCounts.REJECTED}</strong></p><p className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900">Cancelled <strong className="float-right">{currentMonthLeave.statusCounts.CANCELLED}</strong></p></div>}</article>
      <article className={card}><div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><CalendarDays className="h-4 w-4"/>Upcoming configured holidays</h2><Link href="/hr/workspace/leave?tab=holidays" className="text-xs font-semibold text-primary hover:underline">Holiday calendar</Link></div><LoadState section={holidayState} empty="No upcoming holidays are configured.">{upcomingHolidays.length ? <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">{upcomingHolidays.map((holiday) => <li key={holiday.id} className="flex justify-between gap-3 py-2 text-sm"><span className="font-medium">{holiday.name}{holiday.type ? <span className="ml-2 text-xs font-normal text-slate-500">{holiday.type}</span> : null}</span><time className="whitespace-nowrap text-slate-500">{holiday.date}</time></li>)}</ul> : <p className="py-4 text-sm text-slate-500">No future configured dates.</p>}</LoadState></article>
      <article className={`${card} xl:col-span-2`}><h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><Clock3 className="h-4 w-4"/>Attendance this month</h2>{attendanceSummary.loading ? <p role="status" className="py-6 text-sm text-slate-500">Loading attendance summary…</p> : attendanceSummary.denied ? <p className="py-6 text-sm text-slate-500">You do not have permission to view attendance statistics.</p> : attendanceSummary.error ? <p role="alert" className="py-6 text-sm text-rose-700">{attendanceSummary.error}</p> : attendanceSummary.value ? <div className="mt-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-7">{[['Recorded entries', attendanceSummary.value.records], ['Present', attendanceSummary.value.present], ['Explicitly absent', attendanceSummary.value.absent], ['Late', attendanceSummary.value.late], ['Half-day', attendanceSummary.value.halfDay], ['On leave', attendanceSummary.value.onLeave], ['Work hours', attendanceSummary.value.workHours.toFixed(2)]].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900"><p className="text-xs text-slate-500 dark:text-slate-400">{label}</p><p className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{value}</p></div>)}</div> : <p className="py-6 text-sm text-slate-500">No attendance statistics are available.</p>}</article>
    </section>
  </main>;
}
