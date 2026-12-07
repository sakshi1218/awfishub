'use client';

import React, { useState } from 'react';
import { Settings, ShieldCheck, AlertCircle, Users } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { RoleType } from '@/types';
import { ROLE_CONFIGS } from '@/data/constants/roles';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import ThemeSwitcher from '@/components/layout/ThemeSwitcher';

const ROLES: RoleType[] = [
  'CHAIRPERSON',
  'DIRECTOR',
  'OPERATION_HEAD',
  'TEAM_LEAD',
  'FACULTY',
  'STAFF',
  'INTERN',
];

export default function SettingsAndPermissionsPage() {
  const { permissionMatrix, togglePermission, currentRole, employees } = useApp();
  const [selectedRole, setSelectedRole] = useState<RoleType>(currentRole);
  const [accessMode, setAccessMode] = useState<'role' | 'employee'>('role');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(employees[0]?.id ?? '');
  const [employeeOverrides, setEmployeeOverrides] = useState<Record<string, Record<string, Record<string, boolean>>>>({});
  const selectedEmployee = employees.find((employee) => employee.id === selectedEmployeeId);
  const employeeRole = selectedEmployee?.role ?? currentRole;

  const toggleEmployeePermission = (moduleName: string, field: string, currentValue: boolean) => {
    if (!selectedEmployee) return;
    setEmployeeOverrides((previous) => ({
      ...previous,
      [selectedEmployee.id]: {
        ...previous[selectedEmployee.id],
        [moduleName]: {
          ...previous[selectedEmployee.id]?.[moduleName],
          [field]: !currentValue,
        },
      },
    }));
  };

  return (
    <div className="settings-workspace space-y-6">
      <PageHeader
        title="Role & Permission Simulation Matrix"
        subtitle="Configure visual module permissions (View, Create, Edit, Delete, Approve, Export) and scopes across all 7 roles."
        icon={Settings}
        actions={
          <ThemeSwitcher
            triggerClassName="px-3.5 py-2 rounded-xl border border-border bg-card text-xs font-bold flex items-center gap-1.5"
            iconClassName="w-4 h-4"
            showLabel
          />
        }
      />

      {/* Explicit Frontend Simulation Notice */}
      <div className="p-4 rounded-2xl bg-warning/15 border border-warning/30 flex items-start gap-3 text-xs text-warning">
        <AlertCircle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
        <div>
          <span className="font-bold">Visual Permission Simulation Only:</span> This matrix demonstrates frontend role-based UI visibility and scopes using mock state. It does not implement server-side authentication or backend security enforcement.
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button onClick={() => setAccessMode('role')} className={`px-3.5 py-2 rounded-xl text-xs font-bold ${accessMode === 'role' ? 'bg-primary text-text' : 'bg-card border border-border text-text'}`}>Role defaults</button>
        <button onClick={() => setAccessMode('employee')} className={`px-3.5 py-2 rounded-xl text-xs font-bold ${accessMode === 'employee' ? 'bg-primary text-text' : 'bg-card border border-border text-text'}`}>Employee access</button>
      </div>

      {accessMode === 'role' && <div className="flex flex-wrap gap-2">
        {ROLES.map((r) => (
          <button
            key={r}
            onClick={() => setSelectedRole(r)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              selectedRole === r
                ? 'bg-primary text-text shadow-sm'
                : 'bg-card border border-border text-text'
            }`}
          >
            {ROLE_CONFIGS[r].title}
          </button>
        ))}
      </div>
      }

      {accessMode === 'employee' && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border p-4 border-info/30 bg-info/15">
          <Users className="h-4 w-4 text-primary" />
          <label htmlFor="employee-access" className="text-xs font-bold text-text">Employee</label>
          <select id="employee-access" value={selectedEmployeeId} onChange={(event) => setSelectedEmployeeId(event.target.value)} className="rounded-xl border px-3 py-2 text-xs border-border bg-card dark:text-text">
            {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.designation}</option>)}
          </select>
          <span className="text-[11px] text-muted">Base role: {employeeRole.replace(/_/g, ' ')}</span>
        </div>
      )}

      {/* Permission Matrix Table */}
      <div className="rounded-2xl border border-border bg-card shadow-sm overflow-x-auto">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" />
            <span className="text-xs font-bold text-text">
              {accessMode === 'employee' ? `Access for: ${selectedEmployee?.name ?? 'Select an employee'}` : `Permissions for: ${ROLE_CONFIGS[selectedRole].title}`}
            </span>
          </div>
          <span className="text-[11px] text-muted">{accessMode === 'employee' ? 'Employee-specific access overrides' : ROLE_CONFIGS[selectedRole].description}</span>
        </div>

        <table className="w-full text-left text-xs">
          <thead className="bg-surface-2/60 border-b border-border text-[10px] font-bold uppercase text-muted">
            <tr>
              <th className="py-3 px-4">Module</th>
              <th className="py-3 px-4">Scope</th>
              <th className="py-3 px-4 text-center">View</th>
              <th className="py-3 px-4 text-center">Create</th>
              <th className="py-3 px-4 text-center">Edit</th>
              <th className="py-3 px-4 text-center">Delete</th>
              <th className="py-3 px-4 text-center">Approve</th>
              <th className="py-3 px-4 text-center">Export</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {permissionMatrix.map((row) => {
              const base = row.rolePermissions[accessMode === 'employee' ? employeeRole : selectedRole];
              const p = accessMode === 'employee' && selectedEmployee
                ? { ...base, ...employeeOverrides[selectedEmployee.id]?.[row.module] }
                : base;
              return (
                <tr key={row.module} className="hover:bg-surface-2/30">
                  <td className="py-3 px-4 font-bold text-text">{row.module}</td>
                  <td className="py-3 px-4">
                    <StatusBadge label={p.scope} variant={p.scope === 'Company' ? 'success' : p.scope === 'None' ? 'danger' : 'info'} />
                  </td>
                  {(['view', 'create', 'edit', 'delete', 'approve', 'export'] as const).map((field) => (
                    <td key={field} className="py-3 px-4 text-center">
                      <input
                        type="checkbox"
                        checked={p[field]}
                        onChange={() => accessMode === 'employee' ? toggleEmployeePermission(row.module, field, p[field]) : togglePermission(row.module, selectedRole, field)}
                        className="rounded text-primary cursor-pointer"
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
