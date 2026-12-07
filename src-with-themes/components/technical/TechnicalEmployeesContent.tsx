'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ClipboardList, LoaderCircle, UserRound, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';

type Employee = {
  id: string;
  name: string;
  employeeId: string;
  designation: string;
  status: string;
  departmentId?: string | null;
  department?: { id: string; name: string; code: string } | null;
  responsibilities?: string | null;
  isDemo?: boolean;
};

type Task = { id: string; title: string; description?: string; assignedToId: string; status: string; priority?: string; deadline?: string };
type DemoTask = { title: string; description: string; status: string; priority: string; deadline?: string };

const inputClass = 'w-full rounded-xl border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-accent/30 border-border bg-surface text-text';

const demoEmployees: Employee[] = [
  { id: 'demo-employee-aarav', employeeId: 'TECH-D01', name: 'Aarav Sharma', designation: 'Tech Lead', status: 'ACTIVE', department: { id: 'demo-tech', name: 'Technology', code: 'TECH' }, responsibilities: 'Website Redesign', isDemo: true },
  { id: 'demo-employee-riya', employeeId: 'TECH-D02', name: 'Riya Patel', designation: 'Frontend Developer', status: 'ACTIVE', department: { id: 'demo-tech', name: 'Technology', code: 'TECH' }, responsibilities: 'Website Redesign', isDemo: true },
  { id: 'demo-employee-aditya', employeeId: 'TECH-D03', name: 'Aditya Verma', designation: 'Backend Developer', status: 'ACTIVE', department: { id: 'demo-tech', name: 'Technology', code: 'TECH' }, responsibilities: 'AI Chatbot', isDemo: true },
  { id: 'demo-employee-neha', employeeId: 'TECH-D04', name: 'Neha Kulkarni', designation: 'AI/ML Engineer', status: 'ACTIVE', department: { id: 'demo-tech', name: 'Technology', code: 'TECH' }, responsibilities: 'AI Chatbot', isDemo: true },
  { id: 'demo-employee-karan', employeeId: 'TECH-D05', name: 'Karan Shah', designation: 'Full Stack Developer', status: 'ACTIVE', department: { id: 'demo-tech', name: 'Technology', code: 'TECH' }, responsibilities: 'CRM Integration', isDemo: true },
  { id: 'demo-employee-sneha', employeeId: 'TECH-D06', name: 'Sneha Joshi', designation: 'UI/UX Designer', status: 'ACTIVE', department: { id: 'demo-tech', name: 'Technology', code: 'TECH' }, responsibilities: 'Mobile App', isDemo: true },
];

export default function TechnicalEmployeesContent() {
  const { currentUser, isFounder } = useAuth();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailsEmployee, setDetailsEmployee] = useState<Employee | null>(null);
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [demoAssignedTasks, setDemoAssignedTasks] = useState<Record<string, DemoTask[]>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ title: '', description: '', deadline: '', priority: 'MEDIUM' });

  const loadData = async () => {
    try {
      const [employeeResponse, taskResponse] = await Promise.all([fetch('/api/employees'), fetch('/api/tasks')]);
      if (employeeResponse.ok) setEmployees(await employeeResponse.json());
      if (taskResponse.ok) setTasks(await taskResponse.json());
    } catch {
      setError('Unable to load employee and task details. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void loadData(); }, []);

  const technicalEmployees = useMemo(
    () => employees.filter((employee) => /tech/i.test(`${employee.department?.name ?? ''} ${employee.department?.code ?? ''}`)),
    [employees],
  );
  const visibleEmployees = technicalEmployees.length > 0
    ? technicalEmployees
    : employees.filter((employee) => employee.status === 'ACTIVE').length > 0
      ? employees.filter((employee) => employee.status === 'ACTIVE')
      : demoEmployees;
  const demoProjects = ['Website Redesign', 'AI Chatbot', 'CRM Integration', 'Mobile App'];
const demoTasks: DemoTask[] = [
  { title: 'Review sprint backlog', description: 'Review open sprint items, confirm priorities, and identify blockers for the team.', status: 'In progress', priority: 'High' },
  { title: 'Update technical documentation', description: 'Update the setup guide and document the latest API and deployment changes.', status: 'Not started', priority: 'Medium' },
  { title: 'Complete code review', description: 'Review open pull requests for correctness, readability, and test coverage.', status: 'In progress', priority: 'High' },
  { title: 'Verify release checklist', description: 'Check release notes, deployment steps, and post-release monitoring items.', status: 'Not started', priority: 'Medium' },
];

  const assignTask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedEmployee) return;
    if (selectedEmployee.isDemo) {
      setDemoAssignedTasks((existing) => ({
        ...existing,
        [selectedEmployee.id]: [{ ...form, status: 'Not started' }, ...(existing[selectedEmployee.id] ?? [])],
      }));
      setSelectedEmployee(null);
      setForm({ title: '', description: '', deadline: '', priority: 'MEDIUM' });
      return;
    }
    if (!currentUser || !isFounder) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          departmentId: selectedEmployee.departmentId,
          assignedById: currentUser.id,
          assignedToId: selectedEmployee.id,
          startDate: new Date().toISOString(),
        }),
      });
      if (!response.ok) throw new Error('Task assignment failed. Check the details and try again.');
      setSelectedEmployee(null);
      setForm({ title: '', description: '', deadline: '', priority: 'MEDIUM' });
      await loadData();
    } catch (assignmentError) {
      setError(assignmentError instanceof Error ? assignmentError.message : 'Task assignment failed. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-5" aria-label="Technical employees">
      {error && <p role="alert" className="rounded-xl border px-4 py-3 text-sm border-danger/30 bg-danger/15 text-danger">{error}</p>}

      <div className="technical-glass-card technical-matrix-surface overflow-hidden rounded-2xl border shadow-sm border-border bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="text-sm uppercase tracking-wide bg-surface-2 text-text">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Employee</th>
                <th className="px-5 py-3.5 font-semibold">Employee task</th>
                <th className="px-5 py-3.5 font-semibold">Project assigned</th>
                <th className="px-5 py-3.5 text-right font-semibold">Task assignment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-surface">
              {loading ? (
                <tr><td colSpan={4} className="px-5 py-12 text-center text-muted"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />Loading technical employees…</td></tr>
              ) : visibleEmployees.length === 0 ? (
                <tr><td colSpan={4} className="px-5 py-12 text-center text-muted">No employee data is available.</td></tr>
              ) : visibleEmployees.map((employee, index) => {
                const employeeTasks = tasks.filter((task) => task.assignedToId === employee.id);
                const demoTasksForEmployee = demoAssignedTasks[employee.id] ?? [];
                const canOpenDetails = isFounder || (!currentUser && employee.isDemo);
                return (
                  <tr
                    key={employee.id}
                    tabIndex={canOpenDetails ? 0 : undefined}
                    onClick={() => { if (canOpenDetails) setDetailsEmployee(employee); }}
                    onKeyDown={(event) => {
                      if (canOpenDetails && (event.key === 'Enter' || event.key === ' ')) {
                        event.preventDefault();
                        setDetailsEmployee(employee);
                      }
                    }}
                    className={`align-top ${canOpenDetails ? 'cursor-pointer transition-colors focus:outline-none active:bg-accent-soft focus:bg-accent-soft dark:hover:bg-accent-soft' : ''}`}
                  >
                    <td className="px-5 py-4">
                      <div className="flex items-start gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"><UserRound className="h-4 w-4" /></span>
                        <span className="min-w-0">
                          <strong className="block text-base font-semibold text-text">{employee.name}</strong>
                          <button type="button" onClick={(event) => { event.stopPropagation(); setDetailsEmployee(employee); }} className="mt-1 text-sm font-medium underline-offset-2 hover:underline focus:outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-accent text-accent">View profile</button>
                        </span>
                      </div>
                    </td>
                    <td className="max-w-sm px-5 py-4">
                      <span className="inline-flex items-start gap-1.5 text-base leading-6 text-text"><ClipboardList className="mt-1 h-4 w-4 shrink-0" />{[...demoTasksForEmployee.map((task) => task.title), ...employeeTasks.slice(0, 3).map((task) => task.title)].join(', ') || demoTasks[index % demoTasks.length].title}</span>
                    </td>
                    <td className="px-5 py-4 text-base leading-6 text-text">{employee.responsibilities?.trim() || demoProjects[index % demoProjects.length]}</td>
                    <td className="px-5 py-4 text-right">
                      <button type="button" disabled={!isFounder && !(employee.isDemo && !currentUser)} onClick={(event) => { event.stopPropagation(); setError(''); setSelectedEmployee(employee); }} className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold shadow-sm transition focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 bg-accent text-accent-contrast hover:bg-accent-soft focus:ring-accent dark:focus:ring-offset-surface">Assign Task</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {detailsEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/45 p-4 backdrop-blur-md" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetailsEmployee(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="employee-task-details-heading" className="dashboard-liquid-glass technical-glass-card technical-glass-dialog w-full max-w-lg rounded-2xl border p-5 shadow-xl border-border bg-surface sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-accent">Employee profile</p>
                <h3 id="employee-task-details-heading" className="mt-1 text-lg font-bold text-text">{detailsEmployee.name}</h3>
                <p className="mt-1 text-sm text-muted">{detailsEmployee.designation} · {detailsEmployee.employeeId}</p>
              </div>
              <button type="button" onClick={() => setDetailsEmployee(null)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-text hover:bg-surface-2">Close</button>
            </div>
            <div className="mt-5 space-y-4">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Employee tasks</h4>
                <div className="mt-2 space-y-3">
                  {[
                    ...(demoAssignedTasks[detailsEmployee.id] ?? []),
                    ...tasks.filter((task) => task.assignedToId === detailsEmployee.id),
                  ].length > 0 ? [
                    ...(demoAssignedTasks[detailsEmployee.id] ?? []),
                    ...tasks.filter((task) => task.assignedToId === detailsEmployee.id),
                  ].map((task, index) => (
                    <article key={`${task.title}-${index}`} className="rounded-xl p-3 bg-surface-2">
                      <h5 className="text-sm font-semibold text-text">{task.title}</h5>
                      <p className="mt-1 text-sm leading-5 text-text">{task.description || 'No additional task description provided.'}</p>
                      <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted">
                        <span className="rounded-full px-2.5 py-1 bg-surface">Status: {task.status.replace(/_/g, ' ')}</span>
                        {task.priority && <span className="rounded-full px-2.5 py-1 bg-surface">Priority: {task.priority}</span>}
                        {task.deadline && <span className="rounded-full px-2.5 py-1 bg-surface">Due: {new Date(task.deadline).toLocaleDateString()}</span>}
                      </div>
                    </article>
                  )) : (() => {
                    const demoTask = demoTasks[Math.max(0, visibleEmployees.findIndex((employee) => employee.id === detailsEmployee.id)) % demoTasks.length];
                    return (
                      <article className="rounded-xl p-3 bg-surface-2">
                        <h5 className="text-sm font-semibold text-text">{demoTask.title}</h5>
                        <p className="mt-1 text-sm leading-5 text-text">{demoTask.description}</p>
                        <div className="mt-3 flex gap-2 text-xs text-muted"><span className="rounded-full px-2.5 py-1 bg-surface">Status: {demoTask.status}</span><span className="rounded-full px-2.5 py-1 bg-surface">Priority: {demoTask.priority}</span></div>
                      </article>
                    );
                  })()}
                </div>
              </div>
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Project assigned</h4>
                <p className="mt-2 rounded-lg px-3 py-2 text-sm bg-surface-2 text-text">{detailsEmployee.responsibilities?.trim() || demoProjects[visibleEmployees.findIndex((employee) => employee.id === detailsEmployee.id) % demoProjects.length]}</p>
              </div>
            </div>
          </section>
        </div>
      )}

      {selectedEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/45 p-4 backdrop-blur-md" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setSelectedEmployee(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="assign-technical-task-heading" className="dashboard-liquid-glass technical-glass-card technical-glass-dialog w-full max-w-lg rounded-2xl border p-5 shadow-xl border-border bg-surface sm:p-6">
            <div className="mb-5 flex items-start justify-between gap-4"><div><h3 id="assign-technical-task-heading" className="text-lg font-bold text-text">Assign task</h3><p className="mt-1 text-sm text-muted">Assigning to {selectedEmployee.name}</p></div><button type="button" aria-label="Close" disabled={saving} onClick={() => setSelectedEmployee(null)} className="rounded-lg p-2 text-muted disabled:opacity-50 hover:bg-surface-2"><X className="h-4 w-4" /></button></div>
            <form onSubmit={assignTask} className="space-y-4">
              <label className="block text-xs font-semibold text-text">Task title<input required maxLength={120} className={`${inputClass} mt-1.5`} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
              <label className="block text-xs font-semibold text-text">Description<textarea required rows={3} className={`${inputClass} mt-1.5`} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-text">Deadline<input required type="date" min={new Date().toISOString().slice(0, 10)} className={`${inputClass} mt-1.5`} value={form.deadline} onChange={(event) => setForm({ ...form, deadline: event.target.value })} /></label>
                <label className="block text-xs font-semibold text-text">Priority<select className={`${inputClass} mt-1.5`} value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option><option value="CRITICAL">Critical</option></select></label>
              </div>
              <div className="flex justify-end gap-2 border-t pt-4 border-border"><button type="button" disabled={saving} onClick={() => setSelectedEmployee(null)} className="rounded-lg border px-4 py-2 text-xs font-semibold disabled:opacity-50 border-border text-text hover:bg-surface-2">Cancel</button><button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accent-contrast hover:bg-accent/90 disabled:opacity-60">{saving && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}Assign task</button></div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
