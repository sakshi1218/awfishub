'use client';

import React, { useMemo, useState } from 'react';
import { CountUp, trackSpotlight } from '@/components/ui/KpiCard';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useReducedMotion } from 'framer-motion';
import { BarChart2, ChevronLeft, ChevronRight, Eye, Heart, MessageCircle, Share2, Trophy, X as XIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { SocialMediaMetric } from '@/types';

type Platform = SocialMediaMetric['platform'];
type Period = { kind: 'all' } | { kind: 'month'; year: number; month: number } | { kind: 'year'; year: number };

const PLATFORMS: Platform[] = ['Instagram', 'LinkedIn', 'YouTube', 'X'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MAX_CHART_POSTS = 12;
// Compact axis labels when many bars share the chart; the tooltip still shows the full name.
const SHORT_PLATFORM: Record<Platform, string> = { Instagram: 'IG', LinkedIn: 'LI', YouTube: 'YT', X: 'X' };

const platformMarkClass: Record<Platform, string> = {
  Instagram: 'bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-950/40 dark:text-fuchsia-300',
  LinkedIn: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  YouTube: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
  X: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
};
const platformMark = (platform: Platform) => (platform === 'YouTube' ? '▶' : platform.charAt(0));

const formatIN = (value: number) => Math.round(value).toLocaleString('en-IN');
const engagementOf = (post: SocialMediaMetric) => post.likes + post.comments + post.shares;
const postYear = (post: SocialMediaMetric) => Number(post.publishDate.slice(0, 4));
const postMonth = (post: SocialMediaMetric) => Number(post.publishDate.slice(5, 7));

function inPeriod(post: SocialMediaMetric, period: Period) {
  if (period.kind === 'all') return true;
  if (period.kind === 'year') return postYear(post) === period.year;
  return postYear(post) === period.year && postMonth(post) === period.month;
}

function previousPeriod(period: Period): Period | null {
  if (period.kind === 'month') {
    return period.month === 1
      ? { kind: 'month', year: period.year - 1, month: 12 }
      : { kind: 'month', year: period.year, month: period.month - 1 };
  }
  if (period.kind === 'year') return { kind: 'year', year: period.year - 1 };
  return null;
}

function periodLabel(period: Period) {
  if (period.kind === 'month') return `${MONTHS[period.month - 1]} ${period.year}`;
  if (period.kind === 'year') return String(period.year);
  return 'all time';
}

function shiftMonth(period: Extract<Period, { kind: 'month' }>, delta: number): Period {
  const index = period.year * 12 + (period.month - 1) + delta;
  return { kind: 'month', year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function totalsOf(posts: SocialMediaMetric[]) {
  return posts.reduce(
    (totals, post) => ({
      reach: totals.reach + post.reach,
      views: totals.views + post.views,
      engagement: totals.engagement + engagementOf(post),
    }),
    { reach: 0, views: 0, engagement: 0 },
  );
}

/** Reads ?period=month&m=YYYY-MM | ?period=year&y=YYYY; null when absent or invalid. */
function periodFromQuery(params: URLSearchParams): Period | null {
  const kind = params.get('period');
  if (kind === 'all') return { kind: 'all' };
  if (kind === 'month') {
    const match = /^(\d{4})-(\d{2})$/.exec(params.get('m') ?? '');
    const month = match ? Number(match[2]) : 0;
    if (match && month >= 1 && month <= 12) return { kind: 'month', year: Number(match[1]), month };
  }
  if (kind === 'year') {
    const year = Number(params.get('y'));
    if (Number.isInteger(year) && year > 1900) return { kind: 'year', year };
  }
  return null;
}

function ChangeChip({ current, previous, label }: { current: number; previous: number | null; label: string | null }) {
  if (previous === null || label === null) return null;
  if (previous === 0) {
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400" title={`No posts in ${label} to compare`}>
        — vs {label}
      </span>
    );
  }
  const change = ((current - previous) / previous) * 100;
  const up = change >= 0;
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
        up
          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
          : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
      }`}
    >
      <span aria-hidden="true">{up ? '▲' : '▼'}</span>
      <span className="sr-only">{up ? 'Up' : 'Down'}</span> {Math.abs(Math.round(change))}% vs {label}
    </span>
  );
}

type ChartDatum = SocialMediaMetric & { engagement: number };

function ChartTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload?: ChartDatum }> }) {
  const post = payload?.[0]?.payload;
  if (!active || !post) return null;
  return (
    <div className="max-w-[240px] rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900">
      <p className="font-semibold text-slate-900 dark:text-white">{post.platform}</p>
      <p className="mt-0.5 line-clamp-2 text-slate-600 dark:text-slate-400">{post.title}</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 tabular-nums">
        <dt className="text-slate-500 dark:text-slate-400">Reach</dt><dd className="text-right font-medium text-slate-900 dark:text-white">{formatIN(post.reach)}</dd>
        <dt className="text-slate-500 dark:text-slate-400">Views</dt><dd className="text-right font-medium text-slate-900 dark:text-white">{formatIN(post.views)}</dd>
        <dt className="text-slate-500 dark:text-slate-400">Engagement</dt><dd className="text-right font-medium text-slate-900 dark:text-white">{formatIN(post.engagement)}</dd>
      </dl>
    </div>
  );
}

export default function SocialMediaInsights({ posts }: { posts: SocialMediaMetric[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const reduceMotion = Boolean(useReducedMotion());

  const [hoveredPlatform, setHoveredPlatform] = useState<Platform | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState<Platform | null>(null);

  const yearsWithPosts = useMemo(
    () => Array.from(new Set(posts.map(postYear))).sort((a, b) => a - b),
    [posts],
  );

  // Default: current month if it has posts, otherwise all time.
  const period: Period = useMemo(() => {
    const fromQuery = periodFromQuery(new URLSearchParams(searchParams.toString()));
    if (fromQuery) return fromQuery;
    const now = new Date();
    const thisMonth: Period = { kind: 'month', year: now.getFullYear(), month: now.getMonth() + 1 };
    return posts.some((post) => inPeriod(post, thisMonth)) ? thisMonth : { kind: 'all' };
  }, [searchParams, posts]);

  const setPeriod = (next: Period) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('m');
    params.delete('y');
    params.set('period', next.kind);
    if (next.kind === 'month') params.set('m', `${next.year}-${String(next.month).padStart(2, '0')}`);
    if (next.kind === 'year') params.set('y', String(next.year));
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const resetPeriod = () => {
    const params = new URLSearchParams(searchParams.toString());
    ['period', 'm', 'y'].forEach((key) => params.delete(key));
    params.set('period', 'all');
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  // One shared filtered list drives every insight on the tab.
  const filtered = useMemo(() => posts.filter((post) => inPeriod(post, period)), [posts, period]);
  const prev = useMemo(() => previousPeriod(period), [period]);
  const previousPosts = useMemo(() => (prev ? posts.filter((post) => inPeriod(post, prev)) : null), [posts, prev]);

  const totals = useMemo(() => totalsOf(filtered), [filtered]);
  const previousTotals = useMemo(() => (previousPosts ? totalsOf(previousPosts) : null), [previousPosts]);

  const byPlatform = useMemo(
    () =>
      PLATFORMS.map((platform) => {
        const platformPosts = filtered.filter((post) => post.platform === platform);
        return { platform, posts: platformPosts.length, ...totalsOf(platformPosts) };
      }),
    [filtered],
  );

  const ranked = useMemo<ChartDatum[]>(
    () => [...filtered].sort((a, b) => b.reach - a.reach).map((post) => ({ ...post, engagement: engagementOf(post) })),
    [filtered],
  );
  const topPost = ranked[0] ?? null;
  const chartData = ranked.slice(0, MAX_CHART_POSTS);
  const listPosts = selectedPlatform ? ranked.filter((post) => post.platform === selectedPlatform) : ranked;

  const label = periodLabel(period);
  const previousLabel = prev ? periodLabel(prev) : null;
  const periodKey = period.kind === 'month' ? `m-${period.year}-${period.month}` : period.kind === 'year' ? `y-${period.year}` : 'all';
  const emptyMessage = period.kind === 'all' ? 'No posts published yet' : `No posts published in ${label}`;

  const yearIndex = period.kind === 'year' ? yearsWithPosts.indexOf(period.year) : -1;
  const segmentClass = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
      active ? 'bg-primary/15 text-primary shadow-sm' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
    }`;
  const arrowClass =
    'grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800';
  const selectClass =
    'h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200';

  const kpis = [
    { label: 'Total reach', value: totals.reach, previous: previousTotals?.reach ?? null, icon: Eye },
    { label: 'Total views', value: totals.views, previous: previousTotals?.views ?? null, icon: BarChart2 },
    { label: 'Engagement actions', value: totals.engagement, previous: previousTotals?.engagement ?? null, icon: Heart },
  ];

  return (
    <div className="space-y-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Social Media insights</h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">Showing {period.kind === 'all' ? 'all time' : label}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2" aria-label="Insights period filter" role="group">
          <div className="flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900" role="group" aria-label="Period type">
            <button type="button" aria-pressed={period.kind === 'month'} className={segmentClass(period.kind === 'month')}
              onClick={() => {
                if (period.kind === 'month') return;
                const latest = ranked.length ? ranked : posts;
                const newest = [...latest].sort((a, b) => b.publishDate.localeCompare(a.publishDate))[0];
                const year = period.kind === 'year' ? period.year : newest ? postYear(newest) : new Date().getFullYear();
                const inYear = posts.filter((post) => postYear(post) === year).sort((a, b) => b.publishDate.localeCompare(a.publishDate))[0];
                setPeriod({ kind: 'month', year, month: inYear ? postMonth(inYear) : new Date().getMonth() + 1 });
              }}>Month</button>
            <button type="button" aria-pressed={period.kind === 'year'} className={segmentClass(period.kind === 'year')}
              onClick={() => {
                if (period.kind === 'year') return;
                const year = period.kind === 'month' ? period.year : yearsWithPosts[yearsWithPosts.length - 1] ?? new Date().getFullYear();
                setPeriod({ kind: 'year', year });
              }}>Year</button>
            <button type="button" aria-pressed={period.kind === 'all'} className={segmentClass(period.kind === 'all')}
              onClick={() => period.kind !== 'all' && setPeriod({ kind: 'all' })}>All time</button>
          </div>

          {period.kind === 'month' && (
            <div className="flex items-center gap-1.5">
              <button type="button" className={arrowClass} aria-label="Previous month" onClick={() => setPeriod(shiftMonth(period, -1))}><ChevronLeft className="h-4 w-4" /></button>
              <label className="sr-only" htmlFor="social-month">Month</label>
              <select id="social-month" className={selectClass} value={period.month} onChange={(event) => setPeriod({ ...period, month: Number(event.target.value) })}>
                {MONTHS.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
              </select>
              <label className="sr-only" htmlFor="social-month-year">Year</label>
              <select id="social-month-year" className={selectClass} value={period.year} onChange={(event) => setPeriod({ ...period, year: Number(event.target.value) })}>
                {Array.from(new Set([...yearsWithPosts, period.year])).sort((a, b) => a - b).map((year) => <option key={year} value={year}>{year}</option>)}
              </select>
              <button type="button" className={arrowClass} aria-label="Next month" onClick={() => setPeriod(shiftMonth(period, 1))}><ChevronRight className="h-4 w-4" /></button>
            </div>
          )}

          {period.kind === 'year' && (
            <div className="flex items-center gap-1.5">
              <button type="button" className={arrowClass} aria-label="Previous year" disabled={yearIndex <= 0} onClick={() => setPeriod({ kind: 'year', year: yearsWithPosts[yearIndex - 1] })}><ChevronLeft className="h-4 w-4" /></button>
              <label className="sr-only" htmlFor="social-year">Year</label>
              <select id="social-year" className={selectClass} value={period.year} onChange={(event) => setPeriod({ kind: 'year', year: Number(event.target.value) })}>
                {Array.from(new Set([...yearsWithPosts, period.year])).sort((a, b) => a - b).map((year) => <option key={year} value={year}>{year}</option>)}
              </select>
              <button type="button" className={arrowClass} aria-label="Next year" disabled={yearIndex === -1 || yearIndex >= yearsWithPosts.length - 1} onClick={() => setPeriod({ kind: 'year', year: yearsWithPosts[yearIndex + 1] })}><ChevronRight className="h-4 w-4" /></button>
            </div>
          )}

          {period.kind !== 'all' && (
            <button type="button" onClick={resetPeriod} className="rounded px-1 text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Reset</button>
          )}
        </div>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-6" aria-label="Social media totals">
        {kpis.map(({ label: kpiLabel, value, previous, icon: Icon }) => (
          <div key={kpiLabel} className="kpi-card rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between text-sm text-slate-600 dark:text-slate-400"><span>{kpiLabel}</span><Icon className="kpi-card-icon h-4 w-4" aria-hidden="true" /></div>
            <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight text-slate-900 dark:text-white"><CountUp value={value} reduceMotion={reduceMotion} /></p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <p className="text-[13px] text-slate-600 dark:text-slate-400">Across {filtered.length} published {filtered.length === 1 ? 'post' : 'posts'}</p>
              <ChangeChip current={value} previous={previous} label={previousLabel} />
            </div>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6" aria-label="Platform performance">
        {byPlatform.map((platform) => {
          const selected = selectedPlatform === platform.platform;
          return (
            <button
              key={platform.platform}
              type="button"
              aria-pressed={selected}
              aria-label={`${platform.platform}: ${platform.posts} posts. ${selected ? 'Showing only this platform in Published content; press to show all.' : 'Press to show only this platform in Published content.'}`}
              data-highlighted={hoveredPlatform === platform.platform || selected || undefined}
              onClick={() => setSelectedPlatform(selected ? null : platform.platform)}
              onPointerEnter={() => setHoveredPlatform(platform.platform)}
              onPointerLeave={() => setHoveredPlatform(null)}
              onFocus={() => setHoveredPlatform(platform.platform)}
              onBlur={() => setHoveredPlatform(null)}
              onPointerMove={trackSpotlight}
              className="kpi-card kpi-card-spotlight rounded-2xl border border-slate-200 bg-white p-6 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-semibold ${platformMarkClass[platform.platform]}`} aria-hidden="true">{platformMark(platform.platform)}</span>
                  <div className="min-w-0"><h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">{platform.platform}</h3><p className="text-xs text-slate-600 dark:text-slate-400">{platform.posts} {platform.posts === 1 ? 'post' : 'posts'}</p></div>
                </div>
                {topPost && topPost.platform === platform.platform && <span className="flex items-center gap-1 rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"><Trophy className="h-3 w-3" aria-hidden="true" /> Top reach</span>}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div><p className="text-xs text-slate-600 dark:text-slate-400">Reach</p><p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 dark:text-white"><CountUp value={platform.reach} reduceMotion={reduceMotion} /></p></div>
                <div><p className="text-xs text-slate-600 dark:text-slate-400">Views</p><p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 dark:text-white"><CountUp value={platform.views} reduceMotion={reduceMotion} /></p></div>
                <div className="col-span-2"><p className="text-xs text-slate-600 dark:text-slate-400">Engagement</p><p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900 dark:text-white"><CountUp value={platform.engagement} reduceMotion={reduceMotion} /></p></div>
              </div>
            </button>
          );
        })}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-[1.15fr_0.85fr] gap-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div><h2 className="text-base font-semibold text-slate-900 dark:text-white">Post performance</h2><p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Published content ranked by reach{ranked.length > MAX_CHART_POSTS ? ` · top ${MAX_CHART_POSTS} shown` : ''}</p></div>
            <span className="text-xs text-slate-600 dark:text-slate-400">{filtered.length} {filtered.length === 1 ? 'post' : 'posts'}{ranked.length > MAX_CHART_POSTS ? ` (+${ranked.length - MAX_CHART_POSTS} more)` : ''}</span>
          </div>
          <div className="h-64 min-h-[240px]">
            {chartData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart key={periodKey} data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 8 }} onMouseLeave={() => setHoveredPlatform(null)}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" opacity={0.12} />
                  <XAxis dataKey="platform" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} interval={0} tickFormatter={(value: string) => (chartData.length > 6 ? SHORT_PLATFORM[value as Platform] ?? value : value)} />
                  <YAxis tick={{ fontSize: 12 }} axisLine={false} tickLine={false} width={48} tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(100,116,139,0.08)' }} />
                  {(['reach', 'views'] as const).map((key) => (
                    <Bar
                      key={key}
                      dataKey={key}
                      name={key === 'reach' ? 'Reach' : 'Views'}
                      fill={key === 'reach' ? 'var(--chart-1)' : 'var(--chart-2)'}
                      radius={[5, 5, 0, 0]}
                      maxBarSize={40}
                      isAnimationActive={!reduceMotion}
                      animationDuration={700}
                      animationEasing="ease-out"
                      onMouseEnter={(entry: unknown) => {
                        const platform = (entry as { platform?: Platform; payload?: { platform?: Platform } }).payload?.platform
                          ?? (entry as { platform?: Platform }).platform;
                        if (platform) setHoveredPlatform(platform);
                      }}
                    >
                      {chartData.map((post) => (
                        <Cell
                          key={post.id}
                          fillOpacity={hoveredPlatform && hoveredPlatform !== post.platform ? 0.25 : 1}
                          style={{ transition: 'fill-opacity 200ms ease-out' }}
                        />
                      ))}
                    </Bar>
                  ))}
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="grid h-full place-items-center text-sm text-slate-500 dark:text-slate-400">{emptyMessage}</p>
            )}
          </div>
          {chartData.length > 0 && <div className="mt-3 flex gap-4 text-xs text-slate-500"><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full" style={{ background: 'var(--chart-1)' }} />Reach</span><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full" style={{ background: 'var(--chart-2)' }} />Views</span></div>}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div><h2 className="text-base font-semibold text-slate-900 dark:text-white">Published content</h2><p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Post details and engagement actions</p></div>
            {selectedPlatform && (
              <button type="button" onClick={() => setSelectedPlatform(null)} className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label={`Showing ${selectedPlatform} only. Clear platform filter`}>
                Showing: {selectedPlatform} <XIcon className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="max-h-[520px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {listPosts.map((post) => (
              <article key={post.id} className="social-insights-row group -mx-2 rounded-xl px-2 py-3">
                <div className="flex items-start gap-3">
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xs font-semibold ${platformMarkClass[post.platform]}`} aria-hidden="true">{platformMark(post.platform)}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-xs font-medium text-slate-700 dark:text-slate-200">{post.platform}</span><span className="text-xs text-slate-600 dark:text-slate-400">{post.contentType}</span>{topPost?.id === post.id && <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">Top reach</span>}</div>
                    <h3 className="social-insights-shift mt-1 text-sm font-medium leading-5 text-slate-900 dark:text-white">{post.title}</h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{new Date(`${post.publishDate}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                      <span className="flex items-center gap-1"><Eye className="h-3 w-3" aria-hidden="true" />{formatIN(post.reach)} reach</span>
                      <span className="flex items-center gap-1"><Heart className="h-3 w-3" aria-hidden="true" />{formatIN(post.likes)}</span>
                      <span className="flex items-center gap-1"><MessageCircle className="h-3 w-3" aria-hidden="true" />{formatIN(post.comments)}</span>
                      <span className="flex items-center gap-1"><Share2 className="h-3 w-3" aria-hidden="true" />{formatIN(post.shares)}</span>
                    </div>
                  </div>
                  <ChevronRight className="social-insights-shift mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                </div>
              </article>
            ))}
            {!listPosts.length && (
              <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {filtered.length && selectedPlatform ? `No ${selectedPlatform} posts in ${period.kind === 'all' ? 'any period' : label}` : emptyMessage}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
