'use client';

import Link from 'next/link';
import { ArrowRight, BriefcaseBusiness } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { StatusBadge } from '@/components/shared/StatusBadge';
import type { TaskItem } from '@/types';

export default function EmployeeProjectsPanel({ compact = false }: { compact?: boolean }) {
  const { currentEmployee, tasks } = useApp();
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
      progress: Math.round(projectTasks.reduce((total, task) => total + task.progressPct, 0) / projectTasks.length),
      nextDueDate: projectTasks.map((task) => task.dueDate).sort()[0],
    }))
    .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
  const visibleProjects = compact ? projects.slice(0, 3) : projects;

  return (
    <section className="rounded-2xl border p-5 shadow-sm border-border bg-surface">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BriefcaseBusiness className="h-4 w-4 text-info" />
            <h2 className="text-sm font-bold text-text">My Projects</h2>
          </div>
          <p className="mt-1 text-xs text-muted">
            {projects.length} projects from your assigned work
          </p>
        </div>
        {compact && (
          <Link
            href="/my-projects"
            className="inline-flex items-center gap-1 text-xs font-semibold text-accent"
          >
            View all <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>

      <div className="mt-4 space-y-3">
        {visibleProjects.map((project) => {
          const openTasks = project.tasks.length - project.completed;
          return (
            <article key={project.name} className="rounded-xl border p-3 border-border">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-text">{project.name}</h3>
                  <p className="mt-0.5 text-xs text-muted">
                    {project.tasks.length} assigned {project.tasks.length === 1 ? 'task' : 'tasks'} · {openTasks} open
                  </p>
                </div>
                <StatusBadge label={`${project.progress}%`} variant="info" />
              </div>
              <div className="mt-3 flex items-center justify-between gap-3 text-[11px] text-muted">
                <span>Next deadline: {project.nextDueDate}</span>
                <span>{project.completed} completed</span>
              </div>
            </article>
          );
        })}
        {!visibleProjects.length && (
          <p className="rounded-xl border border-dashed px-4 py-6 text-center text-xs border-border text-muted">
            No projects have been assigned yet.
          </p>
        )}
      </div>
    </section>
  );
}
