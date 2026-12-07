'use client';

import { useState, type FormEvent } from 'react';
import { Plus, FolderKanban } from 'lucide-react';
import TechModal from './TechModal';
import { techInputClass, techPanelClass, techPrimaryButtonClass } from './styles';

type ProjectStatus = 'In Progress' | 'Planning' | 'Completed';

interface TechProject {
  name: string;
  description: string;
  status: ProjectStatus;
  progress: number;
  members: string[];
  deadline: string;
}

const initialProjects: TechProject[] = [
  { name: 'Website Redesign', description: 'Refresh the public website experience and page structure.', status: 'In Progress', progress: 75, members: ['AS', 'RP', 'KV'], deadline: '15 December 2026' },
  { name: 'AI Chatbot', description: 'Build a conversational assistant for common user questions.', status: 'Planning', progress: 20, members: ['AV', 'NK'], deadline: '20 December 2026' },
  { name: 'Mobile App', description: 'Create a mobile app experience for learners.', status: 'In Progress', progress: 55, members: ['SJ', 'RM', 'AS', 'DM'], deadline: '10 January 2027' },
  { name: 'CRM Integration', description: 'Connect CRM workflows with existing business tools.', status: 'Completed', progress: 100, members: ['KS', 'RP', 'KV'], deadline: '30 November 2026' },
];

const statusClasses: Record<ProjectStatus, string> = {
  'In Progress': 'bg-accent-soft text-accent',
  Planning: 'bg-warning/15 text-warning',
  Completed: 'bg-success/15 text-success',
};

export default function TechProjects() {
  const [projects, setProjects] = useState<TechProject[]>(initialProjects);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [notice, setNotice] = useState('');

  const addProject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const name = String(formData.get('name') ?? '').trim();
    if (!name) return;
    setProjects((current) => [
      {
        name,
        description: String(formData.get('description') ?? '').trim() || 'New demo project.',
        status: 'Planning',
        progress: 0,
        members: ['TM'],
        deadline: String(formData.get('deadline') ?? '') || 'Not set',
      },
      ...current,
    ]);
    setNewProjectOpen(false);
    setNotice('Demo project added in this session only.');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">DEMO DATA</p>
          <h2 className="mt-1 text-lg font-bold tracking-tight text-text">Tech Projects</h2>
        </div>
        <button type="button" onClick={() => setNewProjectOpen(true)} className={techPrimaryButtonClass}>
          <Plus className="h-4 w-4" /> New Project
        </button>
      </div>

      {notice && <p role="status" className="text-xs text-success">{notice}</p>}

      <div className="grid items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {projects.map((project) => (
          <article key={project.name} className={`${techPanelClass} flex h-full flex-col p-4 sm:p-5`}>
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <FolderKanban className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="break-words text-sm font-semibold text-text">{project.name}</h3>
                <span className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${statusClasses[project.status]}`}>
                  {project.status}
                </span>
              </div>
            </div>
            <p className="mt-4 min-h-10 text-xs leading-5 text-text">{project.description}</p>
            <div className="mt-4">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-text">Progress</span>
                <span className="font-semibold text-text">{project.progress}%</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label={`${project.name} progress`} aria-valuenow={project.progress} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${project.progress}%` }} />
              </div>
            </div>
            <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t pt-4 border-border">
              <div className="flex items-center gap-2">
                <div className="flex -space-x-2" aria-label={`${project.members.length} team members`}>
                  {project.members.map((member, index) => (
                    <span key={`${member}-${index}`} className="flex h-7 w-7 items-center justify-center rounded-full border-2 text-[9px] font-bold border-border bg-accent-soft text-accent">
                      {member}
                    </span>
                  ))}
                </div>
                <span className="text-[11px] text-muted">{project.members.length} members</span>
              </div>
              <span className="text-right text-[11px] text-muted">Due {project.deadline}</span>
            </div>
          </article>
        ))}
      </div>

      {newProjectOpen && (
        <TechModal title="New demo project" onClose={() => setNewProjectOpen(false)}>
          <form onSubmit={addProject} className="space-y-4">
            <p className="text-xs leading-5 text-muted">This creates a temporary demo card in this browser session only.</p>
            <label className="block space-y-1.5 text-xs font-medium text-text">
              Project name
              <input name="name" required className={techInputClass} placeholder="Enter project name" />
            </label>
            <label className="block space-y-1.5 text-xs font-medium text-text">
              Short description
              <textarea name="description" rows={3} className={techInputClass} placeholder="Describe the demo project" />
            </label>
            <label className="block space-y-1.5 text-xs font-medium text-text">
              Deadline
              <input name="deadline" type="date" className={techInputClass} />
            </label>
            <div className="flex justify-end">
              <button type="submit" className={techPrimaryButtonClass}><Plus className="h-4 w-4" /> Add demo project</button>
            </div>
          </form>
        </TechModal>
      )}
    </div>
  );
}
