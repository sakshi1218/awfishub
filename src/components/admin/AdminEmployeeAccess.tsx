'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { availableAssignmentRoles, canShowRoleAssignment, isRevocableRole, isApprovedAdminRole, isActiveDepartmentGrant } from '@/lib/admin-role-assignment-utils';

type AccessData = {
  employee: { id: string; employeeId: string; name: string; status: string };
  roles: Array<{ id: string; validFrom: string; validTo: string | null; revokedAt: string | null; revokeReason: string | null; role: { code: string; name: string; isProtected: boolean }; assignedBy: { name: string } | null }>;
  departmentGrants: Array<{ id: string; validFrom: string; validTo: string | null; revokedAt: string | null; revokeReason: string | null; department: { id: string; name: string }; permission: { code: string } }>;
};
type RoleOption = { code: string; name: string; isActive: boolean; isProtected: boolean; systemAssignOnly: boolean; permissions: { code: string; scope: string }[] };

export default function AdminEmployeeAccess({ employeeId, onClose }: { employeeId: string; onClose: () => void }) {
  const { identity } = useAuth();
  const [data, setData] = useState<AccessData | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'denied' | 'error'>('loading');
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [roleCode, setRoleCode] = useState('');
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState(false);
  const [assignState, setAssignState] = useState<'idle' | 'pending' | 'error' | 'denied' | 'invalid' | 'conflict' | 'missing' | 'unavailable' | 'success'>('idle');
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokePending, setRevokePending] = useState(false);
  const [revokeMessage, setRevokeMessage] = useState('');
  const [approvedRoleCodes, setApprovedRoleCodes] = useState<string[]>([]);
  const [policyActorId, setPolicyActorId] = useState<string | null>(null);
  const canAssign = canShowRoleAssignment(identity, identity?.employee.id ?? null, employeeId);
  const actorId = identity?.employee.id ?? null;
  const approved = canAssign && policyActorId === actorId && assignState !== 'unavailable' ? approvedRoleCodes : [];
  const refreshAccess = async (signal?: AbortSignal) => {
    const r = await fetch(`/api/rbac/employees/${encodeURIComponent(employeeId)}`, { cache: 'no-store', signal });
    if (!r.ok) throw new Error(String(r.status));
    setData(await r.json());
  };
  useEffect(() => {
    const controller = new AbortController();
    setData(null); setState('loading');
    fetch(`/api/rbac/employees/${encodeURIComponent(employeeId)}`, { cache: 'no-store', signal: controller.signal })
      .then(async (r) => { if (r.status === 401 || r.status === 403) { setState('denied'); return null; } if (!r.ok) throw new Error(); return r.json(); })
      .then((body) => { if (body) { setData(body); setState('ready'); } })
      .catch((e: unknown) => { if (e instanceof Error && e.name !== 'AbortError') setState('error'); });
    return () => controller.abort();
  }, [employeeId]);
  useEffect(() => {
    setApprovedRoleCodes([]); setPolicyActorId(null); setRoles([]); setRoleCode('');
    if (!canAssign || !actorId) return;
    const controller = new AbortController();
    Promise.all([
      fetch('/api/rbac/roles', { cache: 'no-store', signal: controller.signal }),
      fetch('/api/rbac/admin-delegation-policy', { cache: 'no-store', signal: controller.signal }),
    ]).then(async ([r, p]) => {
      if (!r.ok || !p.ok) throw new Error();
      const body = await r.json(); const policy = await p.json();
      if (!Array.isArray(body.roles) || !Array.isArray(policy.approvedRoleCodes) || !policy.approvedRoleCodes.every((code: unknown) => typeof code === 'string')) throw new Error();
      if (controller.signal.aborted) return;
      setRoles(body.roles); setApprovedRoleCodes(policy.approvedRoleCodes); setPolicyActorId(actorId); setAssignState('idle');
    }).catch(() => { if (!controller.signal.aborted) setAssignState('unavailable'); });
    return () => controller.abort();
  }, [canAssign, actorId]);
  const activeRoleCodes = new Set((data?.roles ?? []).filter((assignment) => !assignment.revokedAt && Date.parse(assignment.validFrom) <= Date.now() && (!assignment.validTo || Date.parse(assignment.validTo) > Date.now())).map((assignment) => assignment.role.code));
  const assignableRoles = availableAssignmentRoles(roles, activeRoleCodes).filter(role => isApprovedAdminRole(role.code, approved));
  const submitAssignment = async () => {
    if (!canAssign || !data || data.employee.id !== employeeId || !assignableRoles.some(role => role.code === roleCode) || !reason.trim() || !confirmation || assignState === 'pending') return;
    setAssignState('pending');
    try {
      const response = await fetch(`/api/rbac/employees/${encodeURIComponent(employeeId)}/roles`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ roleCode, reason: reason.trim() }),
      });
      if (response.status === 400) return setAssignState('invalid');
      if (response.status === 401 || response.status === 403) return setAssignState('denied');
      if (response.status === 404) return setAssignState('missing');
      if (response.status === 409) return setAssignState('conflict');
      if (response.status === 503) return setAssignState('unavailable');
      if (!response.ok) return setAssignState('error');
      await refreshAccess();
      setRoleCode(''); setReason(''); setConfirmation(false); setAssignState('success');
    } catch { setAssignState('unavailable'); }
  };
  const submitRevocation = async (assignmentId: string) => {
    if (!canAssign || !revokeReason.trim() || revokePending || data?.employee.id !== employeeId || !data?.roles.some(r => r.id === assignmentId && isApprovedAdminRole(r.role.code, approved) && isRevocableRole(r, actorId, employeeId))) return;
    setRevokePending(true); setRevokeMessage('');
    try {
      const response = await fetch(`/api/rbac/assignments/${encodeURIComponent(assignmentId)}`, { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ reason: revokeReason.trim() }) });
      if (response.status === 401 || response.status === 403) { setRevokeMessage('Revocation denied by server authorization.'); return; }
      if (response.status === 409) { setRevokeMessage('This role is already revoked or no longer eligible.'); return; }
      if (response.status === 404) { setRevokeMessage('The assignment was not found.'); return; }
      if (response.status === 400) { setRevokeMessage('Provide a valid revocation reason.'); return; }
      if (response.status === 503) { setRevokeMessage('Role service is temporarily unavailable.'); return; }
      if (!response.ok) { setRevokeMessage('The role could not be revoked.'); return; }
      await refreshAccess();
      setRevokeId(null); setRevokeReason(''); setRevokeMessage('Role revoked. Historical assignment remains visible.');
    } catch { setRevokeMessage('Role service is temporarily unavailable.'); }
    finally { setRevokePending(false); }
  };
  return <div role="dialog" aria-modal="true" aria-labelledby="employee-access-title" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl bg-background p-5 shadow-xl sm:rounded-2xl" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="flex justify-between gap-4"><h2 id="employee-access-title" className="text-xl font-semibold">Employee access</h2><button autoFocus onClick={onClose} className="rounded border border-border px-3 py-1">Close</button></div>
      {state === 'loading' && <p role="status" className="py-6">Loading access details…</p>}
      {state === 'denied' && <p role="alert" className="py-6 text-destructive">Access denied for this employee’s RBAC details.</p>}
      {state === 'error' && <p role="alert" className="py-6 text-destructive">Employee access details could not be loaded.</p>}
      {state === 'ready' && data && data.employee.id === employeeId && <div className="mt-5 space-y-6"><div><h3 className="font-medium">{data.employee.name} <span className="font-mono text-xs">{data.employee.employeeId}</span></h3><p className="text-sm text-muted-foreground">{data.employee.status}</p></div>
        {canAssign && <section className="space-y-3 rounded-lg border border-border p-4" aria-labelledby="assign-role-title"><h3 id="assign-role-title" className="font-semibold">Assign role</h3>{assignState === 'unavailable' ? <p role="alert" className="text-sm text-destructive">Role delegation policy is unavailable. No role changes are enabled.</p> : <><label className="block text-sm font-medium">Role<select value={roleCode} onChange={(e) => setRoleCode(e.target.value)} className="mt-1 block h-10 w-full rounded-md border border-input bg-background px-3"><option value="">{assignableRoles.length ? 'Select an available role' : 'No approved role available'}</option>{assignableRoles.map((role) => <option key={role.code} value={role.code}>{role.name}</option>)}</select></label><label className="block text-sm font-medium">Reason<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className="mt-1 block h-10 w-full rounded-md border border-input bg-background px-3" required /></label><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmation} onChange={(e) => setConfirmation(e.target.checked)} /><span>Confirm this role assignment is required</span></label><button type="button" disabled={!assignableRoles.some(role => role.code === roleCode) || !reason.trim() || !confirmation || assignState === 'pending'} onClick={() => void submitAssignment()} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">{assignState === 'pending' ? 'Assigning…' : 'Assign role'}</button>{assignState === 'success' && <p role="status" className="text-sm">Role assigned and access details refreshed.</p>}{assignState === 'denied' && <p role="alert" className="text-sm text-destructive">Assignment denied by server authorization.</p>}{assignState === 'invalid' && <p role="alert" className="text-sm text-destructive">The request or target eligibility is invalid.</p>}{assignState === 'conflict' && <p role="alert" className="text-sm text-destructive">This role is already assigned or cannot be assigned in the current state.</p>}{assignState === 'missing' && <p role="alert" className="text-sm text-destructive">The employee or role was not found.</p>}{assignState === 'error' && <p role="alert" className="text-sm text-destructive">The role could not be assigned.</p>}</>}</section>}
        <section><h3 className="font-semibold">Role assignments</h3>{data.roles.length ? <ul className="mt-2 divide-y divide-border">{data.roles.map((r) => <li key={r.id} className="py-3 text-sm"><p className="font-medium">{r.role.name} ({r.role.code}){r.role.isProtected ? ' · Protected' : ''}</p><p className="text-muted-foreground">Valid from {new Date(r.validFrom).toLocaleString()} · {r.validTo ? `until ${new Date(r.validTo).toLocaleString()}` : 'no end date'}{r.revokedAt ? ` · Revoked ${new Date(r.revokedAt).toLocaleString()}` : ''}</p>{r.revokeReason && <p className="text-muted-foreground">Revocation reason: {r.revokeReason}</p>}{canAssign && isApprovedAdminRole(r.role.code, approved) && isRevocableRole(r, actorId, employeeId) && <><button type="button" onClick={() => { setRevokeId(r.id); setRevokeReason(''); }} className="mt-2 rounded border border-border px-3 py-1.5 text-xs">Revoke Role</button>{revokeId === r.id && <div className="mt-3 space-y-2 rounded border border-border p-3"><p>Confirm revoking {r.role.name} from {data.employee.name}?</p><label className="block">Reason<input value={revokeReason} maxLength={500} onChange={(e) => setRevokeReason(e.target.value)} className="mt-1 block h-10 w-full rounded border border-input bg-background px-3" required /></label><button type="button" disabled={!revokeReason.trim() || revokePending} onClick={() => void submitRevocation(r.id)} className="rounded bg-destructive px-3 py-2 text-destructive-foreground disabled:opacity-50">{revokePending ? 'Revoking…' : 'Confirm revocation'}</button><button type="button" disabled={revokePending} onClick={() => setRevokeId(null)} className="ml-2 rounded border px-3 py-2">Cancel</button></div>}</>}</li>)}</ul> : <p className="mt-2 text-sm text-muted-foreground">No role assignments were returned.</p>}{revokeMessage && <p role="status" className="mt-2 text-sm">{revokeMessage}</p>}</section>
        <section className="space-y-3"><h3 className="font-semibold">Department grants</h3>
          <p className="text-sm text-muted-foreground">Department delegation is not enabled for Administrators under the initial approved policy. Existing access history remains visible.</p>
          {data.departmentGrants.length ? <ul className="divide-y divide-border">{data.departmentGrants.map(g => <li key={g.id} className="py-3 text-sm">
            <p>{g.permission.code} · {g.department.name}{isActiveDepartmentGrant(g) ? ' · Active' : ''}</p>
            <p className="text-muted-foreground">Valid from {new Date(g.validFrom).toLocaleString()} · {g.validTo ? `until ${new Date(g.validTo).toLocaleString()}` : 'no end date'}{g.revokedAt ? ` · Revoked ${new Date(g.revokedAt).toLocaleString()}` : ''}</p>
            {g.revokeReason && <p className="text-muted-foreground">Revocation reason: {g.revokeReason}</p>}
          </li>)}</ul> : <p className="text-sm text-muted-foreground">No department grants have been returned.</p>}
        </section>
      </div>}
    </section>
  </div>;
}
