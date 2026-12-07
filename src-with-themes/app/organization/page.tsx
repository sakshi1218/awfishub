'use client';

import React, { useState } from 'react';
import { GitFork, Users, Building2, X, Mail, Phone, ShieldCheck } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PERMANENT_DEPARTMENTS } from '@/data/constants/departments';
import { Employee } from '@/types';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';

export default function OrganizationPage() {
  const { employees, switchEmployee } = useApp();
  const [viewMode, setViewMode] = useState<'HIERARCHY' | 'DEPARTMENT' | 'DIRECTORY'>('HIERARCHY');
  const [selectedEmp, setSelectedEmp] = useState<Employee | null>(null);

  const chairperson = employees.find((e) => e.role === 'CHAIRPERSON');
  const directors = employees.filter((e) => e.role === 'DIRECTOR');
  const opHead = employees.find((e) => e.role === 'OPERATION_HEAD');
  const leads = employees.filter((e) => e.role === 'TEAM_LEAD');
  const members = employees.filter((e) => e.role === 'FACULTY' || e.role === 'STAFF');
  const interns = employees.filter((e) => e.role === 'INTERN');

  return (
    <div className="organization-workspace space-y-6">
      <PageHeader
        title="Organization Structure & Hierarchy"
        subtitle="Chairperson → Director → Operation Head → Department / Team Lead → Team Members → Interns"
        icon={GitFork}
        badge={`${employees.length} Members • 8 Permanent Departments`}
        actions={
          <div className="flex bg-surface-2 p-1 rounded-xl border border-border">
            {(['HIERARCHY', 'DEPARTMENT', 'DIRECTORY'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setViewMode(m)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  viewMode === m
                    ? 'bg-card text-primary shadow-sm'
                    : 'text-muted'
                }`}
              >
                {m === 'HIERARCHY' ? 'Hierarchy Tree' : m === 'DEPARTMENT' ? 'Department View' : 'Directory'}
              </button>
            ))}
          </div>
        }
      />

      {viewMode === 'HIERARCHY' && (
        <div className="p-6 rounded-2xl bg-card border border-border shadow-sm overflow-x-auto">
          <div className="min-w-[780px] space-y-6">
            {chairperson && (
              <div className="flex flex-col items-center">
                <span className="text-[10px] font-bold uppercase text-warning mb-1.5">Level 1 • Chairperson</span>
                <button
                  onClick={() => setSelectedEmp(chairperson)}
                  className="p-4 rounded-2xl bg-warning/15 border-2 border-warning text-center w-72 hover:scale-[1.02] transition-transform"
                >
                  <div className="w-10 h-10 mx-auto rounded-full bg-warning text-bg font-black flex items-center justify-center text-sm">
                    {chairperson.avatarInitials}
                  </div>
                  <p className="font-bold text-sm text-text mt-2">{chairperson.name}</p>
                  <p className="text-xs text-warning font-semibold">{chairperson.designation}</p>
                  <p className="text-[10px] font-mono text-muted mt-1">{chairperson.permanentId} • {chairperson.roleSeatId}</p>
                </button>
                <div className="w-0.5 h-6 bg-border" />
              </div>
            )}

            <div className="flex flex-col items-center">
              <span className="text-[10px] font-bold uppercase text-accent mb-1.5">Level 2 • Executive Directors (3)</span>
              <div className="grid grid-cols-3 gap-4 w-full max-w-4xl">
                {directors.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => setSelectedEmp(d)}
                    className="p-3.5 rounded-xl bg-accent-soft border border-accent/30 text-center"
                  >
                    <div className="w-9 h-9 mx-auto rounded-full bg-accent text-accent-contrast font-bold flex items-center justify-center text-xs">
                      {d.avatarInitials}
                    </div>
                    <p className="font-bold text-xs text-text mt-1.5">{d.name}</p>
                    <p className="text-[11px] text-accent font-medium">{d.designation}</p>
                    <p className="text-[10px] font-mono text-muted mt-0.5">{d.permanentId}</p>
                  </button>
                ))}
              </div>
              <div className="w-0.5 h-6 bg-border" />
            </div>

            {opHead && (
              <div className="flex flex-col items-center">
                <span className="text-[10px] font-bold uppercase text-success mb-1.5">Level 3 • Operation Head</span>
                <button
                  onClick={() => setSelectedEmp(opHead)}
                  className="p-3.5 rounded-xl bg-success/15 border border-success/30 text-center w-64"
                >
                  <p className="font-bold text-xs text-text">{opHead.name}</p>
                  <p className="text-[11px] text-success font-medium">{opHead.designation}</p>
                  <p className="text-[10px] font-mono text-muted">{opHead.permanentId}</p>
                </button>
                <div className="w-0.5 h-6 bg-border" />
              </div>
            )}

            <div>
              <span className="text-[10px] font-bold uppercase text-primary block text-center mb-2">Level 4 • Department & Team Leads</span>
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5">
                {leads.map((l) => (
                  <button
                    key={l.id}
                    onClick={() => setSelectedEmp(l)}
                    className="p-3 rounded-xl bg-surface-2/50 border border-border text-center"
                  >
                    <p className="font-bold text-xs text-text truncate">{l.name}</p>
                    <p className="text-[10px] text-primary font-semibold truncate">{l.department}</p>
                    <p className="text-[9px] font-mono text-muted">{l.permanentId}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="p-4 rounded-xl bg-surface-2/30 border border-border">
                <span className="text-[10px] font-bold uppercase text-success block mb-2">Level 5 • Faculty & Staff Members</span>
                <div className="space-y-2">
                  {members.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setSelectedEmp(m)}
                      className="w-full p-2.5 rounded-lg bg-card border border-border flex justify-between items-center text-left"
                    >
                      <div>
                        <p className="text-xs font-bold text-text">{m.name}</p>
                        <p className="text-[10px] text-muted">{m.designation} • Reports to {m.reportingManagerName}</p>
                      </div>
                      <StatusBadge label={m.role} variant={m.role === 'FACULTY' ? 'success' : 'info'} />
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-surface-2/30 border border-border">
                <span className="text-[10px] font-bold uppercase text-success block mb-2">Level 6 • Interns</span>
                <div className="space-y-2">
                  {interns.map((i) => (
                    <button
                      key={i.id}
                      onClick={() => setSelectedEmp(i)}
                      className="w-full p-2.5 rounded-lg bg-card border border-border flex justify-between items-center text-left"
                    >
                      <div>
                        <p className="text-xs font-bold text-text">{i.name}</p>
                        <p className="text-[10px] text-muted">{i.designation} • Mentor: {i.reportingManagerName}</p>
                      </div>
                      <StatusBadge label={i.employmentStatus} variant={i.employmentStatus === 'Active' ? 'success' : 'warning'} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {viewMode === 'DEPARTMENT' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {PERMANENT_DEPARTMENTS.map((dept) => {
            const deptMembers = employees.filter((e) => e.department === dept.name);
            return (
              <div key={dept.id} className="p-4 rounded-2xl bg-card border border-border shadow-sm space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <span className="text-[10px] font-mono text-primary font-bold">{dept.code}</span>
                    <h3 className="text-sm font-bold text-text">{dept.name}</h3>
                  </div>
                  <StatusBadge label={`${deptMembers.length} Staff`} variant="info" />
                </div>
                <p className="text-[11px] text-muted">Lead: {dept.leadName} • Dir: {dept.directorName}</p>
                <div className="space-y-1.5 pt-2 border-t border-border">
                  {deptMembers.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setSelectedEmp(m)}
                      className="w-full text-left p-2 rounded-lg hover:bg-surface-2 text-xs flex justify-between"
                    >
                      <span className="font-semibold text-text">{m.name}</span>
                      <span className="text-[10px] font-mono text-muted">{m.permanentId}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'DIRECTORY' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {employees.map((emp) => (
            <div
              key={emp.id}
              onClick={() => setSelectedEmp(emp)}
              className="cursor-pointer p-4 rounded-2xl bg-card border border-border shadow-sm flex items-start gap-3"
            >
              <div className={`w-10 h-10 rounded-xl ${emp.avatarColor} text-text font-bold flex items-center justify-center text-xs shrink-0`}>
                {emp.avatarInitials}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-text truncate">{emp.name}</p>
                  <StatusBadge label={emp.employmentStatus} variant={emp.employmentStatus === 'Active' ? 'success' : 'warning'} />
                </div>
                <p className="text-[11px] text-primary font-semibold truncate">{emp.designation}</p>
                <p className="text-[10px] text-muted mt-1">{emp.department} • Reports to {emp.reportingManagerName}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Profile Drawer */}
      {selectedEmp && (
        <div className="fixed inset-0 z-50 flex justify-end bg-bg/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-card h-full p-6 overflow-y-auto shadow-2xl border-l border-border">
            <div className="flex items-center justify-between pb-4 border-b border-border">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 rounded-2xl ${selectedEmp.avatarColor} text-text font-black flex items-center justify-center`}>
                  {selectedEmp.avatarInitials}
                </div>
                <div>
                  <h3 className="text-base font-bold text-text">{selectedEmp.name}</h3>
                  <p className="text-xs text-primary font-semibold">{selectedEmp.designation}</p>
                  <p className="text-[10px] font-mono text-muted">{selectedEmp.permanentId} • {selectedEmp.roleSeatId}</p>
                </div>
              </div>
              <button onClick={() => setSelectedEmp(null)} className="p-1.5 rounded-lg hover:bg-surface-2">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-4 space-y-3 text-xs">
              <p className="text-text">{selectedEmp.bio}</p>
              <div className="p-3 rounded-xl bg-surface-2/50 space-y-2">
                <p className="flex items-center gap-2"><Mail className="w-3.5 h-3.5 text-muted" /> {selectedEmp.email}</p>
                <p className="flex items-center gap-2"><Phone className="w-3.5 h-3.5 text-muted" /> {selectedEmp.phone}</p>
                <p className="flex items-center gap-2"><Building2 className="w-3.5 h-3.5 text-muted" /> {selectedEmp.department} ({selectedEmp.team})</p>
                <p className="flex items-center gap-2"><Users className="w-3.5 h-3.5 text-muted" /> Reports to: {selectedEmp.reportingManagerName}</p>
              </div>
              <div>
                <h4 className="font-bold text-text mb-1.5">Responsibilities</h4>
                <ul className="list-disc list-inside space-y-1 text-muted">
                  {selectedEmp.responsibilities.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
              </div>
            </div>

            <button
              onClick={() => {
                switchEmployee(selectedEmp.id);
                setSelectedEmp(null);
              }}
              className="w-full py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-text text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <ShieldCheck className="w-4 h-4" /> Preview Platform as {selectedEmp.name}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
