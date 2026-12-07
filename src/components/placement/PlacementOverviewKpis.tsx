'use client';

import React, { useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { BriefcaseBusiness, GraduationCap, Users } from 'lucide-react';
import { CountUp, KpiCard } from '@/components/ui/KpiCard';
import { PanelEmpty, PanelSection, PanelTable, SidePanel } from '@/components/ui/SidePanel';

export type KpiDrive = {
  id: string;
  company: string;
  role: string;
  status: string;
  driveDate: string;
  applicationDeadline: string;
  applicants: number;
  openings: number;
};
export type KpiCandidate = { id: string; name: string; program: string; status: string };

type PanelKey = 'ACTIVE' | 'APPLICANTS';

const SEGMENT_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

function driveDot(status: string) {
  if (status === 'Open') return 'bg-emerald-500';
  if (status === 'Screening') return 'bg-amber-500';
  return 'bg-stone-400';
}

function daysUntil(date: string, today: Date) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const [y, m, d] = date.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d).getTime() - start.getTime()) / 86_400_000);
}

function whenLabel(days: number) {
  if (days < 0) return `${-days} ${days === -1 ? 'day' : 'days'} ago`;
  if (days === 0) return 'today';
  return `in ${days} ${days === 1 ? 'day' : 'days'}`;
}

export default function PlacementOverviewKpis({ drives, candidates, onOpenOffers }: {
  drives: KpiDrive[];
  candidates: KpiCandidate[];
  onOpenOffers: () => void;
}) {
  const reduceMotion = Boolean(useReducedMotion());
  const [panel, setPanel] = useState<PanelKey | null>(null);
  const close = () => setPanel(null);
  const today = new Date();

  const activeDrives = drives.filter((drive) => drive.status !== 'Completed').sort((a, b) => a.driveDate.localeCompare(b.driveDate));
  const totalApplicants = drives.reduce((total, drive) => total + drive.applicants, 0);
  const totalOpenings = drives.reduce((total, drive) => total + drive.openings, 0);
  const offers = candidates.filter((candidate) => candidate.status === 'Offer received');
  const nextDrive = activeDrives.find((drive) => daysUntil(drive.driveDate, today) >= 0);
  const byApplicants = [...drives].sort((a, b) => b.applicants - a.applicants);
  const pipeline = Array.from(candidates.reduce((counts, candidate) => counts.set(candidate.status, (counts.get(candidate.status) || 0) + 1), new Map<string, number>()));

  const icon = (Icon: React.ElementType) => <Icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />;

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
        <KpiCard
          label="Active Drives"
          ariaLabel={`Active drives ${activeDrives.length}. Open the list of open and screening drives.`}
          value={<CountUp value={activeDrives.length} reduceMotion={reduceMotion} />}
          subtitle={nextDrive ? <span title={nextDrive.company}>Next: {nextDrive.company} {whenLabel(daysUntil(nextDrive.driveDate, today))}</span> : 'No upcoming drive dates'}
          icon={icon(BriefcaseBusiness)}
          onClick={() => setPanel('ACTIVE')}
          visual={drives.length > 0 && (
            <div className="flex items-center gap-2">
              {drives.map((drive) => <span key={drive.id} title={`${drive.company}: ${drive.status}`} className={`h-2 w-2 rounded-full ${driveDot(drive.status)}`} />)}
              <span className="sr-only">{drives.map((drive) => `${drive.company}: ${drive.status}`).join(', ')}</span>
            </div>
          )}
        />
        <KpiCard
          label="Total Applicants"
          ariaLabel={`Total applicants ${totalApplicants} for ${totalOpenings} openings. Open applicants per drive.`}
          value={<CountUp value={totalApplicants} reduceMotion={reduceMotion} />}
          subtitle={`For ${totalOpenings.toLocaleString('en-IN')} openings across ${drives.length} drives`}
          icon={icon(Users)}
          onClick={() => setPanel('APPLICANTS')}
          visual={totalApplicants > 0 && (
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
              {byApplicants.map((drive, index) => <span key={drive.id} style={{ width: `${(drive.applicants / totalApplicants) * 100}%`, backgroundColor: SEGMENT_COLORS[index % SEGMENT_COLORS.length] }} />)}
            </div>
          )}
        />
        <KpiCard
          label="Offers Received"
          ariaLabel={`Offers received ${offers.length}. Open Recruit Students filtered to offers.`}
          value={<CountUp value={offers.length} reduceMotion={reduceMotion} />}
          subtitle={offers.length ? `${offers.map((candidate) => candidate.name).join(', ')}` : 'No offers in the candidate pool yet'}
          icon={icon(GraduationCap)}
          onClick={onOpenOffers}
          visual={candidates.length > 0 && (
            <p className="text-xs text-muted-foreground">{offers.length} of {candidates.length} candidates · {pipeline.map(([status, count]) => `${count} ${status.toLowerCase()}`).join(' · ')}</p>
          )}
        />
      </div>

      <SidePanel open={panel === 'ACTIVE'} onClose={close} title="Active drives" description="Open or screening drives, soonest first">
        {activeDrives.length ? (
          <ul className="space-y-4">
            {activeDrives.map((drive) => {
              const driveDays = daysUntil(drive.driveDate, today);
              const deadlineDays = daysUntil(drive.applicationDeadline, today);
              return (
                <li key={drive.id} className="rounded-xl border border-border p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">{drive.company}</p>
                      <p className="truncate text-xs text-muted-foreground">{drive.role}</p>
                    </div>
                    <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground"><span className={`h-2 w-2 rounded-full ${driveDot(drive.status)}`} aria-hidden="true" />{drive.status}</span>
                  </div>
                  <dl className="mt-4 grid grid-cols-3 gap-2 text-xs">
                    <div><dt className="text-muted-foreground">Drive</dt><dd className="mt-1 tabular-nums text-foreground">{drive.driveDate}<span className="block text-muted-foreground">{whenLabel(driveDays)}</span></dd></div>
                    <div><dt className="text-muted-foreground">Apply by</dt><dd className={`mt-1 tabular-nums ${deadlineDays < 0 ? 'text-muted-foreground' : 'text-foreground'}`}>{drive.applicationDeadline}<span className="block">{deadlineDays < 0 ? 'Closed' : whenLabel(deadlineDays)}</span></dd></div>
                    <div><dt className="text-muted-foreground">Applicants</dt><dd className="mt-1 tabular-nums text-foreground">{drive.applicants} / {drive.openings} openings</dd></div>
                  </dl>
                </li>
              );
            })}
          </ul>
        ) : <PanelEmpty text="No drives are open or screening right now." />}
      </SidePanel>

      <SidePanel open={panel === 'APPLICANTS'} onClose={close} title="Total applicants" description={`${totalApplicants.toLocaleString('en-IN')} applicants for ${totalOpenings.toLocaleString('en-IN')} openings`}>
        <PanelSection title="By drive">
          {drives.length ? (
            <PanelTable
              head={['Drive', 'Applicants', 'Openings', 'Per opening']}
              rows={byApplicants.map((drive) => [
                <span key="d" className="flex flex-col"><span className="text-foreground">{drive.company}</span><span className="text-xs text-muted-foreground">{drive.status}</span></span>,
                drive.applicants.toLocaleString('en-IN'),
                drive.openings.toLocaleString('en-IN'),
                drive.openings ? (drive.applicants / drive.openings).toFixed(1) : '—',
              ])}
              foot={['Total', totalApplicants.toLocaleString('en-IN'), totalOpenings.toLocaleString('en-IN'), totalOpenings ? (totalApplicants / totalOpenings).toFixed(1) : '—']}
            />
          ) : <PanelEmpty text="No drives are listed yet." />}
        </PanelSection>
      </SidePanel>
    </>
  );
}
