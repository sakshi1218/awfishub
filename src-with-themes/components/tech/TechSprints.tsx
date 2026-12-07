import { CheckCircle2, Circle, Clock3, ListTodo } from 'lucide-react';
import { techPanelClass } from './styles';

const taskGroups = [
  { title: 'To Do', icon: Circle, color: 'text-muted', tasks: ['Improve document search', 'Add API validation', 'Update project filters'] },
  { title: 'In Progress', icon: Clock3, color: 'text-accent', tasks: ['Dashboard responsive improvements', 'Backend API optimization'] },
  { title: 'Done', icon: CheckCircle2, color: 'text-success', tasks: ['Authentication improvements', 'Fixed report modal', 'Updated navigation icons'] },
];

export default function TechSprints() {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">DEMO DATA</p>
        <h2 className="mt-1 text-lg font-bold tracking-tight text-text">Tech Sprints</h2>
      </div>

      <section className={`${techPanelClass} p-4 sm:p-5`}>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-accent">Sprint 08</p>
            <h3 className="mt-1 text-base font-semibold text-text">Sprint 08 — Platform Improvements</h3>
            <p className="mt-1 text-xs text-muted">16 November 2026 – 30 November 2026</p>
          </div>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <ListTodo className="h-5 w-5" />
          </span>
        </div>
        <div className="mt-5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-text">Sprint progress</span>
            <span className="font-semibold text-text">65%</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Sprint progress" aria-valuenow={65} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-accent" style={{ width: '65%' }} />
          </div>
        </div>
        <div className="mt-5 grid grid-cols-3 divide-x rounded-xl py-3 divide-border bg-surface-2/60">
          {[
            { label: 'Total tasks', value: '20' },
            { label: 'Completed', value: '13' },
            { label: 'Remaining', value: '7' },
          ].map((item) => (
            <div key={item.label} className="px-3 text-center">
              <p className="text-lg font-bold text-text">{item.value}</p>
              <p className="mt-1 text-[10px] text-muted">{item.label}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid items-stretch gap-4 md:grid-cols-3">
        {taskGroups.map((group) => {
          const Icon = group.icon;
          return (
            <section key={group.title} className={`${techPanelClass} h-full p-4 sm:p-5`}>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-text">
                <Icon className={`h-4 w-4 ${group.color}`} /> {group.title}
                <span className="ml-auto text-[11px] font-medium text-muted">{group.tasks.length}</span>
              </h3>
              <ul className="mt-3 space-y-2">
                {group.tasks.map((task) => (
                  <li key={task} className="rounded-xl px-3 py-2.5 text-xs leading-5 bg-surface-2/60 text-text">
                    {task}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
