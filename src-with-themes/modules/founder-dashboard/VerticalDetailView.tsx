'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { jsPDF } from 'jspdf';
import { PageHeader } from '@/components/shared/PageHeader';
import { useWorkspaceHeader } from '@/components/layout/WorkspaceHeaderContext';
import {
  ArrowLeft,
  Users,
  Lightbulb,
  Briefcase,
  CheckCircle2,
  Clock,
  AlertCircle,
  Mail,
  Phone,
  ShieldCheck,
  Calendar,
  X,
  TrendingUp,
  FileText,
  Download,
} from 'lucide-react';
import {
  CompanyPillar,
  VerticalDirector,
  VerticalEmployee,
  VerticalProject,
} from '@/data/mock/founderPillars';

interface VerticalDetailViewProps {
  pillar: CompanyPillar;
  onBack: () => void;
}

export default function VerticalDetailView({ pillar, onBack }: VerticalDetailViewProps) {
  const router = useRouter();
  const { isImmersiveFounderLanding, setHideAppearanceControls } = useWorkspaceHeader();
  const isInnovation = pillar.id === 'innovation';
  const [selectedDirector, setSelectedDirector] = useState<VerticalDirector | null>(null);
  const [selectedEmployee, setSelectedEmployee] = useState<VerticalEmployee | null>(null);
  const [selectedProject, setSelectedProject] = useState<VerticalProject | null>(null);
  const [projectFilter, setProjectFilter] = useState<'all' | 'active' | 'completed'>('all');
  const projectsSectionRef = useRef<HTMLDivElement>(null);
  const teamSectionRef = useRef<HTMLDivElement>(null);

  const activeProjects = pillar.projects.filter((p) => p.status === 'Active');
  const completedProjects = pillar.projects.filter((p) => p.status === 'Completed');
  const visibleProjects = pillar.projects.filter((project) => {
    if (projectFilter === 'active') return project.status === 'Active';
    if (projectFilter === 'completed') return project.status === 'Completed';
    return true;
  });
  const pendingTasks = pillar.tasks.filter((t) => t.status === 'Pending' || t.status === 'In Progress');
  const overdueTasks = pillar.tasks.filter((t) => t.status === 'Overdue');
  const selectedEmployeeActiveTasks = selectedEmployee
    ? pillar.tasks.filter((task) => task.assignedTo === selectedEmployee.name && (task.status === 'In Progress' || task.status === 'Overdue'))
    : [];

  useEffect(() => {
    if (!isInnovation) return;
    setHideAppearanceControls(true);
    return () => setHideAppearanceControls(false);
  }, [isInnovation, setHideAppearanceControls]);

  const handleStatClick = (label: string) => {
    if (pillar.id !== 'ai-it-solutions') return;

    switch (label) {
      case 'Total Solutions':
        setProjectFilter('all');
        projectsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      case 'Active Projects':
        setProjectFilter('active');
        projectsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      case 'Technical Employees':
        teamSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      case 'Clients':
        router.push('/sales/leads');
        break;
      case 'Completed Solutions':
        setProjectFilter('completed');
        projectsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      default:
        break;
    }
  };

  const downloadAgreement = (project: VerticalProject) => {
    if (!project.agreement) return;

    const pdf = new jsPDF();
    const agreementSummary = [
      'SAMPLE AGREEMENT SUMMARY - DEMO DATA ONLY',
      'This file is for founder dashboard preview only and is not a legal document.',
      `Project: ${project.title}`,
      `Agreement reference: ${project.agreement.reference}`,
      `Status: ${project.agreement.status}`,
      `Signed date: ${project.agreement.signedDate ?? 'Not signed'}`,
    ];
    let positionY = 20;

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdf.text(agreementSummary[0], 14, positionY);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);

    agreementSummary.slice(1).forEach((line) => {
      positionY += 9;
      const wrappedLine = pdf.splitTextToSize(line, 180);
      pdf.text(wrappedLine, 14, positionY);
      positionY += (wrappedLine.length - 1) * 5;
    });

    pdf.save(`${project.agreement.reference}-sample.pdf`);
  };

  return (
    <div className={`dashboard-spotlight-stage space-y-6 pb-12 ${isInnovation ? isImmersiveFounderLanding ? 'px-4 pt-6 sm:px-6 lg:px-8' : '' : '-mx-4 -my-6 sm:-mx-6 lg:-mx-8 lg:-my-8'}`}>
      {isInnovation ? (
        <PageHeader
          title={pillar.name}
          subtitle={`${pillar.subtitle} · ${pillar.description}`}
          icon={Lightbulb}
          badge="Company Vertical"
          actions={
            <>
              <span className="rounded-full border border-primary/30 bg-surface-2 px-3 py-1.5 text-[10px] font-semibold text-text">
                Executive View
              </span>
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-semibold text-foreground transition hover:border-primary/40 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to Company Overview
              </button>
            </>
          }
        />
      ) : (
        <div className="flex items-center justify-between">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-surface border border-border text-base font-semibold text-text hover:bg-surface-2 shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ArrowLeft className="w-4 h-4 text-muted" />
            <span>Back to Company Overview</span>
          </button>
          <span className="text-base font-medium px-2.5 py-1 rounded-md bg-surface-2 text-text border border-border">
            Executive View
          </span>
        </div>
      )}

      {/* Vertical Hero Header */}
      <div className="p-6 sm:p-7 rounded-2xl bg-surface border border-border shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {!isInnovation && <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-surface-2 text-text">
                Company Vertical
              </span>
              <span className="text-base text-muted font-medium">{pillar.subtitle}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text mt-2">
              {pillar.name}
            </h1>
            <p className="text-base text-muted mt-1 max-w-2xl leading-relaxed">
              {pillar.description}
            </p>
          </div>}

          {/* Metrics Strip */}
          <div className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 ${isInnovation ? 'w-full' : 'shrink-0'}`}>
            {pillar.stats.map((st) => {
              const isInteractive = pillar.id === 'ai-it-solutions';
              const content = (
                <>
                  <div className="text-xl font-bold text-text tabular-nums">
                    {st.value}
                  </div>
                  <div className="text-sm font-medium text-muted mt-0.5">
                    {st.label}
                  </div>
                </>
              );

              return isInteractive ? (
                <button
                  key={st.label}
                  type="button"
                  onClick={() => handleStatClick(st.label)}
                  aria-label={`View ${st.label.toLowerCase()}`}
                  aria-pressed={
                    st.label === 'Total Solutions'
                      ? projectFilter === 'all'
                      : st.label === 'Active Projects'
                        ? projectFilter === 'active'
                        : st.label === 'Completed Solutions'
                          ? projectFilter === 'completed'
                          : undefined
                  }
                  className="p-3 rounded-xl bg-surface-2 border border-border text-center transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:focus-visible:ring-offset-surface"
                >
                  {content}
                </button>
              ) : (
                <div
                  key={st.label}
                  className="p-3 rounded-xl bg-surface-2 border border-border text-center"
                >
                  {content}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {pillar.id !== 'ai-it-solutions' && (
        <div className="p-6 rounded-2xl bg-surface border border-border shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
          {/* Assigned Director Details */}
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-text" />
              <h2 className="text-base font-bold text-text">
                Assigned Vertical Director
              </h2>
            </div>
            <button
              onClick={() => setSelectedDirector(pillar.director)}
              className="text-base font-semibold text-accent hover:underline"
            >
              Full Profile →
            </button>
          </div>

          <div
            onClick={() => setSelectedDirector(pillar.director)}
            className="p-5 rounded-xl bg-surface-2 border border-border hover:border-accent transition-all cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-5"
          >
            <div className="flex items-start sm:items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-text text-bg font-bold text-base flex items-center justify-center shrink-0">
                {pillar.director.avatar}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-text">
                    {pillar.director.name}
                  </h3>
                  <span className="text-xs font-mono text-muted bg-surface-2 px-1.5 py-0.5 rounded border border-border">
                    {pillar.director.id}
                  </span>
                </div>
                <p className="text-base font-medium text-muted mt-0.5">
                  {pillar.director.role} • {pillar.director.department}
                </p>
                <p className="text-base text-muted mt-1 max-w-xl line-clamp-2">
                  {pillar.director.bio}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4 text-base shrink-0 pt-3 md:pt-0 border-t md:border-t-0 border-border">
              <div className="space-y-1 text-muted">
                <div className="flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-muted" />
                  <span>{pillar.director.email}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-muted" />
                  <span>{pillar.director.phone}</span>
                </div>
              </div>
              <button
                type="button"
                className="px-3 py-1.5 rounded-lg bg-text text-bg font-semibold text-base transition-colors"
              >
                Contact
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Projects Section: Active & Completed with Progress & Milestones */}
      <div
        ref={projectsSectionRef}
        id="vertical-projects"
        className="scroll-mt-24 p-6 rounded-2xl bg-surface border border-border shadow-[0_1px_3px_rgba(0,0,0,0.04)] space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-text flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-text" />
              Projects & Milestones ({visibleProjects.length})
            </h2>
            <p className="text-base text-muted mt-0.5">
              {activeProjects.length} Active • {completedProjects.length} Completed
            </p>
          </div>
          <div className="flex items-center gap-3">
            {projectFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setProjectFilter('all')}
                className="text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Show all solutions
              </button>
            )}
            <span className="text-base text-muted font-normal">Click any project to inspect milestones</span>
          </div>
        </div>

        {visibleProjects.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {visibleProjects.map((proj) => {
              const isCompleted = proj.status === 'Completed';
              return (
                <div
                  key={proj.id}
                  onClick={() => setSelectedProject(proj)}
                  className="p-4 rounded-xl bg-surface-2 border border-border hover:border-accent transition-all cursor-pointer flex flex-col justify-between gap-3 group"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-mono text-muted">
                        {proj.id}
                      </span>
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                          isCompleted
                            ? 'bg-success/15 text-success border border-success/30'
                            : 'bg-accent-soft text-accent border border-accent/30'
                        }`}
                      >
                        {proj.status}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-text mt-1 group-hover:text-accent transition-colors">
                      {proj.title}
                    </h3>
                    <p className="text-base text-muted mt-1 line-clamp-2 leading-relaxed">
                      {proj.description}
                    </p>
                  </div>

                  <div>
                    {/* Progress bar */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-base">
                        <span className="text-muted">Progress</span>
                        <span className="text-text font-bold tabular-nums">{proj.progress}%</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-surface-2 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isCompleted ? 'bg-success' : 'bg-accent'
                          }`}
                          style={{ width: `${proj.progress}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-sm text-muted mt-2.5 pt-2 border-t border-border">
                      <span>
                        Lead: <strong className="text-text font-medium">{proj.lead}</strong>
                      </span>
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-muted" /> {proj.deadline}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed p-4 text-sm border-border text-muted">
            No solutions match this filter.
          </p>
        )}
      </div>

      {/* Two Column Grid: Employees & Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Team Members */}
        <div
          ref={teamSectionRef}
          id="vertical-team-members"
          className="scroll-mt-24 p-6 rounded-2xl bg-surface border border-border shadow-[0_1px_3px_rgba(0,0,0,0.04)] space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-text flex items-center gap-2">
                <Users className="w-4 h-4 text-text" />
                Team Members ({pillar.employees.length})
              </h2>
              <p className="text-base text-muted">Click any employee to see workload</p>
            </div>
            <span className="text-sm font-medium px-2 py-0.5 rounded bg-surface-2 text-text">
              Active Workforce
            </span>
          </div>

          <div className="space-y-2">
            {pillar.employees.map((emp) => (
              <div
                key={emp.id}
                onClick={() => setSelectedEmployee(emp)}
                className="p-3 rounded-xl bg-surface-2 border border-border hover:border-accent transition-all cursor-pointer flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-base font-bold text-text truncate">
                      {emp.name}
                    </p>
                    <span className="text-xs text-muted font-mono">({emp.id})</span>
                  </div>
                  <p className="text-sm text-muted mt-0.5 truncate">
                    {emp.role} • {emp.team}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-medium px-2 py-0.5 rounded bg-surface-2 text-text border border-border">
                    {emp.activeTasks} open tasks
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Tasks & Priorities */}
        <div className="p-6 rounded-2xl bg-surface border border-border shadow-[0_1px_3px_rgba(0,0,0,0.04)] space-y-3.5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-text flex items-center gap-2">
                <Clock className="w-4 h-4 text-text" />
                Tasks & Priorities ({pillar.tasks.length})
              </h2>
              <p className="text-base text-muted">
                {pendingTasks.length} Pending • {overdueTasks.length} Overdue
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {pillar.tasks.map((task) => {
              const isOverdue = task.status === 'Overdue';
              const isCrit = task.priority === 'Critical';
              return (
                <div
                  key={task.id}
                  className={`p-3 rounded-xl border transition-all ${
                    isOverdue
                      ? 'bg-danger/15 border-danger/30'
                      : 'bg-surface-2 border-border'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono text-muted">
                          {task.id}
                        </span>
                        <span
                          className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                            isCrit
                              ? 'bg-danger/15 text-danger'
                              : 'bg-warning/15 text-warning'
                          }`}
                        >
                          {task.priority}
                        </span>
                        {isOverdue && (
                          <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-danger text-bg flex items-center gap-1">
                            <AlertCircle className="w-2.5 h-2.5" /> Overdue
                          </span>
                        )}
                      </div>
                      <p className="text-base font-semibold text-text mt-1">
                        {task.title}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-sm text-muted mt-2 pt-1.5 border-t border-border">
                    <span>
                      Owner: <strong className="text-text font-medium">{task.assignedTo}</strong>
                    </span>
                    <span>Due: <b>{task.dueDate}</b></span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Activity Feed */}
      <div className="p-6 rounded-2xl bg-surface border border-border shadow-[0_1px_3px_rgba(0,0,0,0.04)] space-y-3">
        <h2 className="text-base font-bold text-text flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-text" />
          Recent Activity
        </h2>
        <div className="divide-y divide-border">
          {pillar.activities.map((act) => (
            <div key={act.id} className="py-2.5 flex items-center justify-between gap-3 text-base">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-border shrink-0" />
                <span className="text-muted">
                  <strong className="text-text font-medium">{act.user}</strong> {act.action}{' '}
                  <strong className="text-text font-medium">{act.target}</strong>
                </span>
              </div>
              <span className="text-sm text-muted shrink-0">{act.timestamp}</span>
            </div>
          ))}
        </div>
      </div>

      {/* DIRECTOR DETAIL MODAL */}
      {selectedDirector && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/50 backdrop-blur-sm p-4">
          <div className="bg-surface border border-border rounded-2xl max-w-lg w-full p-6 shadow-xl relative">
            <button
              onClick={() => setSelectedDirector(null)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-muted hover:bg-primary/90"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-xl bg-primary text-primary-foreground font-bold text-lg flex items-center justify-center shrink-0">
                {selectedDirector.avatar}
              </div>
              <div>
                <h3 className="text-lg font-bold text-text">
                  {selectedDirector.name}
                </h3>
                <p className="text-base font-semibold text-muted">
                  {selectedDirector.role}
                </p>
                <p className="text-base text-muted">{selectedDirector.department}</p>
              </div>
            </div>

            <div className="mt-5 space-y-4 text-base">
              <div>
                <span className="font-semibold text-text block mb-1">Director Biography</span>
                <p className="text-muted leading-relaxed bg-surface-2 p-3 rounded-xl border border-border">
                  {selectedDirector.bio}
                </p>
              </div>

              <div>
                <span className="font-semibold text-text block mb-1">Responsibilities</span>
                <ul className="space-y-1 list-disc list-inside text-muted">
                  {selectedDirector.responsibilities.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>

              <div className="pt-3 border-t border-border grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-muted block">Email</span>
                  <span className="font-semibold text-text">{selectedDirector.email}</span>
                </div>
                <div>
                  <span className="text-muted block">Direct Line</span>
                  <span className="font-semibold text-text">{selectedDirector.phone}</span>
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                onClick={() => setSelectedDirector(null)}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-semibold text-base hover:bg-primary/90"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EMPLOYEE DETAIL MODAL */}
      {selectedEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/50 backdrop-blur-sm p-4">
          <div className="bg-surface border border-border rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl relative">
            <button
              onClick={() => setSelectedEmployee(null)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-muted hover:bg-primary/90"
            >
              <X className="w-4 h-4" />
            </button>
            <div>
              <span className="text-xs font-mono text-muted">
                {selectedEmployee.id}
              </span>
              <h3 className="text-base font-bold text-text mt-0.5">
                {selectedEmployee.name}
              </h3>
              <p className="text-base text-muted">
                {selectedEmployee.role} • {selectedEmployee.team}
              </p>
            </div>

            <div className="mt-4 p-3.5 rounded-xl bg-surface-2 border border-border text-base space-y-2">
              <div className="flex justify-between">
                <span className="text-muted">Status</span>
                <span className="font-bold text-success">{selectedEmployee.status}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Active Tasks</span>
                <span className="font-bold text-text">{selectedEmployee.activeTasks} Tasks</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Pillar</span>
                <span className="font-semibold text-text">{pillar.name}</span>
              </div>
            </div>

            <div className="mt-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-base font-bold text-text">Active tasks</h4>
                  <p className="mt-1 text-sm text-muted">Tasks currently in progress or overdue for {selectedEmployee.name}.</p>
                </div>
                <span className="rounded-full px-2.5 py-1 text-xs font-bold bg-surface-2 text-text">{selectedEmployeeActiveTasks.length} tasks</span>
              </div>
              {selectedEmployeeActiveTasks.length ? (
                <div className="mt-3 space-y-2">
                  {selectedEmployeeActiveTasks.map((task) => (
                    <article key={task.id} className="rounded-xl border p-3 border-border bg-surface-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-base font-semibold text-text">{task.title}</p>
                          <p className="mt-1 text-xs text-muted">{task.id} · Due {task.dueDate}</p>
                        </div>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${task.status === 'Overdue' ? 'bg-danger/15 text-danger' : task.status === 'In Progress' ? 'bg-accent-soft text-accent' : 'bg-warning/15 text-warning'}`}>{task.status}</span>
                      </div>
                      <div className="mt-2 flex items-center justify-between text-xs text-muted"><span>Priority: <b className="text-text">{task.priority}</b></span><span>{task.status === 'Overdue' ? 'Needs immediate attention' : task.status === 'In Progress' ? 'Currently being worked on' : 'Not started'}</span></div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="mt-3 rounded-xl border border-dashed p-3 text-base text-muted border-border">No task details are assigned to this team member.</p>
              )}
            </div>

            <div className="mt-4 flex justify-end">
              <button
                onClick={() => setSelectedEmployee(null)}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-semibold text-base hover:bg-primary/90"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PROJECT DETAIL MODAL */}
      {selectedProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/50 backdrop-blur-sm p-4">
          <div className="bg-surface border border-border rounded-2xl max-w-lg w-full p-6 shadow-xl relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setSelectedProject(null)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-muted hover:bg-primary/90"
            >
              <X className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-muted">
                  {selectedProject.id}
                </span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-surface-2 text-text">
                  {selectedProject.status}
                </span>
              </div>
              <h3 className="text-base font-bold text-text mt-1">
                {selectedProject.title}
              </h3>
              <p className="text-base text-muted mt-1 leading-relaxed">
                {selectedProject.description}
              </p>
            </div>

            <div className="mt-4 p-3.5 rounded-xl bg-surface-2 border border-border text-base space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-muted">Progress</span>
                <span className="font-bold text-text text-base tabular-nums">{selectedProject.progress}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-surface-2 overflow-hidden">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${selectedProject.progress}%` }}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border text-sm">
                <div>
                  <span className="text-muted block">Project Lead</span>
                  <span className="font-semibold text-text">{selectedProject.lead}</span>
                </div>
                <div>
                  <span className="text-muted block">Target Deadline</span>
                  <span className="font-semibold text-text">{selectedProject.deadline}</span>
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-2 text-base">
              <span className="font-semibold text-text block">
                Milestones
              </span>
              <div className="space-y-1.5">
                {selectedProject.milestones.map((ms, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-lg border border-border bg-surface-2 flex items-center justify-between text-base"
                  >
                    <span className="text-text font-medium">{ms.name}</span>
                    {ms.completed ? (
                      <span className="text-success font-bold flex items-center gap-1 text-sm">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Done
                      </span>
                    ) : (
                      <span className="text-muted text-sm font-normal">Pending</span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {pillar.id === 'ai-it-solutions' && (
              <section className="mt-5 space-y-3" aria-label="Project quotations and agreements">
                <div>
                  <h4 className="text-base font-semibold text-text">
                    Quotation & Agreement
                  </h4>
                  <p className="mt-1 text-sm text-muted">
                    Sample commercial details for the founder overview.
                  </p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <article className="rounded-xl border p-3 border-border bg-surface-2">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-muted" />
                      <h5 className="text-base font-semibold text-text">Quotation</h5>
                    </div>
                    <p className="mt-2 text-sm text-muted">
                      {selectedProject.quotation?.reference ?? 'Not available'}
                    </p>
                    <p className="mt-1 text-base font-bold text-text">
                      {selectedProject.quotation?.amount ?? '—'}
                    </p>
                    <p className="mt-1 text-sm text-text">
                      Status: {selectedProject.quotation?.status ?? 'Not available'}
                    </p>
                  </article>
                  <article className="rounded-xl border p-3 border-border bg-surface-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-muted" />
                        <h5 className="text-base font-semibold text-text">Agreement</h5>
                      </div>
                      {selectedProject.agreement && (
                        <button
                          type="button"
                          onClick={() => downloadAgreement(selectedProject)}
                          aria-label={`Download sample agreement ${selectedProject.agreement.reference}`}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-text hover:bg-surface-2 hover:text-text"
                        >
                          <Download className="h-3 w-3" />
                          Download
                        </button>
                      )}
                    </div>
                    <p className="mt-2 text-sm text-muted">
                      {selectedProject.agreement?.reference ?? 'Not available'}
                    </p>
                    <p className="mt-1 text-sm text-text">
                      Status: {selectedProject.agreement?.status ?? 'Not available'}
                    </p>
                    {selectedProject.agreement?.signedDate && (
                      <p className="mt-1 text-sm text-muted">
                        Signed: {selectedProject.agreement.signedDate}
                      </p>
                    )}
                  </article>
                </div>
              </section>
            )}

            <div className="mt-5 flex justify-end">
              <button
                onClick={() => setSelectedProject(null)}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-semibold text-base hover:bg-primary/90"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
