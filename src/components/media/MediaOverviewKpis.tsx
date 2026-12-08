'use client';

import React, { useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { BarChart3, CalendarDays, CheckCircle2, Clock3, Plus, Target, Wallet } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CountUp, KpiCard, useCountUp } from '@/components/ui/KpiCard';
import { PanelEmpty, PanelSection, PanelTable as Table, SidePanel } from '@/components/ui/SidePanel';

export type KpiCampaign = {
  id: string;
  title: string;
  status: 'Active' | 'Planning' | 'Completed';
  startDate: string;
  deadline: string;
  allocated: number;
  spent: number;
};
export type KpiExpense = { category: string; campaignId: string; amount: number; expenseDate: string };

type PanelKey = 'ALLOCATED' | 'SPEND' | 'REMAINING' | 'UTILIZATION' | 'CAMPAIGNS';

const SEGMENT_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LOW_THRESHOLD = 10;

const rupees = (value: number) => `${value < 0 ? '−' : ''}₹${Math.abs(Math.round(value)).toLocaleString('en-IN')}`;
const percent = (value: number) => `${value.toFixed(1)}%`;
const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
const leftPct = (campaign: KpiCampaign) => share(campaign.allocated - campaign.spent, campaign.allocated);
const monthLabel = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(2, 4)}`;

function ringColor(value: number) {
  if (value > 90) return '#e11d48';
  if (value >= 70) return '#d97706';
  return '#059669';
}

function statusDot(status: KpiCampaign['status']) {
  if (status === 'Active') return 'bg-primary';
  if (status === 'Planning') return 'bg-stone-400';
  return 'bg-slate-400';
}

function daysUntil(dateTime: string, today: Date) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const target = new Date(dateTime);
  const day = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.round((day.getTime() - start.getTime()) / 86_400_000);
}

function UtilizationRing({ value, reduceMotion }: { value: number; reduceMotion: boolean }) {
  const shown = useCountUp(value, reduceMotion);
  const radius = 15;
  const circumference = 2 * Math.PI * radius;
  const filled = Math.min(100, Math.max(0, shown));
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" className="-mr-1 -mt-1">
      <circle cx="20" cy="20" r={radius} fill="none" strokeWidth="4" className="stroke-slate-200 dark:stroke-slate-700" />
      <circle
        className="kpi-ring-arc"
        cx="20" cy="20" r={radius} fill="none" strokeWidth="4" strokeLinecap="round"
        stroke={ringColor(value)}
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - filled / 100)}
        transform="rotate(-90 20 20)"
      />
    </svg>
  );
}

function Sparkline({ points }: { points: Array<{ month: string; amount: number }> }) {
  const max = Math.max(...points.map((point) => point.amount));
  if (max <= 0) return <p className="text-[11px] text-slate-400">No dated spend in the last 6 months</p>;
  const width = 120;
  const height = 24;
  const step = width / (points.length - 1);
  const path = points.map((point, index) => `${(index * step).toFixed(1)},${(height - 2 - (point.amount / max) * (height - 4)).toFixed(1)}`).join(' ');
  return (
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={path} fill="none" stroke="var(--primary)" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export default function MediaOverviewKpis({
  campaigns,
  allocatedBudget,
  actualSpend,
  approvedExpenses,
  activeStrategyCount,
  upcoming,
  pendingApprovalCount,
  pendingApprovalTotal,
  onOpenStrategies,
  onCreateStrategy,
  onOpenUpcoming,
  onOpenApprovals,
}: {
  campaigns: KpiCampaign[];
  allocatedBudget: number;
  actualSpend: number;
  approvedExpenses: KpiExpense[];
  activeStrategyCount: number;
  upcoming: Array<{ id: string; title: string; startAt: string }>;
  pendingApprovalCount: number;
  pendingApprovalTotal: number;
  onOpenStrategies: () => void;
  onCreateStrategy: () => void;
  onOpenUpcoming: () => void;
  onOpenApprovals: () => void;
}) {
  const reduceMotion = Boolean(useReducedMotion());
  const [panel, setPanel] = useState<PanelKey | null>(null);
  const close = () => setPanel(null);

  const remainingBudget = allocatedBudget - actualSpend;
  const utilization = share(actualSpend, allocatedBudget);
  const campaignAllocated = campaigns.reduce((sum, campaign) => sum + campaign.allocated, 0);
  // An overall budget override can differ from the per-campaign sum; show the gap explicitly.
  const unassigned = allocatedBudget - campaignAllocated;
  const allocationRows = [
    ...campaigns.map((campaign) => ({ id: campaign.id, name: campaign.title, amount: campaign.allocated })),
    ...(unassigned !== 0 ? [{ id: 'unassigned', name: unassigned > 0 ? 'Unassigned (overall budget)' : 'Over-assigned vs overall budget', amount: unassigned }] : []),
  ];
  const lowCampaigns = campaigns.filter((campaign) => campaign.allocated > 0 && leftPct(campaign) < LOW_THRESHOLD);
  const remainingTone = lowCampaigns.some((campaign) => campaign.allocated - campaign.spent <= 0) || remainingBudget < 0
    ? 'rose'
    : lowCampaigns.length ? 'amber' : 'neutral';
  const activeCampaigns = campaigns.filter((campaign) => campaign.status === 'Active');

  const now = new Date();
  const lastSixMonths = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    return { month: key, amount: approvedExpenses.filter((expense) => expense.expenseDate.startsWith(key)).reduce((sum, expense) => sum + expense.amount, 0) };
  });
  const monthlyTrend = Array.from(
    approvedExpenses.reduce((totals, expense) => {
      const key = expense.expenseDate.slice(0, 7);
      totals.set(key, (totals.get(key) || 0) + expense.amount);
      return totals;
    }, new Map<string, number>()),
  ).sort(([a], [b]) => a.localeCompare(b)).map(([month, amount]) => ({ month: monthLabel(month), amount }));
  const byCategory = Array.from(
    approvedExpenses.reduce((totals, expense) => totals.set(expense.category, (totals.get(expense.category) || 0) + expense.amount), new Map<string, number>()),
  ).sort((a, b) => b[1] - a[1]);

  const next = upcoming[0];
  const nextDays = next ? daysUntil(next.startAt, now) : 0;
  const nextLabel = next ? `Next: ${next.title} ${nextDays <= 0 ? 'today' : `in ${nextDays} ${nextDays === 1 ? 'day' : 'days'}`}` : 'Nothing scheduled ahead';

  const icon = (Icon: React.ElementType, className = 'text-slate-500 dark:text-slate-400') => <Icon className={`mt-0.5 h-4 w-4 ${className}`} aria-hidden="true" />;

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
        <KpiCard
          label="Allocated campaign budget"
          ariaLabel={`Allocated campaign budget ${rupees(allocatedBudget)}. Open allocation per campaign.`}
          value={<CountUp value={allocatedBudget} reduceMotion={reduceMotion} format={rupees} />}
          subtitle={`Across ${campaigns.length} ${campaigns.length === 1 ? 'campaign' : 'campaigns'}`}
          icon={icon(Wallet)}
          onClick={() => setPanel('ALLOCATED')}
          visual={allocationRows.length > 0 && (
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden="true">
              {allocationRows.filter((row) => row.amount > 0).map((row, index) => (
                <span key={row.id} style={{ width: `${share(row.amount, Math.max(allocatedBudget, campaignAllocated))}%`, backgroundColor: row.id === 'unassigned' ? 'var(--muted-foreground)' : SEGMENT_COLORS[index % SEGMENT_COLORS.length] }} />
              ))}
            </div>
          )}
        />
        <KpiCard
          label="Actual expenditure"
          ariaLabel={`Actual expenditure ${rupees(actualSpend)}. Open spend breakdown.`}
          value={<CountUp value={actualSpend} reduceMotion={reduceMotion} format={rupees} />}
          subtitle="Campaign spend and approved entries"
          icon={icon(BarChart3)}
          onClick={() => setPanel('SPEND')}
          visual={<Sparkline points={lastSixMonths} />}
        />
        <KpiCard
          label="Remaining budget"
          ariaLabel={`Remaining budget ${rupees(remainingBudget)}${lowCampaigns.length ? `, ${lowCampaigns.length} campaigns low` : ''}. Open remaining per campaign.`}
          value={<CountUp value={remainingBudget} reduceMotion={reduceMotion} format={rupees} />}
          subtitle={lowCampaigns.length
            ? <span className={remainingTone === 'rose' ? 'font-medium text-rose-700 dark:text-rose-300' : 'font-medium text-amber-700 dark:text-amber-300'}>{lowCampaigns.length} {lowCampaigns.length === 1 ? 'campaign' : 'campaigns'} under {LOW_THRESHOLD}% left</span>
            : `${percent(utilization)} utilized`}
          icon={icon(Target, remainingTone === 'rose' ? 'text-rose-600 dark:text-rose-300' : remainingTone === 'amber' ? 'text-amber-600 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300')}
          tone={remainingTone}
          onClick={() => setPanel('REMAINING')}
        />
        <KpiCard
          label="Budget utilization"
          ariaLabel={`Budget utilization ${percent(utilization)}. Open allocated versus spent per campaign.`}
          value={<CountUp value={utilization} reduceMotion={reduceMotion} format={percent} />}
          subtitle="Spent ÷ allocated"
          icon={<UtilizationRing value={utilization} reduceMotion={reduceMotion} />}
          onClick={() => setPanel('UTILIZATION')}
        />
        <KpiCard
          label="Active strategies"
          ariaLabel={`Active strategies ${activeStrategyCount}. Open Strategies tab filtered to approved and in progress.`}
          value={<CountUp value={activeStrategyCount} reduceMotion={reduceMotion} />}
          subtitle="Approved or in progress"
          icon={icon(Target)}
          onClick={onOpenStrategies}
          action={activeStrategyCount === 0 && (
            <button type="button" onClick={onCreateStrategy} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Create strategy
            </button>
          )}
        />
        <KpiCard
          label="Active campaigns"
          ariaLabel={`Active campaigns ${activeCampaigns.length}. Open active campaign list.`}
          value={<CountUp value={activeCampaigns.length} reduceMotion={reduceMotion} />}
          subtitle="Campaigns including Media"
          icon={icon(CheckCircle2)}
          onClick={() => setPanel('CAMPAIGNS')}
          visual={campaigns.length > 0 && (
            <div className="flex items-center gap-1.5">
              {campaigns.map((campaign) => <span key={campaign.id} title={`${campaign.title}: ${campaign.status}`} className={`h-2 w-2 rounded-full ${statusDot(campaign.status)}`} />)}
              <span className="sr-only">{campaigns.map((campaign) => `${campaign.title}: ${campaign.status}`).join(', ')}</span>
            </div>
          )}
        />
        <KpiCard
          label="Upcoming activities"
          ariaLabel={`Upcoming activities ${upcoming.length}. ${nextLabel}. Open Schedule filtered to upcoming.`}
          value={<CountUp value={upcoming.length} reduceMotion={reduceMotion} />}
          subtitle={<span title={nextLabel}>{nextLabel}</span>}
          icon={icon(CalendarDays)}
          onClick={onOpenUpcoming}
        />
        <KpiCard
          label="Pending expense approvals"
          ariaLabel={pendingApprovalCount ? `Pending expense approvals ${pendingApprovalCount}, ${rupees(pendingApprovalTotal)}. Open finance approval queue.` : 'Pending expense approvals: all clear. Open finance approval queue.'}
          value={pendingApprovalCount
            ? <CountUp value={pendingApprovalCount} reduceMotion={reduceMotion} />
            : <span className="text-emerald-700 dark:text-emerald-300">All clear ✓</span>}
          subtitle={pendingApprovalCount ? `${rupees(pendingApprovalTotal)} awaiting approval` : 'No campaign expenses waiting'}
          icon={icon(Clock3, pendingApprovalCount ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300')}
          onClick={onOpenApprovals}
        />
      </div>

      <SidePanel open={panel === 'ALLOCATED'} onClose={close} title="Allocated campaign budget" description="Allocation per campaign and its share of the total">
        {allocationRows.length ? (
          <Table
            head={['Campaign', 'Allocated', '% of total']}
            rows={allocationRows.map((row) => [row.name, rupees(row.amount), percent(share(row.amount, allocatedBudget))])}
            foot={['Total', rupees(allocatedBudget), percent(allocatedBudget > 0 ? 100 : 0)]}
          />
        ) : <PanelEmpty text="No campaigns include Media yet." />}
      </SidePanel>

      <SidePanel open={panel === 'SPEND'} onClose={close} title="Actual expenditure" description={`${rupees(actualSpend)} spent across campaigns and approved entries`}>
        <PanelSection title="By campaign">
          {campaigns.length ? (
            <Table
              head={['Campaign', 'Spent', '% of spend']}
              rows={[...campaigns].sort((a, b) => b.spent - a.spent).map((campaign) => [campaign.title, rupees(campaign.spent), percent(share(campaign.spent, actualSpend))])}
              foot={['Total', rupees(actualSpend), percent(actualSpend > 0 ? 100 : 0)]}
            />
          ) : <PanelEmpty text="No campaigns include Media yet." />}
        </PanelSection>
        <PanelSection title="By category">
          {byCategory.length
            ? <Table head={['Category', 'Approved spend']} rows={byCategory.map(([category, amount]) => [category, rupees(amount)])} />
            : <PanelEmpty text="No approved expenses yet. Campaign reference spend has no category breakdown." />}
        </PanelSection>
        <PanelSection title="Monthly trend">
          {monthlyTrend.length ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlyTrend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="month" tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }} />
                  <YAxis tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }} tickFormatter={(value: number) => `₹${value.toLocaleString('en-IN')}`} width={72} />
                  <Tooltip formatter={(value) => rupees(Number(value))} contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, fontSize: 12 }} labelStyle={{ color: 'var(--foreground)' }} />
                  <Line type="monotone" dataKey="amount" name="Approved spend" stroke="var(--primary)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={!reduceMotion} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <PanelEmpty text="No dated expenses yet. The trend appears once expenses are approved." />}
        </PanelSection>
      </SidePanel>

      <SidePanel open={panel === 'REMAINING'} onClose={close} title="Remaining budget" description={`Campaigns with less than ${LOW_THRESHOLD}% left are flagged`}>
        {campaigns.length ? (
          <Table
            head={['Campaign', 'Remaining', '% left']}
            rows={[...campaigns].sort((a, b) => leftPct(a) - leftPct(b)).map((campaign) => {
              const low = campaign.allocated > 0 && leftPct(campaign) < LOW_THRESHOLD;
              const over = campaign.allocated - campaign.spent <= 0;
              return [
                <span key="name" className="flex items-center gap-2">{campaign.title}{low && <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${over ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'}`}>{over ? 'Over budget' : 'Low'}</span>}</span>,
                rupees(campaign.allocated - campaign.spent),
                percent(leftPct(campaign)),
              ];
            })}
            foot={['Total', rupees(remainingBudget), percent(share(remainingBudget, allocatedBudget))]}
          />
        ) : <PanelEmpty text="No campaigns include Media yet." />}
      </SidePanel>

      <SidePanel open={panel === 'UTILIZATION'} onClose={close} title="Budget utilization" description="Allocated vs spent per campaign, highest utilization first">
        {campaigns.length ? (
          <Table
            head={['Campaign', 'Allocated', 'Spent', 'Utilized']}
            rows={[...campaigns].sort((a, b) => share(b.spent, b.allocated) - share(a.spent, a.allocated)).map((campaign) => {
              const used = share(campaign.spent, campaign.allocated);
              return [campaign.title, rupees(campaign.allocated), rupees(campaign.spent), <span key="pct" className="font-semibold" style={{ color: ringColor(used) }}>{percent(used)}</span>];
            })}
            foot={['Total', rupees(allocatedBudget), rupees(actualSpend), percent(utilization)]}
          />
        ) : <PanelEmpty text="No campaigns include Media yet." />}
      </SidePanel>

      <SidePanel open={panel === 'CAMPAIGNS'} onClose={close} title="Active campaigns" description="Campaigns including Media that are currently active">
        {activeCampaigns.length ? (
          <ul className="space-y-3">
            {activeCampaigns.map((campaign) => (
              <li key={campaign.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium text-slate-900 dark:text-white">{campaign.title}</p>
                  <span className="flex shrink-0 items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300"><span className={`h-2 w-2 rounded-full ${statusDot(campaign.status)}`} aria-hidden="true" />{campaign.status}</span>
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div><dt className="text-slate-500">Start</dt><dd className="mt-0.5 tabular-nums text-slate-800 dark:text-slate-200">{campaign.startDate}</dd></div>
                  <div><dt className="text-slate-500">End</dt><dd className="mt-0.5 tabular-nums text-slate-800 dark:text-slate-200">{campaign.deadline}</dd></div>
                  <div><dt className="text-slate-500">Spend</dt><dd className="mt-0.5 tabular-nums text-slate-800 dark:text-slate-200">{rupees(campaign.spent)}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
        ) : <PanelEmpty text="No Media campaigns are active right now." />}
      </SidePanel>
    </>
  );
}
