'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyRound, Link2, Link2Off, LogIn, MailPlus, RefreshCw, Search, ShieldAlert, Users, XCircle } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  canInvite,
  fetchSession,
  filterAccounts,
  issueInvitation,
  listEmployeeAccounts,
  revokeInvitation,
  summarize,
  unlinkEmployeeAccount,
  type AccountFilter,
  type EmployeeAccount,
  type SessionState,
} from '@/lib/account-management-client';
import { InvitationLinkDialog, type ShownInvitation } from './InvitationLinkDialog';
import { ConfirmActionDialog } from './ConfirmActionDialog';

// Founder-only account management (Milestone 6G-2). The Founder gate here is for user experience
// only; every API call is authorized on the server. Mock identity (AppContext) is not used.

const FILTERS: { id: AccountFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'linked', label: 'Linked' },
  { id: 'unlinked', label: 'Unlinked' },
  { id: 'pending', label: 'Pending' },
];

type Pending = { type: 'revoke' | 'unlink'; account: EmployeeAccount } | null;
type Notice = { tone: 'success' | 'error'; text: string } | null;

const formatDate = (iso: string) => new Date(iso).toLocaleString();

function Card({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-2xl border border-purple-200/80 bg-white p-4 shadow-sm dark:border-purple-900/50 dark:bg-[#130d26]">
      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{label}</p>
      <p className={`mt-1 text-2xl font-black ${tone}`}>{value}</p>
    </div>
  );
}

function GateMessage({ icon: Icon, title, text, action }: { icon: typeof Users; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="mx-auto mt-10 max-w-md rounded-2xl border border-purple-200/80 bg-white p-6 text-center shadow-sm dark:border-purple-900/50 dark:bg-[#130d26]">
      <Icon className="mx-auto size-8 text-violet-600" />
      <h2 className="mt-3 text-lg font-bold text-slate-900 dark:text-white">{title}</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export default function AccountManagement() {
  const [session, setSession] = useState<SessionState | null>(null);
  const [accounts, setAccounts] = useState<EmployeeAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<AccountFilter>('all');
  const [notice, setNotice] = useState<Notice>(null);
  const [issuingId, setIssuingId] = useState<string | null>(null);
  // The one-time link: component memory only, cleared when the dialog closes or the page unmounts.
  const [invitation, setInvitation] = useState<ShownInvitation | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const result = await listEmployeeAccounts();
    if (result.ok) setAccounts(result.data);
    else if (result.kind === 'unauthenticated') setSession({ kind: 'signed-out' });
    else if (result.kind === 'forbidden') setSession((s) => ({ kind: 'not-founder', name: s && 'name' in s ? s.name : '' }));
    else setLoadError(result.message);
    setLoading(false);
  }, []);

  const checkSession = useCallback(async () => {
    setSession(null);
    const state = await fetchSession();
    setSession(state);
    if (state.kind === 'founder') await load();
  }, [load]);

  useEffect(() => {
    void checkSession();
    return () => setInvitation(null);
  }, [checkSession]);

  const stats = useMemo(() => summarize(accounts), [accounts]);
  const visible = useMemo(() => filterAccounts(accounts, query, filter), [accounts, query, filter]);

  const onInvite = async (account: EmployeeAccount) => {
    setNotice(null);
    setIssuingId(account.employeeId);
    const result = await issueInvitation(account.employeeId, window.location.origin);
    setIssuingId(null);
    if (result.ok) {
      setInvitation({ employeeId: account.employeeId, employeeName: account.name, employeeEmail: account.email, ...result.data });
      void load();
    } else {
      setNotice({ tone: 'error', text: `Could not issue an invitation for ${account.name}: ${result.message}` });
      if (result.kind === 'conflict') void load();
    }
  };

  const onConfirm = async (reason: string) => {
    if (!pending) return;
    setActionBusy(true);
    setActionError(null);
    const { type, account } = pending;
    const result = type === 'revoke' ? await revokeInvitation(account.employeeId) : await unlinkEmployeeAccount(account.employeeId, reason);
    setActionBusy(false);
    if (!result.ok) {
      setActionError(result.message); // shown in the dialog; never retried automatically
      return;
    }
    if (type === 'revoke' && invitation?.employeeId === account.employeeId) setInvitation(null);
    setPending(null);
    setNotice({
      tone: 'success',
      text: type === 'revoke' ? `Pending invitation for ${account.name} revoked.` : `${account.name}'s account was unlinked.`,
    });
    void load();
  };

  // ---------- gate ----------

  if (session === null) {
    return <p className="py-10 text-center text-sm text-slate-500">Checking your access…</p>;
  }
  if (session.kind === 'signed-out') {
    return (
      <GateMessage
        icon={LogIn}
        title="Sign in required"
        text="Sign in with your Founder account to manage employee accounts."
        action={
          <a href="/login" className="inline-flex h-8 items-center rounded-lg bg-violet-600 px-3 text-sm font-medium text-white hover:bg-violet-700">
            Go to sign in
          </a>
        }
      />
    );
  }
  if (session.kind === 'not-linked' || session.kind === 'not-founder') {
    return <GateMessage icon={ShieldAlert} title="Access denied" text="Employee account management is available to the Founder only." />;
  }
  if (session.kind === 'unavailable') {
    return (
      <GateMessage
        icon={XCircle}
        title="Temporarily unavailable"
        text="We could not verify your access right now. Please try again."
        action={<Button variant="outline" onClick={() => void checkSession()}>Try again</Button>}
      />
    );
  }

  // ---------- Founder view ----------

  return (
    <div className="space-y-6">
      <PageHeader
        title="Account Management"
        subtitle="Invite employees to sign in, track pending invitations and disconnect accounts."
        icon={KeyRound}
        badge="Founder only"
        actions={
          <Button variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card label="Employees" value={stats.total} tone="text-slate-900 dark:text-white" />
        <Card label="Linked" value={stats.linked} tone="text-emerald-600" />
        <Card label="Not linked" value={stats.unlinked} tone="text-blue-600" />
        <Card label="Pending invitations" value={stats.pending} tone="text-violet-600" />
      </div>

      {notice && (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-lg p-3 text-sm ${notice.tone === 'success' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200' : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-200'}`}
        >
          {notice.text}
        </p>
      )}

      <div className="flex flex-col gap-3 rounded-2xl border border-purple-200/80 bg-white p-4 shadow-sm dark:border-purple-900/50 dark:bg-[#130d26] sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search code, name or email" className="pl-8" aria-label="Search employees" />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter employees">
          {FILTERS.map((f) => (
            <Button
              key={f.id}
              size="sm"
              variant={filter === f.id ? 'default' : 'outline'}
              className={filter === f.id ? 'bg-violet-600 text-white hover:bg-violet-700' : ''}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </Button>
          ))}
        </div>
      </div>

      {loadError ? (
        <GateMessage icon={XCircle} title="Could not load employees" text={loadError} action={<Button variant="outline" onClick={() => void load()}>Try again</Button>} />
      ) : loading && accounts.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">Loading employees…</p>
      ) : visible.length === 0 ? (
        <EmptyState title={accounts.length === 0 ? 'No employees yet' : 'No matching employees'} description={accounts.length === 0 ? 'Employees appear here once they exist in the employee directory.' : 'Try a different search or filter.'} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-purple-200/80 bg-white shadow-sm dark:border-purple-900/50 dark:bg-[#130d26]">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-violet-50/70 text-xs uppercase tracking-wide text-slate-500 dark:bg-purple-950/30 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Account</th>
                <th className="px-4 py-3">Invitation</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-100 dark:divide-purple-900/40">
              {visible.map((a) => (
                <tr key={a.employeeId} className="align-top hover:bg-violet-50/40 dark:hover:bg-purple-950/20">
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">{a.employeeCode}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900 dark:text-white">{a.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{a.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge label={a.employeeStatus} variant={a.employeeStatus === 'ACTIVE' ? 'success' : a.employeeStatus === 'INACTIVE' ? 'danger' : 'warning'} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge label={a.linked ? 'Linked' : 'Not linked'} variant={a.linked ? 'success' : 'default'} />
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                    {a.pendingLink ? (
                      <div className="space-y-1">
                        <StatusBadge label={a.pendingLink.purpose === 'BOOTSTRAP' ? 'Bootstrap pending' : 'Invite pending'} variant="purple" />
                        <p>Expires {formatDate(a.pendingLink.expiresAt)}</p>
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {canInvite(a) && (
                        <Button size="sm" className="bg-violet-600 text-white hover:bg-violet-700" disabled={issuingId !== null} onClick={() => void onInvite(a)}>
                          <MailPlus className="size-3.5" />
                          {issuingId === a.employeeId ? 'Issuing…' : a.pendingLink ? 'New invitation' : 'Invite'}
                        </Button>
                      )}
                      {a.pendingLink && (
                        <Button size="sm" variant="outline" onClick={() => { setActionError(null); setPending({ type: 'revoke', account: a }); }}>
                          <Link2Off className="size-3.5" />
                          Revoke
                        </Button>
                      )}
                      {a.linked && (
                        <Button size="sm" variant="destructive" onClick={() => { setActionError(null); setPending({ type: 'unlink', account: a }); }}>
                          <Link2 className="size-3.5" />
                          Unlink
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <InvitationLinkDialog invitation={invitation} onClose={() => setInvitation(null)} />

      <ConfirmActionDialog
        open={pending !== null}
        title={pending?.type === 'unlink' ? `Unlink ${pending.account.name}'s account?` : `Revoke invitation for ${pending?.account.name ?? ''}?`}
        description={
          pending?.type === 'unlink'
            ? 'Their sign-in will be disconnected from this employee profile and they will lose access until they are invited and linked again. Any pending invitation is also revoked. The reason is kept in the audit history.'
            : 'The pending invitation link will stop working immediately. You can issue a new one later.'
        }
        confirmLabel={pending?.type === 'unlink' ? 'Unlink account' : 'Revoke invitation'}
        requireReason={pending?.type === 'unlink'}
        busy={actionBusy}
        error={actionError}
        onConfirm={(reason) => void onConfirm(reason)}
        onCancel={() => { setPending(null); setActionError(null); }}
      />
    </div>
  );
}
