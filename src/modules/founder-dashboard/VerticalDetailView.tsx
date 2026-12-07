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
  Cpu,
  GraduationCap,
} from 'lucide-react';
import {
  CompanyPillar,
  VerticalDirector,
  VerticalEmployee,
  VerticalProject,
} from '@/data/mock/founderPillars';
import { CountUp, KpiCard, trackSpotlight } from '@/components/ui/KpiCard';
import { SidePanel } from '@/components/ui/SidePanel';
import { useReducedMotion } from 'framer-motion';

interface VerticalDetailViewProps {
  pillar: CompanyPillar;
  onBack: () => void;
}

export default function VerticalDetailView({ pillar, onBack }: VerticalDetailViewProps) {
  const router = useRouter();
  const { isImmersiveFounderLanding, setHideAppearanceControls } = useWorkspaceHeader();
  const isInnovation = pillar.id === 'innovation';
  const hasExecutiveLayout = isInnovation || pillar.id === 'ai-it-solutions' || pillar.id === 'education';
  const [selectedDirector, setSelectedDirector] = useState<VerticalDirector | null>(null);
  const [selectedEmployee, setSelectedEmployee] = useState<VerticalEmployee | null>(null);
  const [selectedProject, setSelectedProject] = useState<VerticalProject | null>(null);
  const [projectFilter, setProjectFilter] = useState<'all' | 'active' | 'completed'>('all');
  // Panel open state is separate so the project's content stays rendered while the panel closes.
  const [projectOpen, setProjectOpen] = useState(false);
  const openProject = (project: VerticalProject) => { setSelectedProject(project); setProjectOpen(true); };
  const reduceMotion = Boolean(useReducedMotion());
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
    if (!hasExecutiveLayout) return;
    setHideAppearanceControls(true);
    return () => setHideAppearanceControls(false);
  }, [hasExecutiveLayout, setHideAppearanceControls]);

  type StatAction = { kind: 'projects'; filter: 'all' | 'active' | 'completed' } | { kind: 'team' } | { kind: 'route'; href: string };

  // Every stat card does something: filter the project list, jump to the team, or open the related module.
  const statAction = (label: string): StatAction => {
    const l = label.toLowerCase();
    if (l.includes('employee') || l.includes('faculty')) return l.includes('faculty') ? { kind: 'route', href: '/learning/faculty' } : { kind: 'team' };
    if (l.includes('client')) return { kind: 'route', href: '/sales/leads' };
    if (l.includes('course')) return { kind: 'route', href: '/learning/courses' };
    if (l.includes('batch')) return { kind: 'route', href: '/learning/batches' };
    if (l.includes('student')) return { kind: 'route', href: '/learning/students' };
    if (l.includes('completed')) return { kind: 'projects', filter: 'completed' };
    if (l.includes('active') || l.includes('ongoing')) return { kind: 'projects', filter: 'active' };
    return { kind: 'projects', filter: 'all' };
  };

  const statHint = (label: string) => {
    const action = statAction(label);
    if (action.kind === 'team') return `${pillar.employees.length} listed below`;
    if (action.kind === 'route') return `Open ${action.href.split('/').pop()}`;
    const listed = action.filter === 'active' ? activeProjects.length : action.filter === 'completed' ? completedProjects.length : pillar.projects.length;
    return `${listed} listed below`;
  };

  const handleStatClick = (label: string) => {
    const action = statAction(label);
    if (action.kind === 'route') {
      router.push(action.href);
      return;
    }
    if (action.kind === 'team') {
      teamSectionRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    setProjectFilter(action.filter);
    projectsSectionRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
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
    <div className={`dashboard-spotlight-stage space-y-6 pb-12 ${hasExecutiveLayout ? isImmersiveFounderLanding ? 'px-4 pt-6 sm:px-6 lg:px-8' : '' : '-mx-4 -my-6 sm:-mx-6 lg:-mx-8 lg:-my-8'}`}>
      {hasExecutiveLayout ? (
        <PageHeader
          title={pillar.name}
          subtitle={`${pillar.subtitle} · ${pillar.description}`}
          icon={isInnovation ? Lightbulb : pillar.id === 'education' ? GraduationCap : Cpu}
          badge="Company Vertical"
          actions={
            <>
              <span className="rounded-full border border-primary/30 bg-accent px-3 py-1.5 text-[10px] font-semibold text-accent-foreground">
                Executive View
              </span>
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-semibold text-foreground transition hover:border-primary/40 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to Home
              </button>
            </>
          }
        />
      ) : (
        <div className="flex items-center justify-between">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-[#20221f] border border-slate-200 dark:border-[#383b35] text-base font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#292d28] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-500"
          >
            <ArrowLeft className="w-4 h-4 text-slate-500" />
            <span>Back to Home</span>
          </button>
          <span className="text-base font-medium px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
            Executive View
          </span>
        </div>
      )}

      {/* Vertical Hero Header */}
      <div className="p-6 sm:p-7 rounded-2xl bg-white dark:bg-[#20221f] border border-slate-200 dark:border-[#383b35]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {!hasExecutiveLayout && <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                Company Vertical
              </span>
              <span className="text-base text-slate-400 font-medium">{pillar.subtitle}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mt-2">
              {pillar.name}
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 mt-1 max-w-2xl leading-relaxed">
              {pillar.description}
            </p>
          </div>}

          {/* Metrics Strip */}
          <div className={`grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-4 ${hasExecutiveLayout ? 'w-full' : 'shrink-0'}`}>
            {pillar.stats.map((st) => {
              const numeric = typeof st.value === 'number' ? st.value : Number(String(st.value).replace(/[^0-9.]/g, ''));
              const action = statAction(st.label);
              const pressed = action.kind === 'projects' ? projectFilter === action.filter : undefined;
              return (
                <div key={st.label} aria-current={pressed ? 'true' : undefined} className={pressed && projectFilter !== 'all' ? 'rounded-2xl ring-2 ring-primary/40' : undefined}>
                  <KpiCard
                    label={st.label}
                    ariaLabel={`${st.label}: ${st.value}. ${statHint(st.label)}.`}
                    value={Number.isFinite(numeric) && typeof st.value === 'number' ? <CountUp value={numeric} reduceMotion={reduceMotion} /> : st.value}
                    subtitle={statHint(st.label)}
                    icon={null}
                    onClick={() => handleStatClick(st.label)}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="p-6 rounded-2xl bg-white dark:bg-[#20221f] border border-slate-200 dark:border-[#383b35]">
          {/* Assigned Director Details */}
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-slate-700 dark:text-slate-300" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Assigned Vertical Director
              </h2>
            </div>
            <button
              onClick={() => setSelectedDirector(pillar.director)}
              className="text-base font-semibold text-lime-700 dark:text-lime-300 hover:underline"
            >
              Full Profile →
            </button>
          </div>

          <div
            onClick={() => setSelectedDirector(pillar.director)}
            className="p-5 rounded-xl bg-slate-50/70 dark:bg-[#252723] border border-slate-200/80 dark:border-[#383b35] hover:border-lime-500/50 dark:hover:border-lime-700 transition-all cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-5"
          >
            <div className="flex items-start sm:items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-base flex items-center justify-center shrink-0">
                {pillar.director.avatar}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {pillar.director.name}
                  </h3>
                  <span className="text-xs font-mono text-slate-500 bg-white dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                    {pillar.director.id}
                  </span>
                </div>
                <p className="text-base font-medium text-slate-600 dark:text-slate-400 mt-0.5">
                  {pillar.director.role} • {pillar.director.department}
                </p>
                <p className="text-base text-slate-500 dark:text-slate-400 mt-1 max-w-xl line-clamp-2">
                  {pillar.director.bio}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4 text-base shrink-0 pt-3 md:pt-0 border-t md:border-t-0 border-slate-200 dark:border-slate-800">
              <div className="space-y-1 text-slate-600 dark:text-slate-400">
                <div className="flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  <span>{pillar.director.email}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  <span>{pillar.director.phone}</span>
                </div>
              </div>
              <button
                type="button"
                className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold text-base hover:bg-slate-800 transition-colors"
              >
                Contact
              </button>
            </div>
          </div>
      </div>

      {/* Projects Section: Active & Completed with Progress & Milestones */}
      <div
        ref={projectsSectionRef}
        id="vertical-projects"
        className="scroll-mt-24 p-6 rounded-2xl bg-white dark:bg-[#20221f] border border-slate-200 dark:border-[#383b35] space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-slate-700 dark:text-slate-300" />
              Projects & Milestones ({visibleProjects.length})
            </h2>
            <p className="text-base text-slate-600 dark:text-slate-400 mt-0.5">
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
            <span className="text-base text-slate-600 dark:text-slate-400 font-normal">Click any project to inspect milestones</span>
          </div>
        </div>

        {visibleProjects.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleProjects.map((proj) => {
              const isCompleted = proj.status === 'Completed';
              return (
                <div
                  key={proj.id}
                  role="button"
                  tabIndex={0}
                  aria-haspopup="dialog"
                  aria-label={`${proj.title}. ${proj.status}, ${proj.progress}% complete. Open milestones.`}
                  onClick={() => openProject(proj)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      openProject(proj);
                    }
                  }}
                  onPointerMove={trackSpotlight}
                  className="kpi-card kpi-card-spotlight p-6 rounded-2xl bg-card border border-border cursor-pointer flex flex-col justify-between gap-4 group focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
                        {proj.id}
                      </span>
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                          isCompleted
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : 'bg-lime-50 text-lime-800 dark:bg-lime-950/40 dark:text-lime-300 border border-lime-200 dark:border-lime-800'
                        }`}
                      >
                        {proj.status}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1 group-hover:text-lime-700 dark:group-hover:text-lime-300 transition-colors">
                      {proj.title}
                    </h3>
                    <p className="text-base text-slate-600 dark:text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                      {proj.description}
                    </p>
                  </div>

                  <div>
                    {/* Progress bar */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-base">
                        <span className="text-slate-600 dark:text-slate-400">Progress</span>
                        <span className="text-slate-900 dark:text-white font-bold tabular-nums">{proj.progress}%</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isCompleted ? 'bg-emerald-600' : 'bg-lime-500'
                          }`}
                          style={{ width: `${proj.progress}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-sm text-slate-600 dark:text-slate-400 mt-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                      <span>
                        Lead: <strong className="text-slate-700 dark:text-slate-300 font-medium">{proj.lead}</strong>
                      </span>
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-slate-400" /> {proj.deadline}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-slate-200 p-4 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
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
          className="scroll-mt-24 p-6 rounded-2xl bg-white dark:bg-[#20221f] border border-slate-200 dark:border-[#383b35] space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                Team Members ({pillar.employees.length})
              </h2>
              <p className="text-base text-slate-500 dark:text-slate-400">Click any employee to see workload</p>
            </div>
            <span className="text-sm font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              Active Workforce
            </span>
          </div>

          <div className="space-y-2">
            {pillar.employees.map((emp) => (
              <div
                key={emp.id}
                onClick={() => setSelectedEmployee(emp)}
                className="p-3 rounded-xl bg-slate-50/50 dark:bg-[#252723] border border-slate-200/70 dark:border-[#383b35] hover:border-lime-500/50 dark:hover:border-lime-700 transition-all cursor-pointer flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-base font-bold text-slate-900 dark:text-white truncate">
                      {emp.name}
                    </p>
                    <span className="text-xs text-slate-400 font-mono">({emp.id})</span>
                  </div>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {emp.role} • {emp.team}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-medium px-2 py-0.5 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    {emp.activeTasks} open tasks
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Tasks & Priorities */}
        <div className="p-6 rounded-2xl bg-white dark:bg-[#20221f] border border-slate-200 dark:border-[#383b35] space-y-3.5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                Tasks & Priorities ({pillar.tasks.length})
              </h2>
              <p className="text-base text-slate-500 dark:text-slate-400">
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
                      ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/40'
                      : 'bg-slate-50/50 dark:bg-[#252723] border-slate-200/70 dark:border-[#383b35]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono text-slate-500">
                          {task.id}
                        </span>
                        <span
                          className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                            isCrit
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                          }`}
                        >
                          {task.priority}
                        </span>
                        {isOverdue && (
                          <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-rose-600 text-white flex items-center gap-1">
                            <AlertCircle className="w-2.5 h-2.5" /> Overdue
                          </span>
                        )}
                      </div>
                      <p className="text-base font-semibold text-slate-900 dark:text-white mt-1">
                        {task.title}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-sm text-slate-500 dark:text-slate-400 mt-2 pt-1.5 border-t border-slate-200/60 dark:border-slate-800">
                    <span>
                      Owner: <strong className="text-slate-700 dark:text-slate-300 font-medium">{task.assignedTo}</strong>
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
      <div className="p-6 rounded-2xl bg-white dark:bg-[#20221f] border border-slate-200 dark:border-[#383b35] space-y-3">
        <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-slate-700 dark:text-slate-300" />
          Recent Activity
        </h2>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {pillar.activities.map((act) => (
            <div key={act.id} className="py-2.5 flex items-center justify-between gap-3 text-base">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
                <span className="text-slate-600 dark:text-slate-400">
                  <strong className="text-slate-900 dark:text-white font-medium">{act.user}</strong> {act.action}{' '}
                  <strong className="text-slate-800 dark:text-slate-200 font-medium">{act.target}</strong>
                </span>
              </div>
              <span className="text-sm text-slate-400 shrink-0">{act.timestamp}</span>
            </div>
          ))}
        </div>
      </div>

      {/* DIRECTOR DETAIL MODAL */}
      {selectedDirector && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-[#20221f] border border-slate-200 dark:border-[#383b35] rounded-2xl max-w-lg w-full p-6 relative">
            <button
              onClick={() => setSelectedDirector(null)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-primary/90"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-xl bg-primary text-primary-foreground font-bold text-lg flex items-center justify-center shrink-0">
                {selectedDirector.avatar}
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  {selectedDirector.name}
                </h3>
                <p className="text-base font-semibold text-slate-600 dark:text-slate-400">
                  {selectedDirector.role}
                </p>
                <p className="text-base text-slate-400">{selectedDirector.department}</p>
              </div>
            </div>

            <div className="mt-5 space-y-4 text-base">
              <div>
                <span className="font-semibold text-slate-800 dark:text-slate-200 block mb-1">Director Biography</span>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed bg-slate-50 dark:bg-[#252723] p-3 rounded-xl border border-slate-200/70 dark:border-[#383b35]">
                  {selectedDirector.bio}
                </p>
              </div>

              <div>
                <span className="font-semibold text-slate-800 dark:text-slate-200 block mb-1">Responsibilities</span>
                <ul className="space-y-1 list-disc list-inside text-slate-600 dark:text-slate-400">
                  {selectedDirector.responsibilities.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-slate-400 block">Email</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{selectedDirector.email}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Direct Line</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{selectedDirector.phone}</span>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-[#20221f] border border-slate-200 dark:border-[#383b35] rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 relative">
            <button
              onClick={() => setSelectedEmployee(null)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-primary/90"
            >
              <X className="w-4 h-4" />
            </button>
            <div>
              <span className="text-xs font-mono text-slate-500">
                {selectedEmployee.id}
              </span>
              <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                {selectedEmployee.name}
              </h3>
              <p className="text-base text-slate-500">
                {selectedEmployee.role} • {selectedEmployee.team}
              </p>
            </div>

            <div className="mt-4 p-3.5 rounded-xl bg-slate-50 dark:bg-[#252723] border border-slate-200/70 dark:border-[#383b35] text-base space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Status</span>
                <span className="font-bold text-emerald-600">{selectedEmployee.status}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Active Tasks</span>
                <span className="font-bold text-slate-900 dark:text-white">{selectedEmployee.activeTasks} Tasks</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Pillar</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">{pillar.name}</span>
              </div>
            </div>

            <div className="mt-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-base font-bold text-slate-900 dark:text-white">Active tasks</h4>
                  <p className="mt-1 text-sm text-slate-500">Tasks currently in progress or overdue for {selectedEmployee.name}.</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">{selectedEmployeeActiveTasks.length} tasks</span>
              </div>
              {selectedEmployeeActiveTasks.length ? (
                <div className="mt-3 space-y-2">
                  {selectedEmployeeActiveTasks.map((task) => (
                    <article key={task.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#383b35] dark:bg-[#252723]">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-base font-semibold text-slate-900 dark:text-white">{task.title}</p>
                          <p className="mt-1 text-xs text-slate-500">{task.id} · Due {task.dueDate}</p>
                        </div>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${task.status === 'Overdue' ? 'bg-rose-100 text-rose-700' : task.status === 'In Progress' ? 'bg-lime-100 text-lime-800 dark:bg-lime-950/50 dark:text-lime-300' : 'bg-amber-100 text-amber-700'}`}>{task.status}</span>
                      </div>
                      <div className="mt-2 flex items-center justify-between text-xs text-slate-500"><span>Priority: <b className="text-slate-700 dark:text-slate-300">{task.priority}</b></span><span>{task.status === 'Overdue' ? 'Needs immediate attention' : task.status === 'In Progress' ? 'Currently being worked on' : 'Not started'}</span></div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="mt-3 rounded-xl border border-dashed border-slate-200 p-3 text-base text-slate-500 dark:border-slate-700">No task details are assigned to this team member.</p>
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
      <SidePanel
        open={projectOpen && Boolean(selectedProject)}
        onClose={() => setProjectOpen(false)}
        title={selectedProject?.title ?? 'Project'}
        description="Milestones, quotation and agreement"
      >
      {selectedProject && (
          <div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-slate-500">
                  {selectedProject.id}
                </span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {selectedProject.status}
                </span>
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1">
                {selectedProject.title}
              </h3>
              <p className="text-base text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {selectedProject.description}
              </p>
            </div>

            <div className="mt-4 p-3.5 rounded-xl bg-slate-50 dark:bg-[#252723] border border-slate-200/70 dark:border-[#383b35] text-base space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-slate-500">Progress</span>
                <span className="font-bold text-slate-900 dark:text-white text-base tabular-nums">{selectedProject.progress}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-lime-500"
                  style={{ width: `${selectedProject.progress}%` }}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-sm">
                <div>
                  <span className="text-slate-400 block">Project Lead</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{selectedProject.lead}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Target Deadline</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{selectedProject.deadline}</span>
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-2 text-base">
              <span className="font-semibold text-slate-800 dark:text-slate-200 block">
                Milestones
              </span>
              <div className="space-y-1.5">
                {selectedProject.milestones.map((ms, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-lg border border-slate-200/70 dark:border-[#383b35] bg-white dark:bg-[#252723] flex items-center justify-between text-base"
                  >
                    <span className="text-slate-700 dark:text-slate-300 font-medium">{ms.name}</span>
                    {ms.completed ? (
                      <span className="text-emerald-600 font-bold flex items-center gap-1 text-sm">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Done
                      </span>
                    ) : (
                      <span className="text-slate-400 text-sm font-normal">Pending</span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {pillar.id === 'ai-it-solutions' && (
              <section className="mt-5 space-y-3" aria-label="Project quotations and agreements">
                <div>
                  <h4 className="text-base font-semibold text-slate-800 dark:text-slate-200">
                    Quotation & Agreement
                  </h4>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Sample commercial details for the founder overview.
                  </p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <article className="rounded-xl border border-slate-200/70 bg-slate-50 p-3 dark:border-[#383b35] dark:bg-[#252723]">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-slate-500" />
                      <h5 className="text-base font-semibold text-slate-800 dark:text-slate-200">Quotation</h5>
                    </div>
                    <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                      {selectedProject.quotation?.reference ?? 'Not available'}
                    </p>
                    <p className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                      {selectedProject.quotation?.amount ?? '—'}
                    </p>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                      Status: {selectedProject.quotation?.status ?? 'Not available'}
                    </p>
                  </article>
                  <article className="rounded-xl border border-slate-200/70 bg-slate-50 p-3 dark:border-[#383b35] dark:bg-[#252723]">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-slate-500" />
                        <h5 className="text-base font-semibold text-slate-800 dark:text-slate-200">Agreement</h5>
                      </div>
                      {selectedProject.agreement && (
                        <button
                          type="button"
                          onClick={() => downloadAgreement(selectedProject)}
                          aria-label={`Download sample agreement ${selectedProject.agreement.reference}`}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          <Download className="h-3 w-3" />
                          Download
                        </button>
                      )}
                    </div>
                    <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                      {selectedProject.agreement?.reference ?? 'Not available'}
                    </p>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                      Status: {selectedProject.agreement?.status ?? 'Not available'}
                    </p>
                    {selectedProject.agreement?.signedDate && (
                      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                        Signed: {selectedProject.agreement.signedDate}
                      </p>
                    )}
                  </article>
                </div>
              </section>
            )}

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setProjectOpen(false)}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-semibold text-base hover:bg-primary/90"
              >
                Done
              </button>
            </div>
          </div>
      )}
      </SidePanel>
    </div>
  );
}
