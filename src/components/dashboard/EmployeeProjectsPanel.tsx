'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BriefcaseBusiness, CheckCircle2, Clock3, LayoutGrid, List, Search, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { DashboardMetricCard } from '@/components/shared/DashboardMetricCard';
import { StatusBadge } from '@/components/shared/StatusBadge';
import type { TaskItem } from '@/types';

export default function EmployeeProjectsPanel({ compact = false }: { compact?: boolean }) {
  const { currentEmployee, tasks } = useApp();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Completed'>('All');
  const [view, setView] = useState<'Grid' | 'List'>('Grid');
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const projectMap = new Map<string, TaskItem[]>();

  tasks
    .filter((task) => task.assignedToId === currentEmployee.id)
    .forEach((task) => {
      const projectTasks = projectMap.get(task.project) ?? [];
      projectMap.set(task.project, [...projectTasks, task]);
    });

  const projects = Array.from(projectMap.entries())
    .map(([name, projectTasks]) => ({
      name,
      tasks: projectTasks,
      completed: projectTasks.filter((task) => task.status === 'Approved').length,
      pendingDeliverables: projectTasks.filter((task) => task.status !== 'Approved').length,
      progress: Math.round(projectTasks.reduce((total, task) => total + task.progressPct, 0) / projectTasks.length),
      nextDueDate: projectTasks.map((task) => task.dueDate).sort()[0],
      startDate: projectTasks.map((task) => task.startDate).sort()[0],
    }))
    .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
  const visibleProjects = compact ? projects.slice(0, 3) : projects;
  const filteredProjects = useMemo(() => visibleProjects.filter((project) => {
    const matchesSearch = project.name.toLowerCase().includes(query.trim().toLowerCase());
    const projectStatus = project.pendingDeliverables ? 'Active' : 'Completed';
    return matchesSearch && (statusFilter === 'All' || projectStatus === statusFilter);
  }), [visibleProjects, query, statusFilter]);
  const activeProjects = projects.filter((project) => project.pendingDeliverables > 0).length;
  const completedProjects = projects.length - activeProjects;
  const pendingDeliverables = projects.reduce((total, project) => total + project.pendingDeliverables, 0);

  return (
    <>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BriefcaseBusiness className="h-4 w-4 text-blue-600 dark:text-blue-300" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">My Projects</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {projects.length} projects from your assigned work
          </p>
        </div>
        {compact && (
          <Link
            href="/my-projects"
            className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300"
          >
            View all <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>

      {!compact && (
        <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <DashboardMetricCard label="Assigned projects" value={projects.length} icon={BriefcaseBusiness} tone="indigo" />
          <DashboardMetricCard label="Active projects" value={activeProjects} icon={Clock3} tone="blue" />
          <DashboardMetricCard label="Completed projects" value={completedProjects} icon={CheckCircle2} tone="emerald" />
          <DashboardMetricCard label="Pending deliverables" value={pendingDeliverables} icon={List} tone="amber" />
        </div>
      )}

      {!compact && (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <label className="relative block sm:max-w-xs sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search projects"
              aria-label="Search projects"
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-xs outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-violet-950"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {(['All', 'Active', 'Completed'] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                aria-pressed={statusFilter === filter}
                onClick={() => setStatusFilter(filter)}
                className={`rounded-lg px-3 py-2 text-[11px] font-semibold ${statusFilter === filter ? 'bg-violet-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'}`}
              >
                {filter}
              </button>
            ))}
            <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700" aria-label="Project view">
              <button type="button" aria-label="Grid view" aria-pressed={view === 'Grid'} onClick={() => setView('Grid')} className={`rounded-md p-1.5 ${view === 'Grid' ? 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300' : 'text-slate-500'}`}>
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button type="button" aria-label="List view" aria-pressed={view === 'List'} onClick={() => setView('List')} className={`rounded-md p-1.5 ${view === 'List' ? 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300' : 'text-slate-500'}`}>
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={`mt-4 ${view === 'Grid' && !compact ? 'grid gap-3 md:grid-cols-2' : 'space-y-3'}`}>
        {filteredProjects.map((project) => {
          const openTasks = project.pendingDeliverables;
          return (
            <article key={project.name} className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{project.name}</h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {project.tasks.length} assigned {project.tasks.length === 1 ? 'task' : 'tasks'} · {openTasks} open
                  </p>
                </div>
                <StatusBadge label={`${project.progress}%`} variant="info" />
              </div>
              <div className="mt-3 flex items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Started {project.startDate} · Next deadline {project.nextDueDate}</span>
                <span>{project.completed} completed</span>
              </div>
              {!compact && (
                <button type="button" onClick={() => setSelectedProject(project.name)} className="mt-3 text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300">
                  View project details <ArrowRight className="ml-1 inline h-3.5 w-3.5" />
                </button>
              )}
            </article>
          );
        })}
        {!filteredProjects.length && (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
            {projects.length ? 'No projects match your search or filter.' : 'No projects have been assigned yet.'}
          </p>
        )}
      </div>
    </section>
    {selectedProject && (() => {
      const project = projects.find((item) => item.name === selectedProject);
      if (!project) return null;
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onClick={() => setSelectedProject(null)}>
          <section role="dialog" aria-modal="true" aria-labelledby="project-details-title" className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="project-details-title" className="text-lg font-bold text-slate-900 dark:text-white">{project.name}</h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{project.tasks.length} assigned tasks · {project.progress}% average progress</p>
              </div>
              <button type="button" onClick={() => setSelectedProject(null)} aria-label="Close project details" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-label={`${project.name} progress`} aria-valuenow={project.progress} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-violet-500" style={{ width: `${project.progress}%` }} />
            </div>
            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {project.tasks.map((task) => (
                <article key={task.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">{task.title}</h3>
                    <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">Due {task.dueDate} · {task.progressPct}% complete</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge label={task.priority} variant={task.priority === 'Critical' ? 'danger' : task.priority === 'High' ? 'warning' : 'info'} />
                    <StatusBadge label={task.status} variant={task.status === 'Approved' ? 'success' : task.status === 'Submitted' ? 'purple' : 'info'} />
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>
      );
    })()}
    </>
  );
}
