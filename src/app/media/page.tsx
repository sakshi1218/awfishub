'use client';

import React, { Suspense, useState } from 'react';
import './accounts-workspaces.css';
import { Radio, BarChart2, Film, CheckCircle2, Clock, LayoutDashboard, Target, CalendarDays, Users, Megaphone, ChevronRight, ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useApp } from '@/context/AppContext';
import { PodcastEpisode, ReelItem } from '@/types';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import MediaManagementSections, { type MediaTab } from '@/components/media/MediaManagementSections';
import MetaAdsCampaigns from '@/components/media/MetaAdsCampaigns';
import SocialMediaInsights from '@/components/media/SocialMediaInsights';

const REEL_STAGES: ReelItem['stage'][] = ['Assigned', 'Editing', 'Review', 'Approved', 'Posted'];
export default function MediaPage() {
  const {
    socialMetrics,
    podcasts,
    reels,
    campaigns,
    events,
    employees,
    currentEmployee,
    tasks,
    updatePodcastStage,
    updateReelStage,
  } = useApp();
  const [tab, setTab] = useState<MediaTab>('SOCIAL');
  const [selectedTeamMemberId, setSelectedTeamMemberId] = useState<string | null>(null);
  const tabButtonClass = (active: boolean) => `shrink-0 px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${active ? 'bg-primary/15 border-primary/30 text-primary shadow-sm' : 'bg-transparent border-transparent text-muted-foreground hover:bg-muted/70 hover:border-border'}`;

  return (
    <div className="media-workspace space-y-12 text-slate-700 dark:text-slate-200">
      <PageHeader
        title="Media Department Workspace"
        subtitle="Social media engagement analytics, MindLyft Leaders podcast guest pipeline, and reel editing Kanban."
        icon={Radio}
        actions={(
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:border-violet-300 hover:bg-violet-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-violet-800 dark:hover:bg-violet-950/30"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Home
          </Link>
        )}
      />

      <div className="relative">
        <nav aria-label="Media workspace sections" className="max-w-full overflow-x-auto rounded-2xl border border-border bg-card/90 p-1.5 pr-9 sm:pr-1.5">
        <div className="flex w-max items-center gap-1.5 py-0.5 text-xs">
          <button onClick={() => setTab('OVERVIEW')} className={tabButtonClass(tab === 'OVERVIEW')}>
            <LayoutDashboard className="w-3.5 h-3.5" /> Executive Overview
          </button>
          <button onClick={() => setTab('TEAM')} className={tabButtonClass(tab === 'TEAM')}>
            <Users className="w-3.5 h-3.5" /> Media Team
          </button>
          <button onClick={() => setTab('SOCIAL')} className={tabButtonClass(tab === 'SOCIAL')}>
            <BarChart2 className="w-3.5 h-3.5" /> Social Media
          </button>
          <button onClick={() => setTab('REELS')} className={tabButtonClass(tab === 'REELS')}>
            <Film className="w-3.5 h-3.5" /> Reels
          </button>
          <button onClick={() => setTab('META_ADS')} className={tabButtonClass(tab === 'META_ADS')}>
            <Megaphone className="w-3.5 h-3.5" /> Meta Ads
          </button>
          <button onClick={() => setTab('STRATEGIES')} className={tabButtonClass(tab === 'STRATEGIES')}>
            <Target className="w-3.5 h-3.5" /> Strategies
          </button>
          <button onClick={() => setTab('SCHEDULE')} className={tabButtonClass(tab === 'SCHEDULE')}>
            <CalendarDays className="w-3.5 h-3.5" /> Schedule
          </button>
        </div>
        </nav>
        <span aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-sm sm:hidden"><ChevronRight className="h-4 w-4" /></span>
      </div>

      {tab === 'SOCIAL' && (
        <Suspense fallback={null}>
          <SocialMediaInsights posts={socialMetrics} />
        </Suspense>
      )}

      {tab === 'PODCAST' && (
        <div className="space-y-4">
          {podcasts.map((pod) => (
            <div key={pod.id} className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap justify-between items-start gap-3">
                <div>
                  <span className="font-mono text-[10px] font-bold text-muted-foreground">{pod.id} • Recording: {pod.recordingDate}</span>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">{pod.topic}</h3>
                  <p className="text-xs text-slate-500">
                    Guest: <b>{pod.guestName}</b> ({pod.guestContact}) • Presenter: {pod.presenter}
                  </p>
                </div>
                <select
                  value={pod.stage}
                  onChange={(e) => updatePodcastStage(pod.id, e.target.value as PodcastEpisode['stage'])}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold"
                >
                  <option value="Upcoming">Upcoming</option>
                  <option value="Ongoing">Ongoing</option>
                  <option value="Done">Done</option>
                </select>
              </div>

              {/* 6-step guest timeline */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                {pod.guestTimeline.map((step) => (
                  <div key={step.step} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-[11px]">
                    <div className="flex items-center gap-1 font-bold text-slate-800 dark:text-slate-200">
                      {step.done ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                      <span className="truncate">{step.step}</span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-0.5">{step.date}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'REELS' && (
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {REEL_STAGES.map((stage) => {
            const items = reels.filter((r) => r.stage === stage);
            return (
              <div key={stage} className="p-6 rounded-2xl bg-muted/70 dark:bg-card/75 border border-border min-h-[340px] space-y-3">
                <div className="flex justify-between items-center px-1">
                  <span className="text-sm font-bold text-foreground">{stage}</span>
                  <StatusBadge label={String(items.length)} />
                </div>
                {items.map((r) => (
                  <div key={r.id} className="p-4 rounded-xl bg-card border border-border space-y-2.5 text-sm">
                    <p className="font-semibold leading-5 text-foreground">{r.title}</p>
                    <p className="text-xs leading-5 text-muted-foreground">Editor: {r.editorName} • {r.submissionDate}</p>
                    <p className="text-xs leading-5 text-slate-600 italic dark:text-slate-400">{r.reviewComments}</p>
                    <select
                      value={r.stage}
                      onChange={(e) => updateReelStage(r.id, e.target.value as ReelItem['stage'])}
                      className="w-full rounded-lg border border-border bg-background p-2 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {REEL_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      <div className={tab === 'META_ADS' ? '' : 'hidden'}>
        <MetaAdsCampaigns
          employees={employees}
          projects={campaigns.map((campaign) => campaign.title)}
        />
      </div>

      {tab === 'TEAM' && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div><h2 className="text-base font-black text-slate-900 dark:text-white">Media Team Details</h2><p className="mt-1 text-xs text-slate-500">People responsible for social media, content, podcasts and campaign delivery.</p></div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {employees.filter((employee) => employee.department === 'Media' || employee.team.toLowerCase().includes('media')).map((employee) => (
              <button type="button" key={employee.id} onClick={() => setSelectedTeamMemberId(employee.id)} className="rounded-xl border border-slate-200 p-4 text-left transition-colors hover:border-primary/40 hover:bg-muted/40 dark:border-slate-800">
                <div className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-bold text-slate-900 dark:text-white">{employee.name}</h3><p className="mt-1 text-[11px] text-slate-500">{employee.email}</p></div><span className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{employee.employmentStatus}</span></div>
                <div className="mt-4 space-y-2 text-xs"><p><span className="text-slate-400">Role:</span> <span className="font-semibold">{employee.designation}</span></p><p><span className="text-slate-400">Team:</span> <span className="font-semibold">{employee.team || 'Media'}</span></p><p><span className="text-slate-400">Manager:</span> <span className="font-semibold">{employee.reportingManagerName || 'Not assigned'}</span></p></div>
              </button>
            ))}
          </div>
        </section>
      )}

      {selectedTeamMemberId && (() => {
        const member = employees.find((employee) => employee.id === selectedTeamMemberId);
        const memberTasks = tasks.filter((task) => task.assignedToId === selectedTeamMemberId || task.assignedToId === member?.permanentId);
        if (!member) return null;
        return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={() => setSelectedTeamMemberId(null)}><div className="max-h-[80vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 dark:bg-slate-900" onMouseDown={(event) => event.stopPropagation()}><div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Media team member</p><h2 className="mt-1 text-lg font-black text-slate-900 dark:text-white">{member.name}</h2><p className="text-xs text-slate-500">{member.designation} · {member.email}</p></div><button type="button" onClick={() => setSelectedTeamMemberId(null)} className="rounded-lg px-3 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">Close</button></div><div className="mt-5"><h3 className="text-sm font-bold text-slate-900 dark:text-white">Current tasks</h3>{memberTasks.length ? <div className="mt-3 space-y-2">{memberTasks.map((task) => <div key={task.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><div className="flex justify-between gap-3"><p className="text-xs font-bold text-slate-900 dark:text-white">{task.title}</p><span className="text-[10px] font-semibold text-slate-500">{task.status}</span></div><p className="mt-1 text-[11px] text-slate-500">Priority: {task.priority} · Due: {task.dueDate || 'Not specified'} · Progress: {task.progressPct ?? 0}%</p></div>)}</div> : <div className="mt-3 rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-500 dark:bg-slate-800/60">No tasks are assigned to this team member.</div>}</div></div></div>;
      })()}

      <MediaManagementSections
        activeTab={tab}
        campaigns={campaigns}
        socialMetrics={socialMetrics}
        podcasts={podcasts}
        reels={reels}
        events={events}
        employees={employees}
        currentEmployee={currentEmployee}
        onNavigate={(next) => { setTab(next); window.scrollTo({ top: 0 }); }}
      />
    </div>
  );
}

