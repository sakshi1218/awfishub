'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus, Search, AlertTriangle, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  TaskItem,
  TaskPriority,
  TaskLifecycleStatus,
  Employee,
} from '@/types';
import { TeamWorkloadView } from './TeamWorkloadView';

const STATUS_TABS: {
  id: TaskLifecycleStatus;
  label: string;
  dot: string;
  activeCls: string;
  stripeCls: string;
}[] = [
  {
    id: 'Assigned',
    label: 'Assigned',
    dot: 'bg-blue-600',
    activeCls: 'border-primary bg-primary/10 text-foreground',
    stripeCls: 'border-l-blue-600',
  },
  {
    id: 'In Progress',
    label: 'Ongoing',
    dot: 'bg-amber-600',
    activeCls: 'border-primary bg-primary/10 text-foreground',
    stripeCls: 'border-l-amber-600',
  },
  {
    id: 'Submitted',
    label: 'Submitted',
    dot: 'bg-sky-600',
    activeCls: 'border-primary bg-primary/10 text-foreground',
    stripeCls: 'border-l-sky-600',
  },
  {
    id: 'Approved',
    label: 'Approved',
    dot: 'bg-emerald-600',
    activeCls: 'border-primary bg-primary/10 text-foreground',
    stripeCls: 'border-l-emerald-600',
  },
  {
    id: 'Returned',
    label: 'Overdue',
    dot: 'bg-rose-600',
    activeCls: 'border-primary bg-primary/10 text-foreground',
    stripeCls: 'border-l-rose-600',
  },
];

const PRIORITY_BADGE: Record<TaskPriority, string> = {
  Critical: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  High: 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300',
  Medium: 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  Low: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

function formatDueShort(dateStr: string) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function formatDueTime(timeStr?: string) {
  if (!timeStr) return '';
  const [hours, minutes] = timeStr.split(':').map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return timeStr;
  const period = hours >= 12 ? 'PM' : 'AM';
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${period}`;
}

export function TasksView({ defaultMyTasks = false }: { defaultMyTasks?: boolean }) {
  const {
    tasks,
    currentEmployee,
    isChairperson,
    isDirector,
    isOperationHead,
    getVisibleTasksForCurrentUser,
    getVisibleEmployees,
    addTask,
    updateTaskStatus,
    editTaskDetails,
    respondToTask,
  } = useApp();

  const canManageArea = isChairperson || isDirector || isOperationHead;
  const [activeTab, setActiveTab] = useState<'TASKS' | 'WORKLOAD'>('TASKS');
  const [activeStatus, setActiveStatus] = useState<TaskLifecycleStatus>('Assigned');
  const [segmentFilter, setSegmentFilter] = useState<'ALL' | 'URGENT' | 'OVERDUE'>('ALL');
  const [personFilter, setPersonFilter] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');

  // Give a task modal
  const areaEmployees = getVisibleEmployees();
  const [showGiveModal, setShowGiveModal] = useState(false);
  const [assignmentMode, setAssignmentMode] = useState<'Individual' | 'Collaborative'>('Individual');
  const [giveForm, setGiveForm] = useState({
    title: '',
    assignedToId: areaEmployees[0]?.id || '',
    dueDate: '2026-11-30',
    dueTime: '',
    priority: 'High' as TaskPriority,
  });
  const [collaborativeAssigneeIds, setCollaborativeAssigneeIds] = useState<string[]>([]);

  // Edit task modal (for managers on open tasks not their own)
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editForm, setEditForm] = useState({
    title: '',
    assignedToId: '',
    dueDate: '',
    dueTime: '',
    priority: 'High' as TaskPriority,
    status: 'Assigned' as TaskLifecycleStatus,
  });

  // Reason / note prompt modal (for Decline, Ask for a new date, Send back)
  const [noteModal, setNoteModal] = useState<{
    taskId: string;
    title: string;
    action: 'Reschedule Requested' | 'Declined' | 'Send back';
  } | null>(null);
  const [noteText, setNoteText] = useState('');

  useEffect(() => {
    if (areaEmployees.length > 0 && !areaEmployees.some((e) => e.id === giveForm.assignedToId)) {
      setGiveForm((prev) => ({ ...prev, assignedToId: areaEmployees[0].id }));
    }
  }, [areaEmployees, giveForm.assignedToId]);

  // Deep-link ?taskId=TSK-xxx switches to that task's status tab
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const taskId = new URLSearchParams(window.location.search).get('taskId');
    if (taskId) {
      const match = tasks.find((t) => t.id === taskId);
      if (match) {
        setActiveTab('TASKS');
        setActiveStatus(match.status);
      }
    }
  }, [tasks]);

  // Scoped tasks from AppContext
  const scopedTasks = useMemo(() => {
    const visible = getVisibleTasksForCurrentUser();
    if (defaultMyTasks) {
      return visible.filter((t) => t.assignedToId === currentEmployee.id);
    }
    return visible;
  }, [getVisibleTasksForCurrentUser, defaultMyTasks, currentEmployee.id]);

  const isOverdue = (t: TaskItem) => t.dueDate < '2026-11-27' && t.status !== 'Approved';

  // Top plain-language summary sentence
  const summarySentence = useMemo(() => {
    const open = scopedTasks.filter((t) => t.status !== 'Approved');
    const overdueCount = open.filter(isOverdue).length;
    if (defaultMyTasks) {
      const base = `You have ${open.length} ${open.length === 1 ? 'task' : 'tasks'} to do.`;
      return overdueCount > 0
        ? `${base} ${overdueCount} ${overdueCount === 1 ? 'is' : 'are'} overdue.`
        : base;
    }
    if (isChairperson) {
      return `${scopedTasks.length} ${scopedTasks.length === 1 ? 'task' : 'tasks'} across the organization.`;
    }
    return `${scopedTasks.length} ${scopedTasks.length === 1 ? 'task' : 'tasks'} in your area.`;
  }, [scopedTasks, defaultMyTasks, isChairperson]);

  // Overload warning on Task Management (3+ open Critical or High tasks in viewer's area)
  const overloadWarning = useMemo(() => {
    if (defaultMyTasks) return null;
    const areaIds = new Set(areaEmployees.map((e) => e.id));
    const counts = new Map<string, { id: string; name: string; count: number }>();
    scopedTasks.forEach((t) => {
      if (
        t.status !== 'Approved' &&
        (t.priority === 'Critical' || t.priority === 'High') &&
        t.assignedToId &&
        areaIds.has(t.assignedToId)
      ) {
        const prev = counts.get(t.assignedToId) || { id: t.assignedToId, name: t.assignedToName, count: 0 };
        prev.count += 1;
        counts.set(t.assignedToId, prev);
      }
    });
    let top: { id: string; name: string; count: number } | null = null;
    counts.forEach((entry) => {
      if (entry.count >= 3 && (!top || entry.count > top.count)) {
        top = entry;
      }
    });
    return top as { id: string; name: string; count: number } | null;
  }, [defaultMyTasks, scopedTasks, areaEmployees]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedTasks.filter((t) => {
      if (segmentFilter === 'URGENT' && t.priority !== 'Critical' && t.priority !== 'High') return false;
      if (segmentFilter === 'OVERDUE' && !isOverdue(t)) return false;
      if (!defaultMyTasks && personFilter !== 'ALL' && t.assignedToId !== personFilter) return false;
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.assignedToName.toLowerCase().includes(q) &&
        !t.id.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [scopedTasks, segmentFilter, defaultMyTasks, personFilter, search]);

  const visibleStatusTasks = useMemo(() => {
    return filteredTasks
      .filter((t) => t.status === activeStatus)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || (a.dueTime ?? '').localeCompare(b.dueTime ?? ''));
  }, [filteredTasks, activeStatus]);

  const handleGiveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const selectedIds = assignmentMode === 'Collaborative' ? collaborativeAssigneeIds : [giveForm.assignedToId];
    const assignees = selectedIds.map((id) => areaEmployees.find((emp) => emp.id === id)).filter((employee): employee is Employee => Boolean(employee));
    if (!giveForm.title.trim() || !assignees.length || (assignmentMode === 'Collaborative' && assignees.length < 2)) return;

    const collaborationId = assignmentMode === 'Collaborative' ? `COLLAB-${Date.now()}` : undefined;
    assignees.forEach((assignee) => addTask({
      title: giveForm.title.trim(),
      description: giveForm.title.trim(),
      assignedById: currentEmployee.id,
      assignedByName: currentEmployee.name,
      assigningDirectorId: isDirector ? currentEmployee.id : undefined,
      assigningDirectorName: isDirector ? currentEmployee.name : currentEmployee.name,
      assignedToId: assignee.id,
      assignedToName: assignee.name,
      assignmentMode,
      collaborationId,
      collaborationGroupName: assignmentMode === 'Collaborative' ? giveForm.title.trim() : undefined,
      collaborationMemberIds: assignmentMode === 'Collaborative' ? assignees.map((member) => member.id) : undefined,
      department: assignee.department,
      team: assignee.team,
      project: assignmentMode === 'Collaborative' ? 'Collaborative Team Tasks' : 'Team Tasks',
      category: 'Daily',
      visibility: assignmentMode === 'Collaborative' ? 'Collaborative' : 'Team',
      priority: giveForm.priority,
      directorPriority: giveForm.priority === 'Critical' ? 'Priority 1' : giveForm.priority === 'High' ? 'Priority 2' : 'Priority 3',
      startDate: '2026-11-27',
      dueDate: giveForm.dueDate,
      dueTime: giveForm.dueTime || undefined,
      status: 'Assigned',
      progressPct: 0,
      attachments: [],
    }));

    setShowGiveModal(false);
    setAssignmentMode('Individual');
    setCollaborativeAssigneeIds([]);
    setGiveForm((prev) => ({ ...prev, title: '' }));
    setActiveTab('TASKS');
    setActiveStatus('Assigned');
    setSegmentFilter('ALL');
    setPersonFilter('ALL');
    setSearch('');
  };

  const openEditModal = (t: TaskItem) => {
    setEditingTask(t);
    setEditForm({
      title: t.title,
      assignedToId: t.assignedToId,
      dueDate: t.dueDate,
      dueTime: t.dueTime || '',
      priority: t.priority,
      status: t.status,
    });
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask || !editForm.title.trim()) return;
    editTaskDetails(editingTask.id, {
      title: editForm.title.trim(),
      assignedToId: editForm.assignedToId,
      dueDate: editForm.dueDate,
      dueTime: editForm.dueTime,
      priority: editForm.priority,
      status: editForm.status,
    });
    setEditingTask(null);
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteModal || !noteText.trim()) return;
    if (noteModal.action === 'Send back') {
      updateTaskStatus(noteModal.taskId, 'Returned', undefined, noteText.trim());
    } else {
      respondToTask(noteModal.taskId, noteModal.action, noteText.trim());
    }
    setNoteModal(null);
    setNoteText('');
  };

  const pageTitle = defaultMyTasks ? 'My Tasks' : 'Task Management';
  const tasksTabLabel = isChairperson ? "Everyone's tasks" : 'Team tasks';
  const isAdmin = currentEmployee.id === 'ADMIN-001';

  return (
    <div className="task-management-page mx-auto w-full max-w-[1440px] space-y-5">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col items-start gap-3">
          {!defaultMyTasks && (
            <Link
              href="/overview"
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm font-medium text-muted-foreground shadow-sm transition-colors hover:bg-accent hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Company Overview
            </Link>
          )}
          <div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
              {pageTitle}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{summarySentence}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && !defaultMyTasks && (
            <Link
              href="/"
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-700 hover:border-violet-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 text-sm font-semibold flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-600 focus-visible:ring-offset-2"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Admin Dashboard
            </Link>
          )}
          {canManageArea && !defaultMyTasks && (
            <button
              type="button"
              onClick={() => setShowGiveModal(true)}
              className="min-h-[44px] px-5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-semibold flex items-center gap-1.5 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <Plus className="w-4 h-4" /> Give a task
            </button>
          )}
        </div>
      </header>

      {/* Two Tabs on /tasks */}
      {!defaultMyTasks && canManageArea && (
        <div className="inline-flex bg-card p-1 rounded-xl border border-border gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('TASKS')}
            className={`min-h-[40px] px-4 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              activeTab === 'TASKS'
                ? 'bg-primary text-primary-foreground'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {tasksTabLabel}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('WORKLOAD')}
            className={`min-h-[40px] px-4 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              activeTab === 'WORKLOAD'
                ? 'bg-primary text-primary-foreground'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            Team Availability
          </button>
        </div>
      )}

      {/* TAB 1: TASKS */}
      {(defaultMyTasks || activeTab === 'TASKS') && (
        <>
          {/* Overload Warning */}
          {overloadWarning && (
            <div className="px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 text-sm flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong>{overloadWarning.name}</strong> has {overloadWarning.count} urgent tasks at once. Consider moving one.
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setPersonFilter(overloadWarning.id);
                  setSegmentFilter('URGENT');
                  const firstMatch = scopedTasks.find(
                    (t) =>
                      t.assignedToId === overloadWarning.id &&
                      t.status !== 'Approved' &&
                      (t.priority === 'Critical' || t.priority === 'High')
                  );
                  if (firstMatch) setActiveStatus(firstMatch.status);
                }}
                className="text-[#607c1e] dark:text-primary font-semibold underline hover:text-[#465d12]"
              >
                Show tasks
              </button>
            </div>
          )}

          {/* Simple Filters in One Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex bg-card border border-border rounded-xl p-1 gap-1">
              {(
                [
                  ['ALL', 'All'],
                  ['URGENT', 'Urgent'],
                  ['OVERDUE', 'Overdue'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSegmentFilter(id)}
                    className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    segmentFilter === id
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-muted'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
              {!defaultMyTasks && (
                <select
                  value={personFilter}
                  onChange={(e) => setPersonFilter(e.target.value)}
                  aria-label="Filter by person"
                  className="min-h-[42px] px-3 rounded-xl border border-border bg-background text-foreground text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="ALL">Everyone</option>
                  {areaEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name}
                    </option>
                  ))}
                </select>
              )}

              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search tasks..."
                  className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>
          </div>

          {/* Five Single-Select Status Buttons */}
          <div className="flex flex-wrap gap-2.5" role="tablist" aria-label="Task status">
            {STATUS_TABS.map((tab) => {
              const count = filteredTasks.filter((t) => t.status === tab.id).length;
              const isActive = activeStatus === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveStatus(tab.id)}
                  className={`min-h-[44px] px-4 rounded-xl border text-sm font-semibold flex items-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    isActive
                      ? tab.activeCls
                      : 'bg-card border-border text-muted-foreground hover:border-primary/40'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${tab.dot}`} />
                  <span>{tab.label}</span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Task Cards Grid (1 per row on phones, sorted by due date) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleStatusTasks.length === 0 ? (
              <div className="col-span-full py-12 text-center rounded-2xl bg-card border border-dashed border-border text-sm text-muted-foreground">
                No tasks in <strong>{STATUS_TABS.find((s) => s.id === activeStatus)?.label}</strong>.
              </div>
            ) : (
              visibleStatusTasks.map((t, index) => {
                const statusMeta = STATUS_TABS.find((s) => s.id === t.status) || STATUS_TABS[0];
                const overdue = isOverdue(t);
                const isAssignee = t.assignedToId === currentEmployee.id;
                const isManagerNotSelf = canManageArea && !isAssignee;
                const isOpen = t.status !== 'Approved';
                const isLastTask = index === visibleStatusTasks.length - 1;
                const lastTaskAlignment = isLastTask
                  ? [
                      visibleStatusTasks.length % 2 === 1 ? 'md:col-start-2' : '',
                      visibleStatusTasks.length % 3 === 1 ? 'lg:col-start-2' : 'lg:col-start-auto',
                    ].filter(Boolean).join(' ')
                  : '';

                return (
                  <article
                    key={t.id}
                    className={`rounded-2xl bg-card text-card-foreground border border-border border-l-[5px] ${statusMeta.stripeCls} p-4 shadow-sm flex flex-col justify-between gap-3.5 ${lastTaskAlignment}`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-slate-500">{t.id}</span>
                        <span
                          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${PRIORITY_BADGE[t.priority]}`}
                        >
                          {t.priority}
                        </span>
                      </div>

                      <h3 className="text-base font-semibold text-foreground leading-snug">
                        {t.title}
                      </h3>

                      <div className="text-sm text-muted-foreground space-y-1">
                        <p>
                          Assigned to: <strong>{t.assignedToName || 'Unassigned'}</strong>
                        </p>
                        {t.assignmentMode === 'Collaborative' && (
                          <p className="font-semibold text-[#607c1e] dark:text-primary">Collaborative group task</p>
                        )}
                        <p className="text-slate-500 dark:text-slate-400">From {t.assignedByName}</p>
                      </div>

                      <p className={`text-xs ${overdue ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-500 dark:text-slate-400'}`}>
                        {overdue ? `Overdue · ${formatDueShort(t.dueDate)}` : `Due ${formatDueShort(t.dueDate)}`}
                        {t.dueTime && ` · ${formatDueTime(t.dueTime)}`}
                      </p>
                    </div>

                    {/* Plain-word action buttons directly on the card */}
                    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2">
                      {t.status === 'Assigned' && isAssignee && (
                        <>
                          <button
                            type="button"
                            onClick={() => respondToTask(t.id, 'Accepted')}
                            className="min-h-[38px] px-3 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            Accept and start
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setNoteText('');
                              setNoteModal({ taskId: t.id, title: t.title, action: 'Reschedule Requested' });
                            }}
                            className="min-h-[38px] px-3 rounded-xl border border-border text-xs font-semibold text-foreground hover:border-primary/60"
                          >
                            Ask for a new date
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setNoteText('');
                              setNoteModal({ taskId: t.id, title: t.title, action: 'Declined' });
                            }}
                            className="min-h-[38px] px-3 rounded-xl border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          >
                            Decline
                          </button>
                        </>
                      )}

                      {t.status === 'In Progress' && isAssignee && (
                        <button
                          type="button"
                          onClick={() => updateTaskStatus(t.id, 'Submitted', 100)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          Submit for review
                        </button>
                      )}

                      {t.status === 'Submitted' && isManagerNotSelf && (
                        <>
                          <button
                            type="button"
                            onClick={() => updateTaskStatus(t.id, 'Approved', 100)}
                            className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setNoteText('');
                              setNoteModal({ taskId: t.id, title: t.title, action: 'Send back' });
                            }}
                            className="min-h-[38px] px-3.5 rounded-xl border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          >
                            Send back
                          </button>
                        </>
                      )}

                      {t.status === 'Returned' && isAssignee && (
                        <button
                          type="button"
                          onClick={() => updateTaskStatus(t.id, 'In Progress')}
                          className="min-h-[38px] px-3.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          Start again
                        </button>
                      )}

                      {isManagerNotSelf && isOpen && (
                        <button
                          type="button"
                          onClick={() => openEditModal(t)}
                          className="min-h-[38px] px-3 rounded-xl border border-border text-xs font-semibold text-foreground hover:border-primary/60 ml-auto"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </>
      )}

      {/* TAB 2: WHO IS FREE */}
      {!defaultMyTasks && canManageArea && activeTab === 'WORKLOAD' && (
        <TeamWorkloadView
          onGiveTaskToEmployee={(emp: Employee) => {
            setGiveForm((prev) => ({ ...prev, assignedToId: emp.id }));
            setShowGiveModal(true);
          }}
        />
      )}

      {/* GIVE A TASK MODAL */}
      {showGiveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Give a task</h2>
              <button
                type="button"
                onClick={() => setShowGiveModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleGiveSubmit} className="space-y-4 text-sm">
              <div>
                <label className="font-semibold block mb-1.5">What</label>
                <input
                  required
                  value={giveForm.title}
                  onChange={(e) => setGiveForm({ ...giveForm, title: e.target.value })}
                  placeholder="Describe the task..."
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1.5">Assignment type</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['Individual', 'Collaborative'] as const).map((mode) => (
                    <button key={mode} type="button" onClick={() => setAssignmentMode(mode)} className={`min-h-[42px] rounded-xl border text-xs font-semibold ${assignmentMode === mode ? 'border-primary bg-primary/10 text-foreground' : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'}`}>
                      {mode === 'Individual' ? 'One employee' : 'Collaborative group'}
                    </button>
                  ))}
                </div>
              </div>

              {assignmentMode === 'Individual' ? (
                <div>
                  <label className="font-semibold block mb-1.5">Employee</label>
                  <select value={giveForm.assignedToId} onChange={(e) => setGiveForm({ ...giveForm, assignedToId: e.target.value })} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-primary">
                    {areaEmployees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name} ({emp.department})</option>)}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="font-semibold block mb-1.5">Employees <span className="text-xs font-normal text-slate-500">(select at least two)</span></label>
                  <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800">
                    {areaEmployees.map((emp) => <label key={emp.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-muted"><input type="checkbox" checked={collaborativeAssigneeIds.includes(emp.id)} onChange={(event) => setCollaborativeAssigneeIds((current) => event.target.checked ? [...current, emp.id] : current.filter((id) => id !== emp.id))} className="accent-primary" /><span>{emp.name} <span className="text-muted-foreground">({emp.department})</span></span></label>)}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1.5">Due date</label>
                  <input
                    type="date"
                    required
                    value={giveForm.dueDate}
                    onChange={(e) => setGiveForm({ ...giveForm, dueDate: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1.5">Due time</label>
                  <input
                    type="time"
                    value={giveForm.dueTime}
                    onChange={(e) => setGiveForm({ ...giveForm, dueTime: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-600"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1.5">Priority</label>
                <select
                  value={giveForm.priority}
                  onChange={(e) => setGiveForm({ ...giveForm, priority: e.target.value as TaskPriority })}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-600"
                >
                  <option value="Critical">Critical</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowGiveModal(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-semibold"
                >
                  Give task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT TASK MODAL */}
      {editingTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Edit {editingTask.id}</h2>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleEditSubmit} className="space-y-4 text-sm">
              <div>
                <label className="font-semibold block mb-1.5">What</label>
                <input
                  required
                  value={editForm.title}
                  onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1.5">Who</label>
                <select
                  value={editForm.assignedToId}
                  onChange={(e) => setEditForm({ ...editForm, assignedToId: e.target.value })}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  {areaEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.department})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1.5">Due date</label>
                  <input
                    type="date"
                    required
                    value={editForm.dueDate}
                    onChange={(e) => setEditForm({ ...editForm, dueDate: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1.5">Due time</label>
                  <input
                    type="time"
                    value={editForm.dueTime}
                    onChange={(e) => setEditForm({ ...editForm, dueTime: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-600"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1.5">Priority</label>
                <select
                  value={editForm.priority}
                  onChange={(e) => setEditForm({ ...editForm, priority: e.target.value as TaskPriority })}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-600"
                >
                  <option value="Critical">Critical</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>

              <div>
                <label className="font-semibold block mb-1.5">Status</label>
                <select
                  value={editForm.status}
                  onChange={(e) => setEditForm({ ...editForm, status: e.target.value as TaskLifecycleStatus })}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  {STATUS_TABS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-semibold"
                >
                  Save changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REASON / NOTE MODAL (required for Decline, Ask for a new date, Send back) */}
      {noteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {noteModal.action === 'Send back'
                ? 'Send task back'
                : noteModal.action === 'Declined'
                ? 'Decline task'
                : 'Ask for a new date'}
            </h2>
            <p className="text-xs text-slate-500 mt-1">{noteModal.title}</p>
            <form onSubmit={handleNoteSubmit} className="mt-4 space-y-4 text-sm">
              <div>
                <label className="font-semibold block mb-1.5">
                  {noteModal.action === 'Send back' ? 'Note (required)' : 'Reason (required)'}
                </label>
                <textarea
                  required
                  rows={3}
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Write a short explanation..."
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNoteModal(null)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-semibold"
                >
                  Confirm
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
