'use client';

import React, { useMemo, useState } from 'react';
import './accounts-workspaces.css';
import { Radio, BarChart2, Film, CheckCircle2, Clock, LayoutDashboard, Target, CalendarDays, Users, Eye, Heart, MessageCircle, Share2, Trophy, Megaphone, ChevronRight, ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { useApp } from '@/context/AppContext';
import { PodcastEpisode, ReelItem } from '@/types';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import MediaManagementSections, { type MediaTab } from '@/components/media/MediaManagementSections';
import MetaAdsCampaigns from '@/components/media/MetaAdsCampaigns';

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
  const socialByPlatform = useMemo(() => Array.from(socialMetrics.reduce((groups, metric) => {
    const current = groups.get(metric.platform) || { platform: metric.platform, posts: 0, reach: 0, views: 0, likes: 0, comments: 0, shares: 0 };
    current.posts += 1;
    current.reach += metric.reach;
    current.views += metric.views;
    current.likes += metric.likes;
    current.comments += metric.comments;
    current.shares += metric.shares;
    groups.set(metric.platform, current);
    return groups;
  }, new Map<string, { platform: string; posts: number; reach: number; views: number; likes: number; comments: number; shares: number }>()).values()), [socialMetrics]);
  const socialTotals = useMemo(() => socialMetrics.reduce((totals, metric) => ({
    reach: totals.reach + metric.reach,
    views: totals.views + metric.views,
    engagement: totals.engagement + metric.likes + metric.comments + metric.shares,
  }), { reach: 0, views: 0, engagement: 0 }), [socialMetrics]);
  const topPost = socialMetrics.reduce<typeof socialMetrics[number] | null>((best, metric) => !best || metric.reach > best.reach ? metric : best, null);
  const platformMarkClass: Record<string, string> = {
    Instagram: 'bg-accent-soft text-accent',
    LinkedIn: 'bg-info/15 text-info',
    YouTube: 'bg-danger/15 text-danger',
    X: 'bg-surface-2 text-text',
  };
  const tabButtonClass = (active: boolean) => `shrink-0 px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${active ? 'bg-primary/15 border-primary/30 text-primary shadow-sm' : 'bg-transparent border-transparent text-muted hover:bg-surface-2/70 hover:border-border'}`;

  return (
    <div className="media-workspace space-y-6 text-text">
      <PageHeader
        title="Media Department Workspace"
        subtitle="Social media engagement analytics, MindLyft Leaders podcast guest pipeline, and reel editing Kanban."
        icon={Radio}
        actions={(
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition border-border bg-surface text-text hover:border-accent/30 hover:bg-accent-soft"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Home
          </Link>
        )}
      />

      <div className="relative">
        <nav aria-label="Media workspace sections" className="max-w-full overflow-x-auto rounded-2xl border border-border bg-card/90 p-1.5 pr-9 shadow-sm sm:pr-1.5">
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
        <span aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full border border-border bg-card text-muted shadow-sm sm:hidden"><ChevronRight className="h-4 w-4" /></span>
      </div>

      {tab === 'SOCIAL' && (
        <div className="space-y-5">
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-3" aria-label="Social media totals">
            {[
              { label: 'Total reach', value: socialTotals.reach, icon: Eye },
              { label: 'Total views', value: socialTotals.views, icon: BarChart2 },
              { label: 'Engagement actions', value: socialTotals.engagement, icon: Heart },
            ].map(({ label, value, icon: Icon }) => (
              <div key={label} className="rounded-2xl border p-4 border-border bg-surface">
                <div className="flex items-center justify-between text-sm text-muted"><span>{label}</span><Icon className="h-4 w-4" aria-hidden="true" /></div>
                <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight text-text">{value.toLocaleString('en-IN')}</p>
                <p className="mt-1 text-[13px] text-muted">Across {socialMetrics.length} published posts</p>
              </div>
            ))}
          </section>

          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3" aria-label="Platform performance">
            {socialByPlatform.map((platform) => (
              <article key={platform.platform} className="rounded-2xl border p-4 transition-colors border-border bg-surface hover:border-border">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-semibold ${platformMarkClass[platform.platform] || 'bg-surface-2 text-text'}`} aria-hidden="true">{platform.platform === 'YouTube' ? '▶' : platform.platform.slice(0, 1)}</span>
                    <div className="min-w-0"><h3 className="truncate text-sm font-semibold text-text">{platform.platform}</h3><p className="text-xs text-muted">{platform.posts} {platform.posts === 1 ? 'post' : 'posts'}</p></div>
                  </div>
                  {topPost && topPost.platform === platform.platform && <span className="flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium bg-warning/15 text-warning"><Trophy className="h-3 w-3" /> Top reach</span>}
                </div>
                <div className="mt-4 grid grid-cols-2 gap-y-3 border-t pt-3 border-border">
                  <div><p className="text-xs text-muted">Reach</p><p className="mt-0.5 text-sm font-semibold tabular-nums text-text">{platform.reach.toLocaleString('en-IN')}</p></div>
                  <div><p className="text-xs text-muted">Views</p><p className="mt-0.5 text-sm font-semibold tabular-nums text-text">{platform.views.toLocaleString('en-IN')}</p></div>
                  <div className="col-span-2"><p className="text-xs text-muted">Engagement</p><p className="mt-0.5 text-sm font-semibold tabular-nums text-text">{(platform.likes + platform.comments + platform.shares).toLocaleString('en-IN')}</p></div>
                </div>
              </article>
            ))}
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-[1.15fr_0.85fr] gap-4">
            <section className="rounded-2xl border p-5 border-border bg-surface">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h2 className="text-base font-semibold text-text">Post performance</h2><p className="mt-1 text-xs text-muted">Published content ranked by reach</p></div><span className="text-xs text-muted">{socialMetrics.length} posts</span></div>
              <div className="h-64 min-h-[240px]">
                {socialMetrics.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={[...socialMetrics].sort((a, b) => b.reach - a.reach)} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" opacity={0.12} />
                  <XAxis dataKey="platform" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12 }} axisLine={false} tickLine={false} width={48} tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
                  <Tooltip formatter={(value) => Number(value).toLocaleString('en-IN')} cursor={{ fill: 'rgb(var(--muted-rgb) / 0.08)' }} />
                  <Bar dataKey="reach" name="Reach" fill="var(--chart-1)" radius={[5, 5, 0, 0]} maxBarSize={40} />
                  <Bar dataKey="views" name="Views" fill="var(--chart-2)" radius={[5, 5, 0, 0]} maxBarSize={40} />
                </BarChart></ResponsiveContainer> : <p className="grid h-full place-items-center text-sm text-muted">No social media metrics available</p>}
              </div>
              {socialMetrics.length > 0 && <div className="mt-3 flex gap-4 text-xs text-muted"><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-primary" />Reach</span><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-muted" />Views</span></div>}
            </section>

            <section className="rounded-2xl border p-5 border-border bg-surface">
              <div className="mb-4"><h2 className="text-base font-semibold text-text">Published content</h2><p className="mt-1 text-xs text-muted">Post details and engagement actions</p></div>
              <div className="divide-y divide-border">
                {[...socialMetrics].sort((a, b) => b.reach - a.reach).map((post, index) => (
                  <article key={post.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start gap-3">
                      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xs font-semibold ${platformMarkClass[post.platform] || 'bg-surface-2 text-text'}`} aria-hidden="true">{post.platform === 'YouTube' ? '▶' : post.platform.slice(0, 1)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-xs font-medium text-text">{post.platform}</span><span className="text-xs text-muted">{post.contentType}</span>{index === 0 && <span className="rounded-md px-1.5 py-0.5 text-[11px] font-medium bg-warning/15 text-warning">Top reach</span>}</div>
                        <h3 className="mt-1 text-sm font-medium leading-5 text-text">{post.title}</h3>
                        <p className="mt-1 text-xs text-muted">{new Date(`${post.publishDate}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                          <span className="flex items-center gap-1"><Eye className="h-3 w-3" />{post.reach.toLocaleString('en-IN')} reach</span>
                          <span className="flex items-center gap-1"><Heart className="h-3 w-3" />{post.likes.toLocaleString('en-IN')}</span>
                          <span className="flex items-center gap-1"><MessageCircle className="h-3 w-3" />{post.comments.toLocaleString('en-IN')}</span>
                          <span className="flex items-center gap-1"><Share2 className="h-3 w-3" />{post.shares.toLocaleString('en-IN')}</span>
                        </div>
                      </div>
                    </div>
                  </article>
                ))}
                {!socialMetrics.length && <p className="py-8 text-center text-sm text-muted">No published content available</p>}
              </div>
            </section>
          </div>
        </div>
      )}

      {tab === 'PODCAST' && (
        <div className="space-y-4">
          {podcasts.map((pod) => (
            <div key={pod.id} className="p-5 rounded-2xl bg-surface border border-border shadow-sm space-y-4">
              <div className="flex flex-wrap justify-between items-start gap-3">
                <div>
                  <span className="font-mono text-[10px] font-bold text-danger">{pod.id} • Recording: {pod.recordingDate}</span>
                  <h3 className="text-base font-bold text-text mt-0.5">{pod.topic}</h3>
                  <p className="text-xs text-muted">
                    Guest: <b>{pod.guestName}</b> ({pod.guestContact}) • Presenter: {pod.presenter}
                  </p>
                </div>
                <select
                  value={pod.stage}
                  onChange={(e) => updatePodcastStage(pod.id, e.target.value as PodcastEpisode['stage'])}
                  className="px-3 py-1.5 rounded-xl border border-border bg-surface-2 text-xs font-bold"
                >
                  <option value="Upcoming">Upcoming</option>
                  <option value="Ongoing">Ongoing</option>
                  <option value="Done">Done</option>
                </select>
              </div>

              {/* 6-step guest timeline */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-2 border-t border-border">
                {pod.guestTimeline.map((step) => (
                  <div key={step.step} className="p-2.5 rounded-xl bg-surface-2/50 text-[11px]">
                    <div className="flex items-center gap-1 font-bold text-text">
                      {step.done ? <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" /> : <Clock className="w-3.5 h-3.5 text-warning shrink-0" />}
                      <span className="truncate">{step.step}</span>
                    </div>
                    <p className="text-[10px] text-muted mt-0.5">{step.date}</p>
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
              <div key={stage} className="p-3 rounded-2xl bg-surface-2/70 dark:bg-card/75 border border-border min-h-[340px] space-y-3">
                <div className="flex justify-between items-center px-1">
                  <span className="text-sm font-bold text-foreground">{stage}</span>
                  <StatusBadge label={String(items.length)} />
                </div>
                {items.map((r) => (
                  <div key={r.id} className="p-4 rounded-xl bg-card border border-border shadow-sm space-y-2.5 text-sm">
                    <p className="font-semibold leading-5 text-foreground">{r.title}</p>
                    <p className="text-xs leading-5 text-muted">Editor: {r.editorName} • {r.submissionDate}</p>
                    <p className="text-xs leading-5 italic text-muted">{r.reviewComments}</p>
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
        <section className="space-y-4 rounded-2xl border p-5 shadow-sm border-border bg-surface">
          <div><h2 className="text-base font-black text-text">Media Team Details</h2><p className="mt-1 text-xs text-muted">People responsible for social media, content, podcasts and campaign delivery.</p></div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {employees.filter((employee) => employee.department === 'Media' || employee.team.toLowerCase().includes('media')).map((employee) => (
              <button type="button" key={employee.id} onClick={() => setSelectedTeamMemberId(employee.id)} className="rounded-xl border p-4 text-left transition border-border hover:border-danger/30 hover:bg-danger/15">
                <div className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-bold text-text">{employee.name}</h3><p className="mt-1 text-[11px] text-muted">{employee.email}</p></div><span className="rounded-full px-2 py-1 text-[10px] font-bold bg-success/15 text-success">{employee.employmentStatus}</span></div>
                <div className="mt-4 space-y-2 text-xs"><p><span className="text-muted">Role:</span> <span className="font-semibold">{employee.designation}</span></p><p><span className="text-muted">Team:</span> <span className="font-semibold">{employee.team || 'Media'}</span></p><p><span className="text-muted">Manager:</span> <span className="font-semibold">{employee.reportingManagerName || 'Not assigned'}</span></p></div>
              </button>
            ))}
          </div>
        </section>
      )}

      {selectedTeamMemberId && (() => {
        const member = employees.find((employee) => employee.id === selectedTeamMemberId);
        const memberTasks = tasks.filter((task) => task.assignedToId === selectedTeamMemberId || task.assignedToId === member?.permanentId);
        if (!member) return null;
        return <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/50 p-4" onMouseDown={() => setSelectedTeamMemberId(null)}><div className="max-h-[80vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-5 shadow-2xl bg-surface" onMouseDown={(event) => event.stopPropagation()}><div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-bold uppercase tracking-wide text-danger">Media team member</p><h2 className="mt-1 text-lg font-black text-text">{member.name}</h2><p className="text-xs text-muted">{member.designation} · {member.email}</p></div><button type="button" onClick={() => setSelectedTeamMemberId(null)} className="rounded-lg px-3 py-1.5 text-xs font-bold text-muted hover:bg-surface-2">Close</button></div><div className="mt-5"><h3 className="text-sm font-bold text-text">Current tasks</h3>{memberTasks.length ? <div className="mt-3 space-y-2">{memberTasks.map((task) => <div key={task.id} className="rounded-xl border p-3 border-border"><div className="flex justify-between gap-3"><p className="text-xs font-bold text-text">{task.title}</p><span className="text-[10px] font-semibold text-muted">{task.status}</span></div><p className="mt-1 text-[11px] text-muted">Priority: {task.priority} · Due: {task.dueDate || 'Not specified'} · Progress: {task.progressPct ?? 0}%</p></div>)}</div> : <div className="mt-3 rounded-xl p-6 text-center text-xs text-muted bg-surface-2/60">No tasks are assigned to this team member.</div>}</div></div></div>;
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
      />
    </div>
  );
}

