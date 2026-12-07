'use client';

import React from 'react';
import Link from 'next/link';
import {
  Building2,
  AlertTriangle,
  FileSpreadsheet,
  Megaphone,
  Clock,
  CheckCircle2,
  ArrowUpRight,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PERMANENT_DEPARTMENTS } from '@/data/constants/departments';
import { DashboardMetricCard } from '@/components/shared/DashboardMetricCard';
import { StatusBadge } from '@/components/shared/StatusBadge';

export default function OperationHeadDashboard() {
  const { currentEmployee, tasks, dailyReports, campaigns, followUps } = useApp();

  const overdueTasks = tasks.filter((t) => t.dueDate < '2026-11-25' && t.status !== 'Approved');
  const pendingFollowUps = followUps.filter((f) => f.status !== 'Completed');

  return (
    <div className="space-y-6">
      <div className="rounded-2xl p-6 bg-gradient-to-r from-accent/10 via-success/10 to-bg text-text border border-success/30 shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-success/20 text-success border border-success/30">
            Operation Head • 8-Department Orchestration
          </span>
          <h1 className="text-2xl font-black mt-1.5">{currentEmployee.name}</h1>
          <p className="text-xs text-success mt-1">
            Cross-department operational progress, overdue activity tracking, daily/weekly reports, and follow-up compliance.
          </p>
        </div>
        <Link href="/events" className="px-3.5 py-2 rounded-xl bg-accent hover:bg-success/90 text-xs font-bold flex items-center gap-1.5 w-fit">
          Event Coordination <ArrowUpRight className="w-4 h-4" />
        </Link>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <DashboardMetricCard label="8 Departments" value={8} subtext="All operational units active" icon={Building2} tone="indigo" />
        <DashboardMetricCard label="Overdue Activities" value={overdueTasks.length} subtext="Requires escalation" icon={AlertTriangle} tone="rose" />
        <DashboardMetricCard label="Daily Reports" value={dailyReports.length} subtext="Submitted today" icon={FileSpreadsheet} tone="emerald" />
        <DashboardMetricCard label="Pending Follow-ups" value={pendingFollowUps.length} subtext="Active reminders" icon={Clock} tone="amber" />
      </div>

      {/* 8 Department Overview */}
      <div className="p-5 rounded-2xl bg-surface border border-border shadow-sm">
        <h2 className="text-sm font-bold text-text mb-3">Eight-Department Operational Overview</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {PERMANENT_DEPARTMENTS.map((d) => {
            const deptTasks = tasks.filter((t) => t.department === d.name);
            return (
              <div key={d.id} className="p-3.5 rounded-xl bg-surface-2/50 border border-border">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-text">{d.name}</span>
                  <StatusBadge label={`${d.kpiRate}%`} variant="success" />
                </div>
                <p className="text-[11px] text-muted mt-1">Lead: {d.leadName}</p>
                <p className="text-[10px] text-muted mt-1">{deptTasks.length} Active Tasks</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Campaign Tracking & Pending Follow-ups */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-2xl bg-surface border border-border shadow-sm space-y-3">
          <h3 className="text-sm font-bold text-text flex items-center gap-1.5">
            <Megaphone className="w-4 h-4 text-warning" /> Campaign Tracking
          </h3>
          {campaigns.map((c) => (
            <div key={c.id} className="p-3 rounded-xl bg-surface-2/40 border border-border text-xs">
              <div className="flex justify-between">
                <span className="font-bold text-text">{c.title}</span>
                <StatusBadge label={c.status} variant="info" />
              </div>
              <p className="text-[11px] text-muted mt-1">
                Departments: {c.participatingDepartments.join(', ')}
              </p>
            </div>
          ))}
        </div>

        <div className="p-5 rounded-2xl bg-surface border border-border shadow-sm space-y-3">
          <h3 className="text-sm font-bold text-text flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-success" /> Pending Follow-ups & Alerts
          </h3>
          {pendingFollowUps.map((f) => (
            <div key={f.id} className="p-3 rounded-xl bg-surface-2/40 border border-border text-xs flex justify-between items-start gap-2">
              <div>
                <p className="font-bold text-text">{f.description}</p>
                <p className="text-[11px] text-muted">{f.ownerName} ({f.department}) • {f.date}</p>
              </div>
              <StatusBadge label={f.status} variant={f.status === 'Escalated' ? 'danger' : 'warning'} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
