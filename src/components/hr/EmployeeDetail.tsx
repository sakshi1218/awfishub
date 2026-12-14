'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, Loader2, Mail, Pencil, RefreshCw, Save, ShieldCheck, Users, UserRoundCog } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { identityHolds } from '@/lib/session-identity-client';
import { EMPLOYEE_DIRECTORY_CHANGED_EVENT, type EmployeeDirectoryRow } from '@/lib/employee-management';
import { employeeManagementBase } from '@/lib/employee-management-paths';
import { activeRoleAssignments, canFounderRevokeRole, founderAssignableRoles } from '@/lib/founder-role-management-utils';

type EmployeeDetails = EmployeeDirectoryRow & { joiningDate: string; email?: string; lifecycleHistory?: Array<{ action: string; details: string | null; createdAt: string }> };
type DepartmentOption = { id: string; name: string };
type AccessRole = { id: string; validFrom: string; validTo: string | null; revokedAt: string | null; revokeReason: string | null; role: { code: string; name: string; isProtected: boolean; systemAssignOnly?: boolean } };
type AccessData = { employee: { id: string; employeeId: string; name: string; status: string }; roles: AccessRole[] };
type RoleOption = { code: string; name: string; isActive: boolean; isProtected: boolean; systemAssignOnly: boolean };
const inputClass = 'mt-1 block w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm';

async function readResponse(response: Response) {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'Request failed (' + response.status + ').');
  return body;
}

export default function EmployeeDetail({ employeeId }: { employeeId: string }) {
  const employeeBase = employeeManagementBase(usePathname());
  const { identity, isFounder } = useAuth();
  const canManage = identityHolds(identity, 'employees.manage');
  const [employee, setEmployee] = useState<EmployeeDetails | null>(null);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [departmentOptionsError, setDepartmentOptionsError] = useState('');
  const [designations, setDesignations] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [draft, setDraft] = useState({ name: '', designation: '', joiningDate: '', departmentId: '' });
  const [verifyReason, setVerifyReason] = useState('');
  const [verifyState, setVerifyState] = useState<{ eligible: boolean; identityVerifiedAt: string | null } | null>(null);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyLoadError, setVerifyLoadError] = useState('');
  const [verifyMessage, setVerifyMessage] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [emailEditing, setEmailEditing] = useState(false);
  const [emailDraft, setEmailDraft] = useState('');
  const [emailReason, setEmailReason] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMessage, setEmailMessage] = useState('');
  const [emailError, setEmailError] = useState('');
  const [accessData, setAccessData] = useState<AccessData | null>(null);
  const [accessRoles, setAccessRoles] = useState<RoleOption[]>([]);
  const [accessState, setAccessState] = useState<'loading' | 'ready' | 'denied' | 'error'>('loading');
  const [roleCode, setRoleCode] = useState('');
  const [roleReason, setRoleReason] = useState('');
  const [roleConfirmation, setRoleConfirmation] = useState(false);
  const [roleBusy, setRoleBusy] = useState(false);
  const [roleMessage, setRoleMessage] = useState('');
  const [roleError, setRoleError] = useState('');
  const [revokeRoleId, setRevokeRoleId] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [lifecycleReason, setLifecycleReason] = useState('');
  const [lifecycleConfirm, setLifecycleConfirm] = useState(false);
  const [lifecycleBusy, setLifecycleBusy] = useState(false);
  const [lifecycleError, setLifecycleError] = useState('');
  const [lifecycleSuccess, setLifecycleSuccess] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transferConfirm, setTransferConfirm] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    setDepartmentOptionsError('');
    try {
      const response = await fetch('/api/employees/' + encodeURIComponent(employeeId), { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      const result = await readResponse(response) as EmployeeDetails;
      if (!result || typeof result.name !== 'string') throw new Error('The employee detail response was invalid.');
      setEmployee(result);
      setDraft({ name: result.name, designation: result.designation, joiningDate: result.joiningDate.slice(0, 10), departmentId: result.department?.id ?? '' });
      const [directoryResponse, optionsResponse] = await Promise.all([
        fetch('/api/employees', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }),
        fetch('/api/employees/form-options', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }),
      ]);
      if (directoryResponse.ok) {
        const rows = await directoryResponse.json() as EmployeeDirectoryRow[];
        const designationOptions = new Set<string>();
        for (const row of rows) {
          if (row.designation) designationOptions.add(row.designation);
        }
        designationOptions.add(result.designation);
        setDesignations(Array.from(designationOptions).sort());
      } else {
        setDesignations([result.designation]);
      }
      try {
        const options = await readResponse(optionsResponse) as { departments?: unknown };
        if (!options || !Array.isArray(options.departments) || !options.departments.every((item) => item && typeof item.id === 'string' && typeof item.name === 'string')) {
          throw new Error('The authorized department options response was invalid.');
        }
        const departmentOptions = new Map<string, string>((options.departments as DepartmentOption[]).map((department) => [department.id, department.name]));
        if (result.department && !departmentOptions.has(result.department.id)) departmentOptions.set(result.department.id, result.department.name);
        setDepartments(Array.from(departmentOptions, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
      } catch (cause) {
        setDepartments(result.department ? [{ id: result.department.id, name: result.department.name }] : []);
        setDepartmentOptionsError(cause instanceof Error ? cause.message : 'Authorized department options could not be loaded.');
      }
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'The employee record could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => { void refresh(); }, [refresh]);
  const refreshAccess = useCallback(async (signal?: AbortSignal) => {
    const base = '/api/rbac/employees/' + encodeURIComponent(employeeId);
    const [accessResponse, catalogueResponse] = await Promise.all([
      fetch(base, { credentials: 'same-origin', cache: 'no-store', signal, headers: { Accept: 'application/json' } }),
      fetch('/api/rbac/roles', { credentials: 'same-origin', cache: 'no-store', signal, headers: { Accept: 'application/json' } }),
    ]);
    if ([accessResponse.status, catalogueResponse.status].some((status) => status === 401 || status === 403)) {
      setAccessState('denied');
      setAccessData(null);
      return;
    }
    const [access, catalogue] = await Promise.all([readResponse(accessResponse), readResponse(catalogueResponse)]);
    if (!Array.isArray(access?.roles) || !Array.isArray(catalogue?.roles)) throw new Error('The role service returned an invalid response.');
    setAccessData(access as AccessData);
    setAccessRoles(catalogue.roles as RoleOption[]);
    setAccessState('ready');
  }, [employeeId]);
  useEffect(() => {
    if (!isFounder || !employee) return;
    const controller = new AbortController();
    setAccessState('loading');
    void refreshAccess(controller.signal).catch((cause) => {
      if (cause instanceof Error && cause.name === 'AbortError') return;
      setAccessState('error');
    });
    return () => controller.abort();
  }, [employee, isFounder, refreshAccess]);
  useEffect(() => {
    if (!isFounder || !employee) return;
    let active = true;
    setVerifyLoading(true);
    setVerifyLoadError('');
    void fetch('/api/rbac/employees/' + encodeURIComponent(employeeId) + '/verify-identity', { credentials: 'same-origin', cache: 'no-store' })
      .then(readResponse)
      .then((result) => { if (active) { setVerifyState({ eligible: result.eligible, identityVerifiedAt: result.identityVerifiedAt }); setVerifyLoadError(''); } })
      .catch((cause) => { if (active) { setVerifyState(null); setVerifyLoadError(cause instanceof Error ? cause.message : 'Identity verification status could not be loaded.'); } })
      .finally(() => { if (active) setVerifyLoading(false); });
    return () => { active = false; };
  }, [employee, employeeId, isFounder]);

  const reloadVerificationStatus = async () => {
    setVerifyLoading(true);
    setVerifyLoadError('');
    try {
      const result = await readResponse(await fetch('/api/rbac/employees/' + encodeURIComponent(employeeId) + '/verify-identity', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }));
      setVerifyState({ eligible: result.eligible, identityVerifiedAt: result.identityVerifiedAt });
    } catch (cause) {
      setVerifyState(null);
      setVerifyLoadError(cause instanceof Error ? cause.message : 'Identity verification status could not be loaded.');
    } finally { setVerifyLoading(false); }
  };

  const departmentName = useMemo(() => employee?.department?.name ?? 'Unassigned', [employee]);
  const tenure = useMemo(() => {
    if (!employee) return '';
    const joined = new Date(employee.joiningDate);
    const now = new Date();
    let months = Math.max(0, (now.getFullYear() - joined.getFullYear()) * 12 + now.getMonth() - joined.getMonth());
    if (now.getDate() < joined.getDate()) months = Math.max(0, months - 1);
    const years = Math.floor(months / 12);
    const remaining = months % 12;
    return [years ? `${years} year${years === 1 ? '' : 's'}` : '', remaining ? `${remaining} month${remaining === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ') || 'Less than a month';
  }, [employee]);
  const startEdit = () => {
    if (!employee) return;
    setDraft({ name: employee.name, designation: employee.designation, joiningDate: employee.joiningDate.slice(0, 10), departmentId: employee.department?.id ?? '' });
    setFormError(''); setSuccess(''); setEditing(true);
  };
  const save = async () => {
    if (!employee || !canManage || saving) return;
    const name = draft.name.trim();
    const designation = draft.designation.trim();
    if (!name || name.length > 120) { setFormError('Name is required and must be 120 characters or fewer.'); return; }
    if (!designation || designation.length > 120) { setFormError('Select a designation from the authorized directory list.'); return; }
    if (draft.departmentId !== (employee.department?.id ?? '') && (transferReason.trim().length < 3 || !transferConfirm)) {
      setFormError('Confirm the department transfer and provide a reason of at least 3 characters.'); return;
    }
    const date = new Date(draft.joiningDate + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.joiningDate) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== draft.joiningDate) {
      setFormError('Enter a valid joining date.'); return;
    }
    if (draft.departmentId && !departments.some((item) => item.id === draft.departmentId)) { setFormError('Choose a department from the authorized directory list.'); return; }
    setSaving(true); setFormError(''); setSuccess('');
    let changed = false;
    try {
      const profile: Record<string, string> = {};
      if (name !== employee.name) profile.name = name;
      if (designation !== employee.designation) profile.designation = designation;
      if (draft.joiningDate !== employee.joiningDate.slice(0, 10)) profile.joiningDate = draft.joiningDate;
      if (Object.keys(profile).length) {
        await readResponse(await fetch('/api/employees/' + encodeURIComponent(employee.id), { method: 'PATCH', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(profile) }));
        changed = true;
        window.dispatchEvent(new Event(EMPLOYEE_DIRECTORY_CHANGED_EVENT));
      }
      const currentDepartmentId = employee.department?.id ?? '';
      if (draft.departmentId !== currentDepartmentId) {
        await readResponse(await fetch('/api/employees/' + encodeURIComponent(employee.id) + '/department', { method: 'PATCH', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ departmentId: draft.departmentId, reason: transferReason.trim() }) }));
        changed = true;
        setTransferReason(''); setTransferConfirm(false);
        window.dispatchEvent(new Event(EMPLOYEE_DIRECTORY_CHANGED_EVENT));
      }
      if (!changed) { setSuccess('No changes to save.'); setEditing(false); return; }
      await refresh();
      setEditing(false);
      setSuccess('Employee information saved.');
    } catch (cause) {
      if (changed) {
        await refresh();
        window.dispatchEvent(new Event(EMPLOYEE_DIRECTORY_CHANGED_EVENT));
      }
      setFormError(cause instanceof Error ? (changed ? 'Some changes were saved, but another update failed: ' + cause.message : cause.message) : 'Employee information could not be saved.');
    } finally { setSaving(false); }
  };

  const changeLifecycle = async () => {
    if (!employee || !canManage || lifecycleBusy || lifecycleReason.trim().length < 3 || !lifecycleConfirm) return;
    const action = employee.status === 'INACTIVE' ? 'reactivate' : 'deactivate';
    setLifecycleBusy(true); setLifecycleError(''); setLifecycleSuccess('');
    try {
      await readResponse(await fetch(`/api/employees/${encodeURIComponent(employee.id)}/${action}`, {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ reason: lifecycleReason.trim() }),
      }));
      await refresh();
      setLifecycleReason(''); setLifecycleConfirm(false);
      setLifecycleSuccess(action === 'deactivate' ? 'Employee deactivated.' : 'Employee reactivated.');
      window.dispatchEvent(new Event(EMPLOYEE_DIRECTORY_CHANGED_EVENT));
    } catch (cause) {
      setLifecycleError(cause instanceof Error ? cause.message : 'Employment status could not be changed.');
    } finally { setLifecycleBusy(false); }
  };

  const verifyIdentity = async () => {
    if (verifyReason.trim().length < 3 || verifyBusy) return;
    setVerifyBusy(true); setVerifyMessage('');
    try {
      const result = await readResponse(await fetch('/api/rbac/employees/' + encodeURIComponent(employeeId) + '/verify-identity', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ reason: verifyReason.trim() }) }));
      setVerifyState({ eligible: true, identityVerifiedAt: result.identityVerifiedAt });
      setVerifyReason('');
      await refresh();
      window.dispatchEvent(new Event(EMPLOYEE_DIRECTORY_CHANGED_EVENT));
      try {
        const latest = await readResponse(await fetch('/api/rbac/employees/' + encodeURIComponent(employeeId) + '/verify-identity', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }));
        setVerifyState({ eligible: latest.eligible, identityVerifiedAt: latest.identityVerifiedAt });
        setVerifyMessage('Identity verification recorded and refreshed.');
      } catch {
        setVerifyMessage('Identity verification was recorded, but its latest status could not be reloaded. Refresh the profile to confirm.');
      }
    } catch (cause) { setVerifyMessage(cause instanceof Error ? cause.message : 'Identity verification failed.'); }
    finally { setVerifyBusy(false); }
  };

  const correctEmail = async () => {
    const correctedEmail = emailDraft.trim();
    if (!employee || !isFounder || emailBusy) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correctedEmail) || correctedEmail.length > 254) {
      setEmailError('Enter a valid email address (254 characters or fewer).'); return;
    }
    if (emailReason.trim().length < 3 || emailReason.trim().length > 500) {
      setEmailError('Provide a correction reason between 3 and 500 characters.'); return;
    }
    setEmailBusy(true); setEmailError(''); setEmailMessage('');
    try {
      await readResponse(await fetch('/api/rbac/employees/' + encodeURIComponent(employee.id) + '/correct-email', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email: correctedEmail, reason: emailReason.trim() }),
      }));
      setEmailEditing(false); setEmailReason(''); setEmailDraft('');
      setEmailMessage('Email corrected. Previous invitations were invalidated; Founder identity verification is required again before access can be assigned.');
      await refresh();
      window.dispatchEvent(new Event(EMPLOYEE_DIRECTORY_CHANGED_EVENT));
    } catch (cause) {
      setEmailError(cause instanceof Error ? cause.message : 'The employee email could not be corrected.');
    } finally { setEmailBusy(false); }
  };

  const currentRoles = activeRoleAssignments(accessData?.roles ?? []) as AccessRole[];
  const currentRoleCodes = new Set(currentRoles.map((assignment) => assignment.role.code));
  const assignableRoles = founderAssignableRoles(accessRoles, currentRoleCodes);
  const actorId = identity?.employee.id ?? null;
  const assignRole = async () => {
    if (!isFounder || !employee || roleBusy || !roleConfirmation || roleReason.trim().length < 3 || !assignableRoles.some((role) => role.code === roleCode)) return;
    setRoleBusy(true); setRoleError(''); setRoleMessage('');
    try {
      await readResponse(await fetch('/api/rbac/employees/' + encodeURIComponent(employee.id) + '/roles', {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ roleCode, reason: roleReason.trim() }),
      }));
      setRoleCode(''); setRoleReason(''); setRoleConfirmation(false);
      try {
        await refreshAccess();
        setRoleMessage('Role assigned. Active role information has been refreshed.');
      } catch {
        setRoleMessage('Role assigned successfully, but refreshed role information could not be loaded. Try refreshing the profile.');
      }
      window.dispatchEvent(new Event(EMPLOYEE_DIRECTORY_CHANGED_EVENT));
    } catch (cause) {
      setRoleError(cause instanceof Error ? cause.message : 'The role could not be assigned.');
    } finally { setRoleBusy(false); }
  };
  const revokeRole = async (assignment: AccessRole) => {
    const catalogueRole = accessRoles.find((role) => role.code === assignment.role.code);
    if (!isFounder || !employee || !catalogueRole || revokeBusy || revokeReason.trim().length < 3 || !canFounderRevokeRole({ ...assignment, role: { ...assignment.role, systemAssignOnly: catalogueRole.systemAssignOnly } }, actorId, employee.id)) return;
    setRevokeBusy(true); setRoleError(''); setRoleMessage('');
    try {
      await readResponse(await fetch('/api/rbac/assignments/' + encodeURIComponent(assignment.id), {
        method: 'PATCH', credentials: 'same-origin', headers: { 'content-type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ reason: revokeReason.trim() }),
      }));
      setRevokeRoleId(null); setRevokeReason('');
      try {
        await refreshAccess();
        setRoleMessage('Role revoked. The assignment history remains in the audit trail.');
      } catch {
        setRoleMessage('Role revoked successfully, but refreshed role information could not be loaded. Try refreshing the profile.');
      }
      window.dispatchEvent(new Event(EMPLOYEE_DIRECTORY_CHANGED_EVENT));
    } catch (cause) {
      setRoleError(cause instanceof Error ? cause.message : 'The role could not be revoked.');
    } finally { setRevokeBusy(false); }
  };

  if (loading && !employee) return <main className="mx-auto max-w-5xl p-8"><p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin"/>Loading employee…</p></main>;
  if (loadError && !employee) return <main className="mx-auto max-w-3xl space-y-4 p-6"><Link href={employeeBase} className="inline-flex items-center gap-2 text-sm font-semibold"><ArrowLeft className="h-4 w-4"/>Employee directory</Link><section role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800"><AlertCircle className="mb-2 h-5 w-5"/><h1 className="font-semibold">Employee record unavailable</h1><p className="mt-1">{loadError}</p><button type="button" onClick={() => void refresh()} className="mt-3 rounded-lg border border-rose-300 px-3 py-2 font-semibold">Try again</button></section></main>;
  if (!employee) return null;

  return <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <PageHeader title={employee.name} subtitle={employee.employeeId + ' · ' + employee.designation} icon={Users} badge="Employee profile" actions={<Link href={employeeBase} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold"><ArrowLeft className="h-4 w-4"/>Directory</Link>} />
    {loadError && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Profile loaded, but department or designation options may be incomplete: {loadError}</p>}
    {success && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</p>}
    {isFounder && <section className="rounded-2xl border border-border bg-card p-5 sm:p-7" aria-labelledby="roles-access-title">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="roles-access-title" className="flex items-center gap-2 text-lg font-semibold"><UserRoundCog className="h-5 w-5 text-primary"/>Roles &amp; Access</h2><p className="mt-1 text-sm text-muted-foreground">Role options and assignment changes use the existing verified RBAC APIs and audit trail.</p></div>{accessState === 'loading' && <Loader2 aria-label="Loading role access" className="h-4 w-4 animate-spin text-muted-foreground"/>}</div>
      {accessState === 'loading' && <p role="status" className="mt-4 text-sm text-muted-foreground">Loading role access…</p>}
      {accessState === 'denied' && <div role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><p>Your current session is not authorized to view RBAC details for this employee.</p></div>}
      {accessState === 'error' && <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><p>Role access could not be loaded.</p><button type="button" onClick={() => { setAccessState('loading'); void refreshAccess().catch(() => setAccessState('error')); }} className="mt-2 rounded-lg border border-rose-300 px-3 py-2 font-semibold">Try again</button></div>}
      {accessState === 'ready' && accessData && accessData.employee.id === employee.id && <div className="mt-5 space-y-6">
        <div><h3 className="font-semibold">Current active roles</h3>{currentRoles.length ? <ul className="mt-2 divide-y divide-border">{currentRoles.map((assignment) => {
          const catalogueRole = accessRoles.find((role) => role.code === assignment.role.code);
          const canRevoke = !!catalogueRole && canFounderRevokeRole({ ...assignment, role: { ...assignment.role, systemAssignOnly: catalogueRole.systemAssignOnly } }, actorId, employee.id);
          return <li key={assignment.id} className="py-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-medium">{assignment.role.name} <span className="font-mono text-xs text-muted-foreground">{assignment.role.code}</span>{assignment.role.isProtected && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs">Protected</span>}</p><p className="mt-1 text-muted-foreground">Active since {new Date(assignment.validFrom).toLocaleDateString()}</p></div>{canRevoke && <button type="button" onClick={() => { setRevokeRoleId(assignment.id); setRevokeReason(''); setRoleError(''); }} className="rounded-lg border border-border px-3 py-2 text-sm font-semibold">Revoke Role</button>}</div>
            {revokeRoleId === assignment.id && canRevoke && <div className="mt-3 space-y-3 rounded-xl border border-border bg-muted/30 p-4"><p className="font-medium">Confirm revoking {assignment.role.name} from {employee.name}.</p><label className="block text-sm font-medium">Revocation reason<input required maxLength={500} className={inputClass} value={revokeReason} onChange={(event) => setRevokeReason(event.target.value)}/></label><div className="flex gap-2"><button type="button" onClick={() => void revokeRole(assignment)} disabled={revokeBusy || revokeReason.trim().length < 3} className="inline-flex items-center gap-2 rounded-lg bg-destructive px-3 py-2 text-sm font-semibold text-destructive-foreground disabled:opacity-50">{revokeBusy && <Loader2 className="h-4 w-4 animate-spin"/>}{revokeBusy ? 'Revoking…' : 'Confirm revocation'}</button><button type="button" onClick={() => setRevokeRoleId(null)} disabled={revokeBusy} className="rounded-lg border border-border px-3 py-2 text-sm font-semibold">Cancel</button></div></div>}
          </li>;
        })}</ul> : <p className="mt-2 text-sm text-muted-foreground">No active role assignments.</p>}</div>
        <div className="border-t border-border pt-5"><h3 className="font-semibold">Assign role</h3>{actorId === employee.id && <p className="mt-2 text-sm text-muted-foreground">The server does not allow an actor to change their own roles.</p>}<div className="mt-3 grid max-w-2xl gap-4">
          <label className="text-sm font-medium">Role from RBAC catalogue<select className={inputClass} value={roleCode} onChange={(event) => setRoleCode(event.target.value)}><option value="">{assignableRoles.length ? 'Select an eligible role' : 'No eligible role available'}</option>{assignableRoles.map((role) => <option key={role.code} value={role.code}>{role.name}</option>)}</select></label>
          <label className="text-sm font-medium">Assignment reason<input required maxLength={500} className={inputClass} value={roleReason} onChange={(event) => setRoleReason(event.target.value)} placeholder="Why is this role required?"/></label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={roleConfirmation} onChange={(event) => setRoleConfirmation(event.target.checked)} className="mt-0.5"/><span>Confirm assignment of the selected role to {employee.name}.</span></label>
          <div><button type="button" onClick={() => void assignRole()} disabled={actorId === employee.id || roleBusy || !roleCode || roleReason.trim().length < 3 || !roleConfirmation} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{roleBusy && <Loader2 className="h-4 w-4 animate-spin"/>}{roleBusy ? 'Assigning…' : 'Assign Role'}</button></div>
        </div></div>
      </div>}
      {roleError && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{roleError}</p>}
      {roleMessage && <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{roleMessage}</p>}
    </section>}
    <section className="rounded-2xl border border-border bg-card p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-lg font-semibold">Employment information</h2><p className="mt-1 text-sm text-muted-foreground">Profile changes use the existing permission-checked employee APIs.</p></div>{canManage && !editing && <button type="button" onClick={startEdit} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"><Pencil className="h-4 w-4"/>Edit permitted fields</button>}{loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground"/>}</div>
      {editing ? <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium">Name<input className={inputClass} maxLength={120} value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}/></label>
        <label className="text-sm font-medium">Designation<select className={inputClass} value={draft.designation} onChange={(event) => setDraft((current) => ({ ...current, designation: event.target.value }))}>{designations.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label className="text-sm font-medium">Department<select className={inputClass} disabled={!!departmentOptionsError} value={draft.departmentId} onChange={(event) => setDraft((current) => ({ ...current, departmentId: event.target.value }))}><option value="" disabled>Select a department</option>{departments.map((value) => <option key={value.id} value={value.id}>{value.name}{value.id === employee.department?.id ? ' (current)' : ''}</option>)}</select><span className="mt-1 block text-xs text-muted-foreground">Options include active departments within your employee management scope. The server rechecks destination scope and active status.</span></label>
        {departmentOptionsError && <p role="alert" className="sm:col-span-2 text-sm text-rose-700">Department options could not be loaded: {departmentOptionsError}</p>}
        {draft.departmentId !== (employee.department?.id ?? '') && <div className="sm:col-span-2 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4"><label className="block text-sm font-medium">Transfer reason<textarea required minLength={3} maxLength={500} rows={2} className={inputClass} value={transferReason} onChange={(event) => setTransferReason(event.target.value)}/></label><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={transferConfirm} onChange={(event) => setTransferConfirm(event.target.checked)} className="mt-0.5"/><span>Confirm transferring {employee.name} to the selected department.</span></label></div>}
        <label className="text-sm font-medium">Joining date<input type="date" className={inputClass} value={draft.joiningDate} min="1950-01-01" max="2100-12-31" onChange={(event) => setDraft((current) => ({ ...current, joiningDate: event.target.value }))}/></label>
        {formError && <p role="alert" className="sm:col-span-2 text-sm text-rose-700">{formError}</p>}
        <div className="sm:col-span-2 flex gap-2"><button type="button" onClick={() => void save()} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin"/> : <Save className="h-4 w-4"/>}{saving ? 'Saving…' : 'Save changes'}</button><button type="button" onClick={() => { setEditing(false); setFormError(''); }} disabled={saving} className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold">Cancel</button></div>
      </div> : <dl className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2">
        <div><dt className="text-xs font-medium text-muted-foreground">Employee ID</dt><dd className="mt-1 text-sm font-semibold">{employee.employeeId}</dd></div>
        <div><dt className="text-xs font-medium text-muted-foreground">Employment status</dt><dd className="mt-1"><StatusBadge label={employee.status.replace(/_/g, ' ')} variant={employee.status === 'ACTIVE' ? 'success' : employee.status === 'INACTIVE' ? 'danger' : 'default'}/></dd></div>
        <div><dt className="text-xs font-medium text-muted-foreground">Department</dt><dd className="mt-1 text-sm">{departmentName}</dd></div>
        <div><dt className="text-xs font-medium text-muted-foreground">Designation</dt><dd className="mt-1 text-sm">{employee.designation || '—'}</dd></div>
        <div><dt className="text-xs font-medium text-muted-foreground">Joining date</dt><dd className="mt-1 text-sm">{new Date(employee.joiningDate).toLocaleDateString()}</dd></div>
        <div><dt className="text-xs font-medium text-muted-foreground">Tenure</dt><dd className="mt-1 text-sm">{tenure}</dd></div>
        {employee.email && <div><dt className="text-xs font-medium text-muted-foreground">Work email</dt><dd className="mt-1 text-sm">{employee.email}</dd></div>}
      </dl>}
      {!canManage && <p className="mt-5 border-t border-border pt-4 text-sm text-muted-foreground">You can view this profile. Editing requires effective employees.manage permission and record scope.</p>}
    </section>
    <section className="rounded-2xl border border-border bg-card p-5 sm:p-7" aria-labelledby="lifecycle-history-title">
      <h2 id="lifecycle-history-title" className="text-lg font-semibold">Lifecycle history</h2>
      {!employee.lifecycleHistory?.length ? <p className="mt-3 text-sm text-muted-foreground">No department transfer or status change is recorded.</p> : <ol className="mt-4 divide-y divide-border">{employee.lifecycleHistory.map((entry, index) => {
        let details: Record<string, unknown> = {};
        try { const parsed = entry.details ? JSON.parse(entry.details) : {}; if (parsed && typeof parsed === 'object') details = parsed; } catch { /* Older or malformed audit payloads remain readable as a generic event. */ }
        const reason = typeof details.reason === 'string' ? details.reason : '';
        const before = (details.before as Record<string, unknown> | undefined) ?? {};
        const after = (details.after as Record<string, unknown> | undefined) ?? {};
        const label = entry.action === 'EMPLOYEE_TRANSFER' ? 'Department transfer' : entry.action === 'EMPLOYEE_DEACTIVATE' ? 'Deactivated' : 'Reactivated';
        return <li key={`${entry.createdAt}-${index}`} className="py-3"><p className="text-sm font-semibold">{label}<span className="ml-2 font-normal text-muted-foreground">{new Date(entry.createdAt).toLocaleString()}</span></p><p className="mt-1 text-sm text-muted-foreground">{entry.action === 'EMPLOYEE_TRANSFER' ? `Department changed (${String(before.departmentId ?? 'unassigned')} → ${String(after.departmentId ?? 'unassigned')}).` : `${String(before.status ?? '—')} → ${String(after.status ?? '—')}.`}</p>{reason && <p className="mt-1 text-sm">Reason: {reason}</p>}</li>;
      })}</ol>}
    </section>
    {canManage && <section className="rounded-2xl border border-border bg-card p-5 sm:p-7" aria-labelledby="lifecycle-title">
      <h2 id="lifecycle-title" className="text-lg font-semibold">Employee lifecycle</h2>
      <p className="mt-1 text-sm text-muted-foreground">Status changes require a confirmation and are recorded with your reason. Existing active roles or access grants must be revoked separately before deactivation.</p>
      {lifecycleSuccess && <p role="status" className="mt-3 text-sm text-emerald-700">{lifecycleSuccess}</p>}
      {lifecycleError && <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{lifecycleError}</p>}
      <div className="mt-4 grid max-w-2xl gap-3">
        <label className="text-sm font-medium">{employee.status === 'INACTIVE' ? 'Reactivation reason' : 'Deactivation reason'}<textarea required minLength={3} maxLength={500} rows={3} className={inputClass} value={lifecycleReason} onChange={(event) => setLifecycleReason(event.target.value)}/></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={lifecycleConfirm} onChange={(event) => setLifecycleConfirm(event.target.checked)} className="mt-0.5"/><span>Confirm {employee.status === 'INACTIVE' ? 'reactivating' : 'deactivating'} {employee.name}.</span></label>
        <div><button type="button" onClick={() => void changeLifecycle()} disabled={lifecycleBusy || lifecycleReason.trim().length < 3 || !lifecycleConfirm} className={`rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50 ${employee.status === 'INACTIVE' ? 'bg-primary text-primary-foreground' : 'bg-destructive text-destructive-foreground'}`}>{lifecycleBusy ? 'Saving…' : employee.status === 'INACTIVE' ? 'Reactivate employee' : 'Deactivate employee'}</button></div>
      </div>
    </section>}
    {isFounder && <section className="rounded-2xl border border-border bg-card p-5 sm:p-7">
      <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5 text-primary"/>Founder identity verification</h2>
      {verifyLoading && <p role="status" className="mt-3 text-sm text-muted-foreground">Loading identity-verification status…</p>}
      {!verifyLoading && verifyLoadError && <div role="alert" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p>Could not load identity-verification status: {verifyLoadError}</p><button type="button" onClick={() => void reloadVerificationStatus()} className="mt-2 rounded-lg border border-amber-300 px-3 py-1.5 font-semibold">Retry</button></div>}
      {!verifyLoading && !verifyLoadError && verifyState && (verifyState.identityVerifiedAt ? <p className="mt-3 text-sm">Verified on {new Date(verifyState.identityVerifiedAt).toLocaleString()}.</p> : !verifyState.eligible ? <p className="mt-3 text-sm text-muted-foreground">Only active, non-demo employee records can be verified.</p> : <div className="mt-4 space-y-3"><label className="block text-sm font-medium">Verification reason<input className={inputClass} value={verifyReason} maxLength={500} onChange={(event) => setVerifyReason(event.target.value)} placeholder="Record why this employee identity was verified"/></label><button type="button" onClick={() => void verifyIdentity()} disabled={verifyBusy || verifyReason.trim().length < 3} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{verifyBusy ? 'Recording…' : 'Verify employee identity'}</button></div>)}
      {verifyMessage && <p role="status" className="mt-3 text-sm">{verifyMessage}</p>}
    </section>}
    {isFounder && <section className="rounded-2xl border border-border bg-card p-5 sm:p-7">
      <h2 className="flex items-center gap-2 font-semibold"><Mail className="h-5 w-5 text-primary"/>Founder email correction</h2>
      <p className="mt-2 text-sm text-muted-foreground">For active, unlinked, non-protected employees only. Existing access grants must be revoked through the authorized access workflow first. A correction invalidates outstanding invitations and requires fresh identity verification.</p>
      {!emailEditing ? <button type="button" onClick={() => { setEmailDraft(employee.email ?? ''); setEmailError(''); setEmailMessage(''); setEmailEditing(true); }} disabled={emailBusy} className="mt-4 rounded-xl border border-border px-4 py-2.5 text-sm font-semibold">Correct employee email</button> : <div className="mt-4 grid max-w-2xl gap-4">
        <label className="text-sm font-medium">Correct work email<input type="email" required maxLength={254} autoComplete="off" className={inputClass} value={emailDraft} onChange={(event) => setEmailDraft(event.target.value)}/></label>
        <label className="text-sm font-medium">Correction reason<textarea required minLength={3} maxLength={500} rows={3} className={inputClass} value={emailReason} onChange={(event) => setEmailReason(event.target.value)} placeholder="Record why the employee email needs correction"/></label>
        {emailError && <p role="alert" className="text-sm text-rose-700">{emailError}</p>}
        <div className="flex gap-2"><button type="button" onClick={() => void correctEmail()} disabled={emailBusy || emailReason.trim().length < 3 || !emailDraft.trim()} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{emailBusy && <Loader2 className="h-4 w-4 animate-spin"/>}{emailBusy ? 'Correcting…' : 'Save email correction'}</button><button type="button" onClick={() => { setEmailEditing(false); setEmailError(''); }} disabled={emailBusy} className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold">Cancel</button></div>
      </div>}
      {emailMessage && <p role="status" className="mt-3 text-sm text-emerald-700">{emailMessage}</p>}
    </section>}
    <div className="flex justify-end"><button type="button" onClick={() => void refresh()} disabled={loading} className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground"><RefreshCw className="h-4 w-4"/>Refresh profile</button></div>
  </main>;
}
