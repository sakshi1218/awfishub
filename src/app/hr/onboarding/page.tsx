'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Clock3, KeyRound, Loader2, Mail, RefreshCw, Search, ShieldCheck, UserRoundCheck, Users } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { InvitationLinkDialog, type ShownInvitation } from '@/components/account-management/InvitationLinkDialog';
import { useAuth } from '@/context/AuthContext';
import { usePathname } from 'next/navigation';
import { identityHolds } from '@/lib/session-identity-client';
import { canInvite, issueInvitation, type EmployeeAccount } from '@/lib/account-management-client';
import type { HrOnboardingEntry } from '@/lib/hr-onboarding';
import { isHrWorkspacePath } from '@/lib/employee-management-paths';
import { EMPLOYEE_DIRECTORY_CHANGED_EVENT } from '@/lib/employee-management';

type PageData = { items: HrOnboardingEntry[]; page: number; pageSize: number; total: number; pageCount: number; deliveryReady?: boolean };
type State = 'loading' | 'ready' | 'error' | 'denied';
type Notice = { tone: 'success' | 'error'; text: string } | null;
const card = 'rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#383b35] dark:bg-[#20221f]';

async function readResponse(response: Response) {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error(typeof body?.error === 'string' ? body.error : 'Onboarding data could not be loaded.'), { status: response.status });
  return body;
}

function readable(value: string) {
  return value.toLowerCase().replace(/_/g, ' ').replace(/^./, (letter) => letter.toUpperCase());
}

export default function HrOnboardingPage() {
  const hrWorkspace = isHrWorkspacePath(usePathname());
  const dashboardHref = hrWorkspace ? '/hr/workspace' : '/hr';
  const employeeBase = hrWorkspace ? '/hr/workspace/employees' : '/employees';
  const { status: authStatus, identity, isFounder } = useAuth();
  const eligibleViewer = identity?.eligible === true && identityHolds(identity, 'employees.view') && (identity.roles.includes('HR') || isFounder);
  const hrInviteAuthority = !isFounder && identity?.roles.includes('HR') === true && identityHolds(identity, 'employees.invite');
  const [state, setState] = useState<State>('loading');
  const [data, setData] = useState<PageData | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [invitation, setInvitation] = useState<ShownInvitation | null>(null);

  const load = useCallback(async (nextPage = 1) => {
    setState('loading'); setError('');
    try {
      const body = await readResponse(await fetch(`/api/hr/onboarding?page=${nextPage}`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })) as PageData;
      if (!body || !Array.isArray(body.items) || typeof body.total !== 'number' || typeof body.page !== 'number') throw new Error('The onboarding response was invalid.');
      setData(body); setPage(body.page); setState('ready');
    } catch (cause) {
      const statusCode = (cause as { status?: number }).status;
      setState(statusCode === 403 ? 'denied' : 'error');
      setError(cause instanceof Error ? cause.message : 'Onboarding data could not be loaded.');
    }
  }, []);

  useEffect(() => { if (eligibleViewer) void load(1); }, [eligibleViewer, load]);
  useEffect(() => {
    const refreshOnEmployeeChange = () => { if (eligibleViewer) void load(data?.page ?? 1); };
    window.addEventListener(EMPLOYEE_DIRECTORY_CHANGED_EVENT, refreshOnEmployeeChange);
    return () => window.removeEventListener(EMPLOYEE_DIRECTORY_CHANGED_EVENT, refreshOnEmployeeChange);
  }, [data?.page, eligibleViewer, load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const items = data?.items ?? [];
    return !q ? items : items.filter((item) => [item.employeeId, item.name, item.email ?? '', item.department?.name ?? ''].some((value) => value.toLowerCase().includes(q)));
  }, [data, query]);

  const invite = async (employee: HrOnboardingEntry) => {
    if (!isFounder || !employee.email) return;
    const account: EmployeeAccount = {
      employeeId: employee.id,
      employeeCode: employee.employeeId,
      name: employee.name,
      email: employee.email,
      employeeStatus: employee.employmentStatus,
      linked: employee.accountLinked,
      pendingLink: employee.invitationStatus === 'PENDING' && employee.invitationExpiresAt ? { purpose: 'INVITE', expiresAt: employee.invitationExpiresAt } : null,
    };
    if (!canInvite(account)) return;
    setBusyId(employee.id); setNotice(null);
    const result = await issueInvitation(employee.id, window.location.origin);
    setBusyId(null);
    if (!result.ok) {
      setNotice({ tone: 'error', text: `Could not issue an invitation for ${employee.name}: ${result.message}` });
      if (result.kind === 'conflict') void load(data?.page ?? 1);
      return;
    }
    setInvitation({ employeeId: employee.id, employeeName: employee.name, employeeEmail: employee.email, ...result.data });
    setNotice({ tone: 'success', text: `A one-time invitation was issued for ${employee.name}. The link is shown only in the secure dialog.` });
    void load(data?.page ?? 1);
  };

  const sendHrInvitation = async (employee: HrOnboardingEntry) => {
    if (!hrInviteAuthority || !data?.deliveryReady || !employee.email || busyId) return;
    const action = ['FAILED', 'UNKNOWN', 'PENDING', 'SENDING'].includes(employee.invitationDeliveryStatus)
      ? 'Retry the same single-use invitation'
      : 'Send an invitation';
    if (!window.confirm(`${action} to ${employee.email}? The email address is read from the verified employee record.`)) return;
    setBusyId(employee.id); setNotice(null);
    try {
      const response = await fetch(`/api/hr/onboarding/${encodeURIComponent(employee.id)}/invite`, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      const body = await response.json().catch(() => ({})) as { deliveryStatus?: string; recipientEmail?: string; deliveryConfirmed?: boolean; error?: string };
      if (!response.ok) throw new Error(body.error ?? 'Invitation email could not be sent. Refresh and retry.');
      if (body.deliveryStatus === 'ACCEPTED' && body.recipientEmail === employee.email) {
        setNotice({ tone: 'success', text: `The email provider accepted the invitation for ${body.recipientEmail}. Email delivery has not been confirmed.` });
      } else {
        setNotice({ tone: 'success', text: `An invitation attempt is already in progress for ${employee.email}. Refresh to check its status.` });
      }
      await load(data.page);
    } catch (cause) {
      setNotice({ tone: 'error', text: cause instanceof Error ? cause.message : 'Invitation email could not be sent. Contact your email administrator.' });
      await load(data.page);
    } finally { setBusyId(null); }
  };

  if (authStatus === 'loading') return <main className="mx-auto max-w-7xl p-8"><p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin"/>Verifying accessâ€¦</p></main>;
  if (!identity?.eligible) return <main className="mx-auto max-w-2xl py-10"><section className={`${card} p-8 text-center`}><ShieldCheck className="mx-auto h-8 w-8 text-amber-600"/><h1 className="mt-4 text-xl font-bold">HR onboarding access required</h1><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Sign in with an eligible HR or Founder account.</p></section></main>;
  if (!eligibleViewer || state === 'denied') return <main className="mx-auto max-w-2xl py-10"><section role="alert" className={`${card} p-8 text-center`}><ShieldCheck className="mx-auto h-8 w-8 text-amber-600"/><h1 className="mt-4 text-xl font-bold">Access denied</h1><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">This workspace requires effective employees.view permission and an HR or Founder identity.</p><Link href={dashboardHref} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold"><ArrowLeft className="h-4 w-4"/>HR overview</Link></section></main>;

  const items = data?.items ?? [];
  const readyCount = items.filter((item) => item.accessReadiness === 'READY').length;
  const pendingInviteCount = items.filter((item) => item.invitationStatus === 'PENDING').length;
  const linkedCount = items.filter((item) => item.accountLinked).length;

  return <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <PageHeader title="Employee Onboarding" subtitle="Track identity verification, invitations, account linking, and access readiness." icon={UserRoundCheck} badge="HR workspace" actions={<div className="flex gap-2"><Link href={dashboardHref} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-semibold dark:border-slate-700"><ArrowLeft className="h-4 w-4"/>Overview</Link><button type="button" onClick={() => void load()} disabled={state === 'loading'} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50 dark:border-slate-700"><RefreshCw className={`h-4 w-4 ${state === 'loading' ? 'animate-spin' : ''}`}/>Refresh</button></div>}/>
    {notice && <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border p-3 text-sm ${notice.tone === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>{notice.text}</p>}
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Onboarding progress">
      <article className={card}><p className="text-sm text-slate-500">Employees in scope</p><p className="mt-2 text-3xl font-bold">{state === 'loading' ? 'â€¦' : data?.total ?? 'â€”'}</p><p className="mt-2 text-xs text-slate-500">All employees visible under your employees.view scope</p></article>
      <article className={card}><p className="flex items-center gap-2 text-sm text-slate-500"><CheckCircle2 className="h-4 w-4"/>Access ready on this page</p><p className="mt-2 text-3xl font-bold">{state === 'loading' ? 'â€¦' : readyCount}</p><p className="mt-2 text-xs text-slate-500">Identity verified, linked, and permissioned</p></article>
      <article className={card}><p className="flex items-center gap-2 text-sm text-slate-500"><Mail className="h-4 w-4"/>Pending invitations on this page</p><p className="mt-2 text-3xl font-bold">{state === 'loading' ? 'â€¦' : pendingInviteCount}</p><p className="mt-2 text-xs text-slate-500">Unused and unexpired invitations</p></article>
      <article className={card}><p className="flex items-center gap-2 text-sm text-slate-500"><KeyRound className="h-4 w-4"/>Accounts linked on this page</p><p className="mt-2 text-3xl font-bold">{state === 'loading' ? 'â€¦' : linkedCount}</p><p className="mt-2 text-xs text-slate-500">Linked sign-in accounts</p></article>
    </section>
    {isFounder && <p className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">Founder actions use the existing identity-verification and account-invitation APIs. HR invitation permission does not grant identity-verification or role-assignment authority.</p>}
    {hrInviteAuthority && <p className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">HR may issue email invitations for eligible employees. Provider acceptance is shown separately from confirmed delivery. The employee must already have an account setup invitation if they have not created a sign-in yet.</p>}
    {hrInviteAuthority && !data?.deliveryReady && state === 'ready' && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">Invitation sending is disabled until server SMTP, token encryption, trusted site URL, and the delivery migration are configured.</p>}
    {state === 'error' && <section role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"><AlertCircle className="mb-2 h-5 w-5"/><h2 className="font-semibold">Onboarding data unavailable</h2><p className="mt-1">{error}</p><button type="button" onClick={() => void load()} className="mt-3 rounded-lg border border-rose-300 px-3 py-2 font-semibold">Try again</button></section>}
    {state !== 'error' && <section className={`${card} overflow-hidden p-0`} aria-label="Employee onboarding list">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800"><div><h2 className="font-semibold">Recently created employees</h2><p className="mt-1 text-xs text-slate-500">Sorted by creation date Â· page {data?.page ?? 1} of {data?.pageCount ?? 1}</p></div><label className="relative w-full sm:max-w-sm"><span className="sr-only">Search this page</span><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400"/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, employee ID, email" className="w-full rounded-xl border border-slate-200 bg-transparent py-2.5 pl-9 pr-3 text-sm dark:border-slate-700"/></label></div>
      {state === 'loading' && !data ? <p className="flex items-center gap-2 p-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin"/>Loading onboarding recordsâ€¦</p> : !items.length ? <div className="p-10 text-center"><Users className="mx-auto h-8 w-8 text-slate-400"/><p className="mt-3 font-semibold">No employees found</p><p className="mt-1 text-sm text-slate-500">No employee records are available in your authorized scope.</p></div> : !visible.length ? <p className="p-10 text-center text-sm text-slate-500">No employees on this page match your search.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[1200px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-900/40"><tr><th className="px-4 py-3">Employee</th><th className="px-4 py-3">Created</th><th className="px-4 py-3">Identity</th><th className="px-4 py-3">Invitation</th><th className="px-4 py-3">Account</th><th className="px-4 py-3">Access readiness</th><th className="px-4 py-3 text-right">Actions</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{visible.map((employee) => {
        const invitationPending = employee.invitationStatus === 'PENDING';
        const retryableDelivery = ['PENDING', 'FAILED', 'UNKNOWN', 'SENDING'].includes(employee.invitationDeliveryStatus);
        const hrCanSend = employee.invitationEligible || (invitationPending && retryableDelivery);
        const inviteAllowed = isFounder && employee.identityStatus === 'VERIFIED' && !!employee.email && !employee.accountLinked && employee.employmentStatus === 'ACTIVE';
        return <tr key={employee.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/20"><td className="px-4 py-4"><Link href={`${employeeBase}/${encodeURIComponent(employee.id)}`} className="font-semibold hover:underline">{employee.name}</Link><p className="mt-1 text-xs text-slate-500">{employee.employeeId} Â· {employee.department?.name ?? 'Unassigned'}</p></td><td className="px-4 py-4"><time dateTime={employee.createdAt}>{new Date(employee.createdAt).toLocaleDateString()}</time></td><td className="px-4 py-4"><span>{readable(employee.identityStatus)}</span>{employee.identityVerifiedAt && <time className="mt-1 block text-xs text-slate-500" dateTime={employee.identityVerifiedAt}>{new Date(employee.identityVerifiedAt).toLocaleDateString()}</time>}</td><td className="px-4 py-4"><span>{readable(employee.invitationStatus)}</span>{employee.invitationDeliveryStatus !== 'NOT_TRACKED' && <span className="mt-1 block text-xs text-slate-500">{employee.invitationDeliveryStatus === 'ACCEPTED' ? 'Provider accepted Â· delivery unconfirmed' : readable(employee.invitationDeliveryStatus)}</span>}{employee.invitationExpiresAt && <time className="mt-1 block text-xs text-slate-500" dateTime={employee.invitationExpiresAt}>Expires {new Date(employee.invitationExpiresAt).toLocaleString()}</time>}</td><td className="px-4 py-4">{employee.accountLinked ? 'Linked' : 'Not linked'}</td><td className="px-4 py-4"><span className={employee.accessReadiness === 'READY' ? 'font-semibold text-emerald-700 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-200'}>{readable(employee.accessReadiness)}</span></td><td className="px-4 py-4 text-right">{isFounder ? <div className="inline-flex items-center justify-end gap-2">{employee.identityStatus === 'UNVERIFIED' && <Link href={`${employeeBase}/${encodeURIComponent(employee.id)}`} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold dark:border-slate-700">Review identity</Link>}{inviteAllowed && <button type="button" onClick={() => void invite(employee)} disabled={busyId === employee.id} className="rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">{busyId === employee.id ? 'Issuingâ€¦' : invitationPending ? 'Issue replacement' : 'Invite'}</button>}</div> : hrInviteAuthority ? <div className="flex flex-col items-end gap-1"><span className="text-xs text-slate-500">{employee.invitationEligible ? 'Eligible Â· delivery pending' : 'Not eligible'}</span><button type="button" onClick={() => void sendHrInvitation(employee)} disabled={!data?.deliveryReady || !hrCanSend || !employee.email || busyId !== null} title={!data?.deliveryReady ? 'Email delivery is not configured.' : undefined} className="rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">{busyId === employee.id ? 'Sendingâ€¦' : invitationPending ? employee.invitationDeliveryStatus === 'SENDING' ? 'Check delivery' : 'Retry invitation' : 'Send invitation'}</button></div> : <span className="text-xs text-slate-400">Founder approval required</span>}</td></tr>;
      })}</tbody></table></div>}
      <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 dark:border-slate-800"><p className="text-xs text-slate-500">Showing {data?.total ? Math.min((data.page - 1) * data.pageSize + 1, data.total) : 0}â€“{data ? Math.min(data.page * data.pageSize, data.total) : 0} of {data?.total ?? 0}</p><div className="flex items-center gap-2"><button type="button" onClick={() => void load((data?.page ?? 1) - 1)} disabled={!data || data.page <= 1 || state === 'loading'} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold disabled:opacity-40 dark:border-slate-700">Previous</button><button type="button" onClick={() => void load((data?.page ?? 1) + 1)} disabled={!data || data.page >= data.pageCount || state === 'loading'} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold disabled:opacity-40 dark:border-slate-700">Next</button></div></div>
    </section>}
    {state === 'ready' && items.length > 0 && !isFounder && <p className="text-xs text-slate-500">Identity verification and role assignment remain Founder-authorized. HR may email eligible invitations but cannot activate employee access.</p>}
    <InvitationLinkDialog invitation={invitation} onClose={() => setInvitation(null)}/>
  </main>;
}
