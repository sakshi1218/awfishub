'use client';

import React, { useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { CircleAlert, Clock3, FileCheck2, Landmark, Receipt, Wallet } from 'lucide-react';
import { CountUp, KpiCard } from '@/components/ui/KpiCard';
import { PanelEmpty, PanelSection, PanelTable, SidePanel } from '@/components/ui/SidePanel';
import type { ExpenseClaim, RecurringBill } from '@/types';

type PanelKey = 'PAID' | 'OUTSTANDING' | 'UNPAID' | 'CLAIMS';
type ClaimStatus = ExpenseClaim['status'];

const CLAIM_STATUSES: ClaimStatus[] = ['Submitted', 'Under Review', 'Approved', 'Paid', 'Rejected'];
const CLAIM_DOT: Record<ClaimStatus, string> = {
  Submitted: 'bg-sky-500',
  'Under Review': 'bg-amber-500',
  Approved: 'bg-violet-500',
  Paid: 'bg-emerald-500',
  Rejected: 'bg-rose-500',
};
// Neutral icons unless the card carries a status (overdue / all clear / waiting).
const TONE_BUBBLE = {
  rose: 'text-rose-600 dark:text-rose-300',
  blue: 'text-muted-foreground',
  amber: 'text-amber-700 dark:text-amber-300',
  green: 'text-emerald-700 dark:text-emerald-300',
  violet: 'text-muted-foreground',
};

const rupees = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`;
const sum = (items: Array<{ amount: number }>) => items.reduce((total, item) => total + item.amount, 0);
const isPendingClaim = (claim: ExpenseClaim) => claim.status === 'Submitted' || claim.status === 'Under Review';

function daysUntil(date: string, today: Date) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const [y, m, d] = date.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d).getTime() - start.getTime()) / 86_400_000);
}

function dueLabel(days: number) {
  if (days < 0) return `${-days} ${days === -1 ? 'day' : 'days'} overdue`;
  if (days === 0) return 'due today';
  return `due in ${days} ${days === 1 ? 'day' : 'days'}`;
}

function Bubble({ icon: Icon, tone }: { icon: React.ElementType; tone: keyof typeof TONE_BUBBLE }) {
  return <Icon className={`h-5 w-5 ${TONE_BUBBLE[tone]}`} aria-hidden="true" />;
}

function SplitBar({ parts }: { parts: Array<{ label: string; value: number; color: string }> }) {
  const total = parts.reduce((acc, part) => acc + part.value, 0);
  if (total <= 0) return null;
  return (
    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden="true">
      {parts.filter((part) => part.value > 0).map((part) => <span key={part.label} style={{ width: `${(part.value / total) * 100}%`, backgroundColor: part.color }} />)}
    </div>
  );
}

export default function AccountsOverviewKpis({ claims, bills, onOpenApprovals, onOpenOverdueBills, onOpenClaims }: {
  claims: ExpenseClaim[];
  bills: RecurringBill[];
  onOpenApprovals: () => void;
  onOpenOverdueBills: () => void;
  onOpenClaims: (status: ClaimStatus | null) => void;
}) {
  const reduceMotion = Boolean(useReducedMotion());
  const [panel, setPanel] = useState<PanelKey | null>(null);
  const close = () => setPanel(null);
  const today = new Date();

  const paidClaims = claims.filter((claim) => claim.status === 'Paid');
  const paidBills = bills.filter((bill) => bill.paymentStatus === 'Paid');
  const approvedClaims = claims.filter((claim) => claim.status === 'Approved');
  const unpaidBills = bills.filter((bill) => bill.paymentStatus !== 'Paid').sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const overdueBills = bills.filter((bill) => bill.paymentStatus === 'Overdue');
  const pendingClaims = claims.filter(isPendingClaim);

  const paidTotal = sum(paidClaims) + sum(paidBills);
  const outstandingTotal = sum(approvedClaims) + sum(unpaidBills);
  const pendingTotal = sum(pendingClaims);
  const unpaidTotal = sum(unpaidBills);
  const nextBill = unpaidBills[0];
  const statusCounts = CLAIM_STATUSES.map((status) => ({ status, count: claims.filter((claim) => claim.status === status).length, amount: sum(claims.filter((claim) => claim.status === status)) }));

  const clear = <span className="text-emerald-700 dark:text-emerald-300">All clear ✓</span>;

  return (
    <>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard
          label="Paid Expenditure"
          ariaLabel={`Paid expenditure ${rupees(paidTotal)}. Open paid claims and bills.`}
          value={<CountUp value={paidTotal} reduceMotion={reduceMotion} format={rupees} />}
          subtitle={`${paidClaims.length} ${paidClaims.length === 1 ? 'claim' : 'claims'} · ${paidBills.length} ${paidBills.length === 1 ? 'bill' : 'bills'} paid`}
          icon={<Bubble icon={Receipt} tone="blue" />}
          onClick={() => setPanel('PAID')}
          visual={<SplitBar parts={[{ label: 'Claims', value: sum(paidClaims), color: 'var(--chart-1)' }, { label: 'Bills', value: sum(paidBills), color: 'var(--chart-2)' }]} />}
        />
        <KpiCard
          label="Outstanding Payables"
          ariaLabel={`Outstanding payables ${rupees(outstandingTotal)}. Open approved claims and unpaid bills.`}
          value={<CountUp value={outstandingTotal} reduceMotion={reduceMotion} format={rupees} />}
          subtitle="Approved claims and unpaid bills"
          icon={<Bubble icon={Landmark} tone="blue" />}
          onClick={() => setPanel('OUTSTANDING')}
          visual={<SplitBar parts={[{ label: 'Claims', value: sum(approvedClaims), color: 'var(--chart-1)' }, { label: 'Bills', value: unpaidTotal, color: 'var(--chart-2)' }]} />}
        />
        <KpiCard
          label="Pending Claim Value"
          ariaLabel={pendingClaims.length ? `Pending claim value ${rupees(pendingTotal)}, ${pendingClaims.length} claims. Open approval queue.` : 'Pending claims: all clear. Open approval queue.'}
          value={pendingClaims.length ? <CountUp value={pendingTotal} reduceMotion={reduceMotion} format={rupees} /> : clear}
          subtitle={pendingClaims.length ? `${pendingClaims.length} ${pendingClaims.length === 1 ? 'claim' : 'claims'} awaiting review` : 'No claims awaiting review'}
          icon={<Bubble icon={Clock3} tone={pendingClaims.length ? 'amber' : 'green'} />}
          onClick={onOpenApprovals}
        />
        <KpiCard
          label="Unpaid Bills"
          ariaLabel={`Unpaid bills ${rupees(unpaidTotal)}, ${unpaidBills.length} bills. Open unpaid bills by due date.`}
          value={<CountUp value={unpaidTotal} reduceMotion={reduceMotion} format={rupees} />}
          subtitle={nextBill ? <span title={`${nextBill.vendor}`}>Next: {nextBill.category}, {dueLabel(daysUntil(nextBill.dueDate, today))}</span> : 'No bills awaiting payment'}
          icon={<Bubble icon={Wallet} tone="blue" />}
          onClick={() => setPanel('UNPAID')}
        />
        <KpiCard
          label="Overdue Bills"
          ariaLabel={overdueBills.length ? `Overdue bills ${overdueBills.length}, ${rupees(sum(overdueBills))}. Open bills filtered to overdue.` : 'Overdue bills: all clear. Open bills.'}
          value={overdueBills.length ? <CountUp value={overdueBills.length} reduceMotion={reduceMotion} /> : clear}
          subtitle={overdueBills.length ? `${rupees(sum(overdueBills))} past due` : 'No unpaid bills past due'}
          icon={<Bubble icon={CircleAlert} tone={overdueBills.length ? 'rose' : 'green'} />}
          tone={overdueBills.length ? 'rose' : 'neutral'}
          onClick={onOpenOverdueBills}
        />
        <KpiCard
          label="Claims Recorded"
          ariaLabel={`Claims recorded ${claims.length}. Open claims by status.`}
          value={<CountUp value={claims.length} reduceMotion={reduceMotion} />}
          subtitle="All claim statuses"
          icon={<Bubble icon={FileCheck2} tone="violet" />}
          onClick={() => setPanel('CLAIMS')}
          visual={claims.length > 0 && (
            <div className="flex items-center gap-1.5">
              {claims.map((claim) => <span key={claim.id} title={`${claim.id}: ${claim.status}`} className={`h-2 w-2 rounded-full ${CLAIM_DOT[claim.status]}`} />)}
              <span className="sr-only">{statusCounts.filter((entry) => entry.count).map((entry) => `${entry.count} ${entry.status}`).join(', ')}</span>
            </div>
          )}
        />
      </div>

      <SidePanel open={panel === 'PAID'} onClose={close} title="Paid expenditure" description={`${rupees(paidTotal)} paid across claims and bills`}>
        <PanelSection title={`Paid claims · ${rupees(sum(paidClaims))}`}>
          {paidClaims.length
            ? <PanelTable head={['Claim', 'Category', 'Amount']} rows={paidClaims.map((claim) => [`${claim.id} · ${claim.claimantName}`, claim.category, rupees(claim.amount)])} />
            : <PanelEmpty text="No claims have been paid yet." />}
        </PanelSection>
        <PanelSection title={`Paid bills · ${rupees(sum(paidBills))}`}>
          {paidBills.length
            ? <PanelTable head={['Bill', 'Paid on', 'Amount']} rows={paidBills.map((bill) => [`${bill.category} · ${bill.vendor}`, bill.paymentDate || '—', rupees(bill.amount)])} />
            : <PanelEmpty text="No bills have been paid yet." />}
        </PanelSection>
      </SidePanel>

      <SidePanel open={panel === 'OUTSTANDING'} onClose={close} title="Outstanding payables" description={`${rupees(outstandingTotal)} approved or due but not yet paid`}>
        <PanelSection title={`Approved claims to pay · ${rupees(sum(approvedClaims))}`}>
          {approvedClaims.length
            ? <PanelTable head={['Claim', 'Category', 'Amount']} rows={approvedClaims.map((claim) => [`${claim.id} · ${claim.claimantName}`, claim.category, rupees(claim.amount)])} />
            : <PanelEmpty text="No approved claims are waiting for payment." />}
        </PanelSection>
        <PanelSection title={`Unpaid bills · ${rupees(unpaidTotal)}`}>
          {unpaidBills.length
            ? <PanelTable head={['Bill', 'Due', 'Amount']} rows={unpaidBills.map((bill) => [`${bill.category} · ${bill.vendor}`, bill.dueDate, rupees(bill.amount)])} />
            : <PanelEmpty text="No bills are awaiting payment." />}
        </PanelSection>
      </SidePanel>

      <SidePanel open={panel === 'UNPAID'} onClose={close} title="Unpaid bills" description="Sorted by due date; overdue bills are flagged">
        {unpaidBills.length ? (
          <PanelTable
            head={['Bill', 'Due', 'Amount']}
            rows={unpaidBills.map((bill) => {
              const days = daysUntil(bill.dueDate, today);
              const overdue = bill.paymentStatus === 'Overdue' || days < 0;
              return [
                <span key="bill" className="flex flex-col"><span className="text-slate-900 dark:text-white">{bill.category}</span><span className="text-[11px] text-slate-500">{bill.vendor} · {bill.frequency}</span></span>,
                <span key="due" className="flex flex-col items-end"><span>{bill.dueDate}</span><span className={`text-[11px] font-medium ${overdue ? 'text-rose-600 dark:text-rose-300' : days <= 5 ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500'}`}>{overdue && days >= 0 ? 'Overdue' : dueLabel(days)}</span></span>,
                rupees(bill.amount),
              ];
            })}
            foot={['Total', '', rupees(unpaidTotal)]}
          />
        ) : <PanelEmpty text="No bills are awaiting payment." />}
      </SidePanel>

      <SidePanel open={panel === 'CLAIMS'} onClose={close} title="Claims recorded" description="Claims by status. Choose a status to open the Claims tab filtered to it.">
        <ul className="space-y-2">
          {statusCounts.map((entry) => (
            <li key={entry.status}>
              <button
                type="button"
                disabled={!entry.count}
                onClick={() => { close(); onOpenClaims(entry.status); }}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3 text-left text-sm transition-colors hover:border-primary/40 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-default disabled:opacity-50 disabled:hover:border-slate-200 disabled:hover:bg-transparent dark:border-slate-800 dark:hover:bg-slate-800/60"
              >
                <span className="flex items-center gap-2 text-slate-800 dark:text-slate-200"><span className={`h-2.5 w-2.5 rounded-full ${CLAIM_DOT[entry.status]}`} aria-hidden="true" />{entry.status}</span>
                <span className="tabular-nums text-slate-600 dark:text-slate-300">{entry.count} · {rupees(entry.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => { close(); onOpenClaims(null); }} className="mt-4 text-xs font-semibold text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">View all claims</button>
      </SidePanel>
    </>
  );
}
