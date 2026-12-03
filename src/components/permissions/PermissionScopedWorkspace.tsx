'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  Download,
  Edit3,
  LockKeyhole,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  ACTIONS,
  EmployeePermission,
  ModuleFeature,
  PermissionAction,
  PermissionModule,
  getEnabledFeatures,
} from '@/lib/permissions';
import {
  mockAgreements,
  mockCollegeVisits,
  mockFDPSessions,
  mockInterestedClients,
  mockSalesFollowUps,
  mockTieups,
} from '@/data/mock/salesCRM';
import { FOUNDER_PILLARS } from '@/data/mock/founderPillars';
import { PERMANENT_DEPARTMENTS } from '@/data/constants/departments';

interface ScopedRecord {
  id: string;
  title: string;
  subtitle: string;
  meta: string;
  status: string;
}

interface PermissionScopedWorkspaceProps {
  modules: PermissionModule[];
  permission?: EmployeePermission;
}

export default function PermissionScopedWorkspace({
  modules,
  permission,
}: PermissionScopedWorkspaceProps) {
  const {
    currentEmployee,
    employees,
    tasks,
    dailyReports,
    courses,
    batches,
    students,
    campaigns,
    socialMetrics,
    podcasts,
    reels,
    technicalBugs,
    expenseClaims,
    recurringBills,
    gstRecords,
    roleSeats,
  } = useApp();

  const [activeModule, setActiveModule] = useState<PermissionModule>(modules[0]);

  useEffect(() => {
    if (!modules.includes(activeModule) && modules.length > 0) {
      setActiveModule(modules[0]);
    }
  }, [modules, activeModule]);

  const enabledFeatures = useMemo(
    () => getEnabledFeatures(permission, activeModule),
    [permission, activeModule]
  );

  const [activeFeatureId, setActiveFeatureId] = useState<string>(
    enabledFeatures[0]?.id ?? ''
  );

  useEffect(() => {
    if (!enabledFeatures.some((f) => f.id === activeFeatureId)) {
      setActiveFeatureId(enabledFeatures[0]?.id ?? '');
    }
  }, [enabledFeatures, activeFeatureId]);

  const activeFeature: ModuleFeature | undefined = enabledFeatures.find(
    (f) => f.id === activeFeatureId
  );

  // Local interactive record state keyed by `${module}::${featureName}`
  const [localRecords, setLocalRecords] = useState<Record<string, ScopedRecord[]>>({});
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingRecord, setEditingRecord] = useState<ScopedRecord | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formMeta, setFormMeta] = useState('');
  const [formStatus, setFormStatus] = useState('Active');
  const [actionMessage, setActionMessage] = useState('');

  const buildSeedRecords = (mod: PermissionModule, featureName: string): ScopedRecord[] => {
    // Sales
    if (mod === 'Sales') {
      if (featureName === 'College Visits') {
        return mockCollegeVisits.slice(0, 6).map((v) => ({
          id: v.id,
          title: v.collegeName,
          subtitle: `TPO: ${v.tpoName} · Owner: ${v.assignedEmployee}`,
          meta: `Visit: ${v.visitDate}`,
          status: v.outcome,
        }));
      }
      if (featureName === 'FDP Sessions') {
        return mockFDPSessions.slice(0, 6).map((f) => ({
          id: f.id,
          title: f.sessionTitle,
          subtitle: `${f.collegeName} · ${f.assignedEmployee}`,
          meta: `Date: ${f.actualDate || f.proposedDate}`,
          status: f.status,
        }));
      }
      if (featureName === 'Tie-ups') {
        return mockTieups.slice(0, 6).map((t) => ({
          id: t.id,
          title: t.collegeName,
          subtitle: `${t.partnershipType} · ${t.assignedEmployee}`,
          meta: t.scopeOfCollaboration,
          status: t.status,
        }));
      }
      if (featureName === 'Interested Clients') {
        return mockInterestedClients.slice(0, 6).map((c) => ({
          id: c.id,
          title: `${c.contactPerson} — ${c.clientName}`,
          subtitle: c.interestedServices.join(', '),
          meta: c.phone,
          status: c.stage,
        }));
      }
      if (featureName === 'Agreements') {
        return mockAgreements.slice(0, 6).map((a) => ({
          id: a.id,
          title: a.title,
          subtitle: `${a.collegeName} · Ref: ${a.referenceNumber}`,
          meta: `Signed: ${a.signingDate}`,
          status: a.status,
        }));
      }
      if (featureName === 'Follow-ups') {
        return mockSalesFollowUps.slice(0, 6).map((f) => ({
          id: f.id,
          title: f.title,
          subtitle: `${f.relatedCollege} · ${f.assignedEmployee}`,
          meta: `Due: ${f.followUpDate}`,
          status: f.status,
        }));
      }
      return [
        {
          id: 'RPT-SAL-01',
          title: 'Monthly Institutional Conversion Report',
          subtitle: `${mockCollegeVisits.length} College Visits · ${mockAgreements.length} Signed Agreements`,
          meta: 'Q4 2026',
          status: 'Ready',
        },
      ];
    }

    // Media
    if (mod === 'Media') {
      if (featureName === 'Content Management') {
        return reels.map((r) => ({
          id: r.id,
          title: r.title,
          subtitle: `Editor: ${r.editorName}`,
          meta: r.submissionDate,
          status: r.stage,
        }));
      }
      if (featureName === 'Social Media') {
        return socialMetrics.map((m) => ({
          id: m.id,
          title: m.title,
          subtitle: `${m.platform} · ${m.contentType}`,
          meta: `${m.reach.toLocaleString('en-IN')} reach`,
          status: 'Published',
        }));
      }
      if (featureName === 'Meta Ads Campaigns') {
        return campaigns.map((c) => ({
          id: c.id,
          title: c.title,
          subtitle: `Lead: ${c.leadManager}`,
          meta: `${c.leadsGenerated} leads · Due ${c.deadline}`,
          status: c.status,
        }));
      }
      if (featureName === 'Media Funds') {
        return campaigns.map((c) => ({
          id: `FUND-${c.id}`,
          title: `${c.title} Budget`,
          subtitle: `Allocated: ₹${c.budgetRef.toLocaleString('en-IN')}`,
          meta: `Spent: ₹${c.spentRef.toLocaleString('en-IN')}`,
          status: c.status,
        }));
      }
      if (featureName === 'Podcast Management') {
        return podcasts.map((p) => ({
          id: p.id,
          title: p.topic,
          subtitle: `Guest: ${p.guestName} · Presenter: ${p.presenter}`,
          meta: p.recordingDate,
          status: p.stage,
        }));
      }
      return [
        {
          id: 'RPT-MED-01',
          title: 'Channel Reach & Engagement Summary',
          subtitle: `${socialMetrics.length} tracked posts · ${podcasts.length} podcast episodes`,
          meta: 'November 2026',
          status: 'Published',
        },
      ];
    }

    // Education
    if (mod === 'Education') {
      if (featureName === 'Courses') {
        return courses.map((c) => ({
          id: c.id,
          title: c.name,
          subtitle: `${c.category} · ${c.duration}`,
          meta: `${c.totalBatches} Batches · ${c.totalStudents} Students`,
          status: c.status,
        }));
      }
      if (featureName === 'Batches') {
        return batches.map((b) => ({
          id: b.id,
          title: b.batchName,
          subtitle: `${b.course} · Faculty: ${b.assignedFacultyName}`,
          meta: `${b.studentCount} students · ${b.schedule}`,
          status: b.batchStatus,
        }));
      }
      if (featureName === 'Student Records') {
        return students.slice(0, 8).map((s) => ({
          id: s.id,
          title: s.name,
          subtitle: `${s.course} · ${s.college}`,
          meta: `Attendance: ${s.attendancePct}% · Progress: ${s.progressPct}%`,
          status: s.status,
        }));
      }
      return FOUNDER_PILLARS['education'].employees.map((e) => ({
        id: e.id,
        title: e.name,
        subtitle: `${e.role} · ${e.team}`,
        meta: `${e.activeTasks} active tasks`,
        status: e.status,
      }));
    }

    // Innovation
    if (mod === 'Innovation') {
      return FOUNDER_PILLARS['innovation'].projects.map((p) => ({
        id: p.id,
        title: p.title,
        subtitle: `Lead: ${p.lead} · ${p.progress}% complete`,
        meta: `Deadline: ${p.deadline}`,
        status: p.status,
      }));
    }

    // AI IT Solutions
    if (mod === 'AI IT Solutions') {
      return FOUNDER_PILLARS['ai-it-solutions'].projects.map((p) => ({
        id: p.id,
        title: p.title,
        subtitle: `Lead: ${p.lead} · ${p.progress}% complete`,
        meta: `Deadline: ${p.deadline}`,
        status: p.status,
      }));
    }

    // Technical Team
    if (mod === 'Technical Team') {
      if (featureName === 'Bug Tracking') {
        return technicalBugs.map((b) => ({
          id: b.id,
          title: b.title,
          subtitle: `${b.project} · Dev: ${b.assignedDeveloper}`,
          meta: `Priority: ${b.priority} · Due ${b.deadline}`,
          status: b.status,
        }));
      }
      return FOUNDER_PILLARS['ai-it-solutions'].projects.map((p) => ({
        id: p.id,
        title: p.title,
        subtitle: `Owner: ${p.lead}`,
        meta: `Progress: ${p.progress}%`,
        status: p.status,
      }));
    }

    // Accounts
    if (mod === 'Accounts') {
      if (featureName === 'Funds') {
        return recurringBills.map((b) => ({
          id: b.id,
          title: `${b.category} — ${b.vendor}`,
          subtitle: `₹${b.amount.toLocaleString('en-IN')} · ${b.frequency}`,
          meta: `Due: ${b.dueDate}`,
          status: b.paymentStatus,
        }));
      }
      if (featureName === 'Supporting Documents') {
        return gstRecords.map((g) => ({
          id: g.id,
          title: g.category,
          subtitle: `Period: ${g.period} · File: ${g.fileRef}`,
          meta: `Uploaded: ${g.uploadDate}`,
          status: g.complianceStatus,
        }));
      }
      return expenseClaims.map((c) => ({
        id: c.id,
        title: `${c.category} — ₹${c.amount.toLocaleString('en-IN')}`,
        subtitle: `${c.claimantName} · ${c.description}`,
        meta: c.date,
        status: c.status,
      }));
    }

    // HR
    if (mod === 'HR') {
      if (featureName === 'Employee Management' || featureName === 'Employee Documents') {
        return employees.slice(0, 8).map((e) => ({
          id: e.id,
          title: e.name,
          subtitle: `${e.designation} · ${e.department}`,
          meta: `Joined: ${e.joiningDate}`,
          status: e.employmentStatus,
        }));
      }
      if (featureName === 'Leave Management') {
        return [
          { id: 'LV-101', title: 'Sneha Shinde — Privilege Leave', subtitle: '2 days · Family function', meta: '05 Dec - 06 Dec', status: 'Pending' },
          { id: 'LV-102', title: 'Amit Patel — Casual Leave', subtitle: '1 day · Personal work', meta: '08 Dec', status: 'Approved' },
        ];
      }
      return [
        { id: `HR-${featureName}-1`, title: `${featureName} Record — Q4`, subtitle: 'Managed by HR Operations', meta: 'Updated Dec 2026', status: 'Active' },
        { id: `HR-${featureName}-2`, title: `${featureName} Review Checklist`, subtitle: 'Standard compliance workflow', meta: 'In progress', status: 'Pending' },
      ];
    }

    // Organization modules
    if (mod === 'Department Management') {
      return PERMANENT_DEPARTMENTS.map((d) => ({
        id: d.code,
        title: d.name,
        subtitle: `Lead: ${d.leadName}`,
        meta: `KPI Achievement: ${d.kpiRate}%`,
        status: 'Active',
      }));
    }

    if (mod === 'Director and Team Management') {
      return roleSeats.map((s) => ({
        id: s.id,
        title: s.seatTitle,
        subtitle: s.department,
        meta: `Holder: ${employees.find((e) => e.id === s.currentEmployeeId)?.name ?? 'Vacant'}`,
        status: s.handoverStatus,
      }));
    }

    if (
      mod === 'Overall Employees' ||
      mod === 'Employee Directory' ||
      mod === 'Organization Structure' ||
      mod === 'Employee Roles'
    ) {
      return employees.slice(0, 10).map((e) => ({
        id: e.id,
        title: e.name,
        subtitle: `${e.designation} · ${e.department}`,
        meta: `Reports to: ${e.reportingManagerName}`,
        status: e.employmentStatus,
      }));
    }

    // My Tasks
    if (mod === 'My Tasks') {
      const mine = tasks.filter((t) => t.assignedToId === currentEmployee.id);
      const list = mine.length ? mine : tasks.slice(0, 5);
      return list.map((t) => ({
        id: t.id,
        title: t.title,
        subtitle: `${t.department} · Priority: ${t.priority}`,
        meta: `Due: ${t.dueDate}`,
        status: t.status,
      }));
    }

    // Projects
    if (mod === 'Projects') {
      const allProjects = [
        ...FOUNDER_PILLARS['education'].projects,
        ...FOUNDER_PILLARS['innovation'].projects,
        ...FOUNDER_PILLARS['ai-it-solutions'].projects,
      ].filter(
        (p) =>
          !permission?.verticals.length ||
          (p.id.includes('EDU') && permission.verticals.includes('Education')) ||
          (p.id.includes('INN') && permission.verticals.includes('Innovation')) ||
          (p.id.includes('AIT') && permission.verticals.includes('AI IT Solutions'))
      );
      return allProjects.map((p) => ({
        id: p.id,
        title: p.title,
        subtitle: `Lead: ${p.lead} · ${p.progress}% complete`,
        meta: `Deadline: ${p.deadline}`,
        status: p.status,
      }));
    }

    // Reports
    if (mod === 'Reports') {
      return dailyReports.map((r) => ({
        id: r.id,
        title: `${r.employeeName} — Daily Report`,
        subtitle: r.workDescription,
        meta: `${r.date} · ${r.timeSpentHours}h logged`,
        status: r.status,
      }));
    }

    return [];
  };

  const recordKey = `${activeModule}::${activeFeature?.name ?? ''}`;
  const currentRecords: ScopedRecord[] = useMemo(() => {
    if (!activeFeature) return [];
    if (localRecords[recordKey]) return localRecords[recordKey];
    return buildSeedRecords(activeModule, activeFeature.name);
  }, [localRecords, recordKey, activeModule, activeFeature]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasAction = (action: PermissionAction) =>
    Boolean(activeFeature && (activeFeature.actions[action] || activeFeature.actions.manage));

  const canCreate = hasAction('create');
  const canEdit = hasAction('edit');
  const canDelete = hasAction('delete');
  const canApprove = hasAction('approve');
  const canExport = hasAction('export');
  const isViewOnly = !canCreate && !canEdit && !canDelete && !canApprove && !canExport && hasAction('view');

  const openCreateModal = () => {
    setEditingRecord(null);
    setFormTitle('');
    setFormSubtitle('');
    setFormMeta('Today');
    setFormStatus('Active');
    setModalMode('create');
  };

  const openEditModal = (rec: ScopedRecord) => {
    setEditingRecord(rec);
    setFormTitle(rec.title);
    setFormSubtitle(rec.subtitle);
    setFormMeta(rec.meta);
    setFormStatus(rec.status);
    setModalMode('edit');
  };

  const handleSaveRecord = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFeature) return;
    if (modalMode === 'create') {
      const next: ScopedRecord = {
        id: `REC-${Math.floor(100 + Math.random() * 900)}`,
        title: formTitle.trim(),
        subtitle: formSubtitle.trim() || `Added by ${currentEmployee.name}`,
        meta: formMeta.trim() || 'Just now',
        status: formStatus,
      };
      setLocalRecords((prev) => ({
        ...prev,
        [recordKey]: [next, ...currentRecords],
      }));
      setActionMessage(`Created "${next.title}" in ${activeFeature.name}.`);
    } else if (modalMode === 'edit' && editingRecord) {
      setLocalRecords((prev) => ({
        ...prev,
        [recordKey]: currentRecords.map((r) =>
          r.id === editingRecord.id
            ? {
                ...r,
                title: formTitle.trim(),
                subtitle: formSubtitle.trim(),
                meta: formMeta.trim(),
                status: formStatus,
              }
            : r
        ),
      }));
      setActionMessage(`Updated "${formTitle.trim()}" in ${activeFeature.name}.`);
    }
    setModalMode(null);
  };

  const handleDeleteRecord = (rec: ScopedRecord) => {
    setLocalRecords((prev) => ({
      ...prev,
      [recordKey]: currentRecords.filter((r) => r.id !== rec.id),
    }));
    setActionMessage(`Removed "${rec.title}" from ${activeFeature?.name}.`);
  };

  const handleApproveStatus = (rec: ScopedRecord, nextStatus: 'Approved' | 'Rejected') => {
    setLocalRecords((prev) => ({
      ...prev,
      [recordKey]: currentRecords.map((r) =>
        r.id === rec.id ? { ...r, status: nextStatus } : r
      ),
    }));
    setActionMessage(`Marked "${rec.title}" as ${nextStatus}.`);
  };

  const handleExportCsv = () => {
    const rows = [
      ['ID', 'Title', 'Details', 'Metadata', 'Status'],
      ...currentRecords.map((r) => [r.id, r.title, r.subtitle, r.meta, r.status]),
    ];
    const csv = rows
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeModule}-${activeFeature?.name ?? 'export'}.csv`.toLowerCase().replace(/\s+/g, '-');
    link.click();
    URL.revokeObjectURL(url);
    setActionMessage(`Exported ${currentRecords.length} rows from ${activeFeature?.name}.`);
  };

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to My Dashboard
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-foreground sm:text-2xl">{activeModule}</h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-bold text-primary">
              <ShieldCheck className="h-3.5 w-3.5" />
              Permission-Scoped Workspace
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Showing only the features and actions granted to <strong>{currentEmployee.name}</strong> by Administrator.
          </p>
        </div>

        {modules.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {modules.map((mod) => (
              <button
                key={mod}
                type="button"
                onClick={() => setActiveModule(mod)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  activeModule === mod
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-foreground hover:bg-muted'
                }`}
              >
                {mod}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Feature Tabs (Hidden if feature disabled!) */}
      {enabledFeatures.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
          <LockKeyhole className="mx-auto h-7 w-7 text-muted-foreground" />
          <h2 className="mt-3 text-base font-bold text-foreground">No features enabled in {activeModule}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            The module is assigned to you, but no individual features have been enabled yet. Contact Administrator.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-2">
            {enabledFeatures.map((feature) => {
              const isSelected = activeFeature?.id === feature.id;
              return (
                <button
                  key={feature.id}
                  type="button"
                  onClick={() => {
                    setActiveFeatureId(feature.id);
                    setActionMessage('');
                  }}
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                    isSelected
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                  }`}
                >
                  {feature.name}
                </button>
              );
            })}
          </div>

          {activeFeature && (
            <section className="rounded-2xl border border-border bg-card">
              {/* Feature Toolbar */}
              <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-bold text-foreground">{activeFeature.name}</h2>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">Granted permissions:</span>
                    {ACTIONS.filter((a) => activeFeature.actions[a]).map((a) => (
                      <span
                        key={a}
                        className="rounded-md bg-accent px-2 py-0.5 text-[10px] font-bold capitalize text-accent-foreground"
                      >
                        {a}
                      </span>
                    ))}
                    {isViewOnly && (
                      <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        View-only mode
                      </span>
                    )}
                  </div>
                </div>

                {/* Action Buttons: Strictly hidden if permission is false */}
                <div className="flex flex-wrap items-center gap-2">
                  {canExport && (
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-bold text-foreground transition hover:bg-muted"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export
                    </button>
                  )}
                  {canCreate && (
                    <button
                      type="button"
                      onClick={openCreateModal}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-primary-foreground shadow-sm transition hover:opacity-95"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Record
                    </button>
                  )}
                </div>
              </div>

              {actionMessage && (
                <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
                  {actionMessage}
                </div>
              )}

              {/* Records List / Table */}
              <div className="divide-y divide-border">
                {currentRecords.length ? (
                  currentRecords.map((rec) => (
                    <div
                      key={rec.id}
                      className="flex flex-col gap-3 p-4 transition-colors hover:bg-muted/20 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[10px] font-bold text-primary">
                            {rec.id}
                          </span>
                          <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-foreground">
                            {rec.status}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-foreground">{rec.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {rec.subtitle} {rec.meta ? `· ${rec.meta}` : ''}
                        </p>
                      </div>

                      {(canApprove || canEdit || canDelete) && (
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          {canApprove && rec.status !== 'Approved' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleApproveStatus(rec, 'Approved')}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                              >
                                <Check className="h-3 w-3" />
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleApproveStatus(rec, 'Rejected')}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                              >
                                <X className="h-3 w-3" />
                                Reject
                              </button>
                            </>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(rec)}
                              className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-muted"
                            >
                              <Edit3 className="h-3 w-3" />
                              Edit
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDeleteRecord(rec)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3 w-3" />
                              Delete
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="p-8 text-center text-xs text-muted-foreground">
                    No records available in {activeFeature.name}.
                  </p>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalMode && activeFeature && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-foreground">
                {modalMode === 'create' ? `Add to ${activeFeature.name}` : `Edit ${activeFeature.name} Record`}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveRecord} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-bold text-foreground">Title</label>
                <input
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Enter record title"
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="font-bold text-foreground">Details</label>
                <input
                  value={formSubtitle}
                  onChange={(e) => setFormSubtitle(e.target.value)}
                  placeholder="Owner, college, or summary"
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-bold text-foreground">Metadata / Date</label>
                  <input
                    value={formMeta}
                    onChange={(e) => setFormMeta(e.target.value)}
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-3 outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="font-bold text-foreground">Status</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value)}
                    className="mt-1 h-9 w-full rounded-xl border border-border bg-background px-2.5 outline-none focus:border-primary"
                  >
                    <option>Active</option>
                    <option>Pending</option>
                    <option>In Progress</option>
                    <option>Approved</option>
                    <option>Completed</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="rounded-xl border border-border px-4 py-2 font-bold text-foreground hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-primary px-4 py-2 font-bold text-primary-foreground"
                >
                  {modalMode === 'create' ? 'Create' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
