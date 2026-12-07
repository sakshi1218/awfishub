'use client';

import React, { useState } from 'react';
import {
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  ChevronDown,
  MapPin,
  Users,
} from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import PlacementOverviewKpis from '@/components/placement/PlacementOverviewKpis';
import { trackSpotlight } from '@/components/ui/KpiCard';
import { SidePanel } from '@/components/ui/SidePanel';
import {
  MOCK_PLACEMENT_DRIVES,
  MOCK_RECRUITMENT_CANDIDATES,
} from '@/data/mock/placementDrives';

type PlacementTab = 'drives' | 'students';

function daysFromToday(date: string) {
  const now = new Date();
  const [y, m, d] = date.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
}

function relativeDays(days: number) {
  if (days === 0) return 'today';
  if (days > 0) return `in ${days} ${days === 1 ? 'day' : 'days'}`;
  return `${-days} ${days === -1 ? 'day' : 'days'} ago`;
}

const statusVariant = (status: string) => {
  if (status === 'Open' || status === 'Ready to shortlist') return 'success';
  if (status === 'Screening' || status === 'Interviewing') return 'warning';
  if (status === 'Offer received') return 'info';
  return 'default';
};

export default function PlacementDrivesPage() {
  const [activeTab, setActiveTab] = useState<PlacementTab>('drives');
  const [selectedDrive, setSelectedDrive] = useState<(typeof MOCK_PLACEMENT_DRIVES)[number] | null>(null);
  const [showTeamMembers, setShowTeamMembers] = useState(false);
  const [offersOnly, setOffersOnly] = useState(false);
  // Panel open state is separate so the drive's content stays rendered during the close animation.
  const [driveOpen, setDriveOpen] = useState(false);
  const openDrive = (drive: (typeof MOCK_PLACEMENT_DRIVES)[number]) => { setShowTeamMembers(false); setSelectedDrive(drive); setDriveOpen(true); };

  return (
    <div className="placement-workspace space-y-5">
      <PageHeader
        title="Placement Drives"
        subtitle="Founder overview of hiring activity, student readiness, and placement outcomes."
        icon={BriefcaseBusiness}
        badge="Founder View"
      />

      <PlacementOverviewKpis
        drives={MOCK_PLACEMENT_DRIVES}
        candidates={MOCK_RECRUITMENT_CANDIDATES}
        onOpenOffers={() => { setOffersOnly(true); setActiveTab('students'); }}
      />

      <div className="flex gap-2 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => { setActiveTab('drives'); setOffersOnly(false); }}
          className={`border-b-2 px-4 py-2.5 text-sm font-bold transition-colors ${
            activeTab === 'drives'
              ? 'border-primary text-primary dark:text-primary'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
          aria-pressed={activeTab === 'drives'}
        >
          All Drives <span className="ml-1 text-xs opacity-70">{MOCK_PLACEMENT_DRIVES.length}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('students')}
          className={`border-b-2 px-4 py-2.5 text-sm font-bold transition-colors ${
            activeTab === 'students'
              ? 'border-primary text-primary dark:text-primary'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
          aria-pressed={activeTab === 'students'}
        >
          Recruit Students <span className="ml-1 text-xs opacity-70">{MOCK_RECRUITMENT_CANDIDATES.length}</span>
        </button>
      </div>

      {activeTab === 'drives' ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {MOCK_PLACEMENT_DRIVES.map((drive) => {
            const driveDays = daysFromToday(drive.driveDate);
            const deadlineDays = daysFromToday(drive.applicationDeadline);
            const completed = drive.status === 'Completed';
            return (
            <article
              key={drive.id}
              role="button"
              tabIndex={0}
              aria-haspopup="dialog"
              aria-label={`${drive.company}, ${drive.role}. ${drive.status}. Open drive details.`}
              onClick={() => openDrive(drive)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  openDrive(drive);
                }
              }}
              onPointerMove={trackSpotlight}
              className="kpi-card kpi-card-spotlight cursor-pointer rounded-2xl border border-border bg-card p-6 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-primary dark:bg-blue-950/40 dark:text-blue-300">
                    <Building2 className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-base font-bold text-slate-900 dark:text-white">{drive.company}</p>
                    <p className="mt-0.5 text-sm text-slate-700 dark:text-slate-300">{drive.role}</p>
                  </div>
                </div>
                <StatusBadge label={drive.status} variant={statusVariant(drive.status)} />
              </div>

              <p className="mt-4 text-xs text-muted-foreground">
                {completed ? `Drive held ${relativeDays(driveDays)}` : `Drive ${relativeDays(driveDays)}`}
                {' · '}
                {deadlineDays < 0 ? 'Applications closed' : <span className={deadlineDays <= 3 ? 'font-medium text-amber-700 dark:text-amber-300' : undefined}>Applications close {relativeDays(deadlineDays)}</span>}
              </p>

              <div className="mt-4 grid grid-cols-2 gap-y-3 text-sm text-slate-700 dark:text-slate-300">
                <div className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" /> {drive.location}
                </div>
                <div className="flex items-center gap-1.5">
                  <CalendarDays className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" /> Drive: {drive.driveDate}
                </div>
                <p><span className="text-slate-600 dark:text-slate-400">Package:</span> {drive.package}</p>
                <p><span className="text-slate-600 dark:text-slate-400">Applicants:</span> {drive.applicants} / {drive.openings} openings</p>
                <p className="col-span-2">
                  <span className="text-slate-600 dark:text-slate-400">External Organizer:</span> <b>{drive.externalContactName}</b> · {drive.company} <span className="text-sm text-slate-600 dark:text-slate-400">(Demo contact)</span>
                </p>
                <p className="col-span-2">
                  <span className="text-slate-600 dark:text-slate-400">Team Lead (MindLyftAI):</span> <b>{drive.coordinator}</b>
                </p>
              </div>

              <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                  Eligible programs · Apply by {drive.applicationDeadline}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {drive.eligiblePrograms.map((program) => (
                    <span key={program} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-muted dark:text-slate-200">
                      {program}
                    </span>
                  ))}
                </div>
              </div>
            </article>
            );
          })}
          <SidePanel
            open={driveOpen && Boolean(selectedDrive)}
            onClose={() => { setDriveOpen(false); setShowTeamMembers(false); }}
            title={selectedDrive?.company ?? 'Drive details'}
            description={selectedDrive?.role}
          >
          {selectedDrive && (
              <section>
                <div className="grid grid-cols-1 gap-3 text-sm text-slate-700 dark:text-slate-300 sm:grid-cols-2">
                  <p><span className="text-slate-600 dark:text-slate-400">Status:</span> {selectedDrive.status}</p>
                  <p><span className="text-slate-600 dark:text-slate-400">Location:</span> {selectedDrive.location}</p>
                  <p><span className="text-slate-600 dark:text-slate-400">Drive date:</span> {selectedDrive.driveDate}</p>
                  <p><span className="text-slate-600 dark:text-slate-400">Package:</span> {selectedDrive.package}</p>
                  <p><span className="text-slate-600 dark:text-slate-400">Applicants:</span> {selectedDrive.applicants} / {selectedDrive.openings} openings</p>
                  <p><span className="text-slate-600 dark:text-slate-400">External Organizer:</span> <b>{selectedDrive.externalContactName}</b> · {selectedDrive.company} <span className="text-sm text-slate-600 dark:text-slate-400">(Demo contact)</span></p>
                  <p><span className="text-slate-600 dark:text-slate-400">Team Lead (MindLyftAI):</span> <b>{selectedDrive.coordinator}</b></p>
                  <p><span className="text-slate-600 dark:text-slate-400">Application deadline:</span> {selectedDrive.applicationDeadline}</p>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Team members</h3>
                        <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">{selectedDrive.teamMembers.length} assigned members</p>
                      </div>
                      <button
                        type="button"
                        aria-expanded={showTeamMembers}
                        onClick={() => setShowTeamMembers((current) => !current)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70"
                      >
                        <Users className="h-3.5 w-3.5" />
                        {showTeamMembers ? 'Hide team' : 'View team'}
                        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showTeamMembers ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                    {showTeamMembers && (
                      <ul aria-label="Placement drive team members" className="mt-3 grid gap-2">
                        {selectedDrive.teamMembers.map((member) => (
                          <li
                            key={member}
                            className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm dark:border-slate-800 dark:bg-slate-800/40"
                          >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                              {member.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()}
                            </span>
                            <span className="min-w-0 flex-1 truncate font-medium text-slate-700 dark:text-slate-200">{member}</span>
                            {member === selectedDrive.coordinator && (
                              <span className="shrink-0 rounded-full bg-indigo-100 px-2 py-1 text-xs font-bold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                                Team Lead
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Assets</h3>
                    <ul className="mt-2 space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                      {selectedDrive.assets.map((asset) => <li key={asset}>{asset}</li>)}
                    </ul>
                  </div>
                </div>

                <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">Eligible programs</h3>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedDrive.eligiblePrograms.map((program) => (
                      <span key={program} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-muted dark:text-slate-200">
                        {program}
                      </span>
                    ))}
                  </div>
                </div>
              </section>
          )}
          </SidePanel>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-card">
          <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Placement-ready students</h2>
            <p className="mt-1 text-xs text-slate-500">Sample candidate pool and recruitment pipeline status.</p>
          </div>
          {offersOnly && <div className="flex flex-wrap items-center gap-2 px-5 pt-4 text-xs"><span className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1 font-medium">Showing offers received only</span><button type="button" onClick={() => setOffersOnly(false)} className="rounded px-1 font-semibold text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">Show all</button></div>}
          {offersOnly && !MOCK_RECRUITMENT_CANDIDATES.some((candidate) => candidate.status === 'Offer received') && <p className="px-5 py-8 text-center text-sm text-muted-foreground">No students have received an offer yet.</p>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-bold uppercase text-slate-500 dark:bg-muted/60">
                <tr>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-5 py-3">Program & College</th>
                  <th className="px-5 py-3">Skills</th>
                  <th className="px-5 py-3">Readiness</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {MOCK_RECRUITMENT_CANDIDATES.filter((candidate) => !offersOnly || candidate.status === 'Offer received').map((candidate) => (
                  <tr key={candidate.id}>
                    <td className="px-5 py-3.5">
                      <p className="font-bold text-slate-900 dark:text-white">{candidate.name}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-slate-400">{candidate.id}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-700 dark:text-slate-200">{candidate.program}</p>
                      <p className="mt-0.5 text-[10px] text-slate-500">{candidate.college}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap gap-1">
                        {candidate.skills.map((skill) => (
                          <span key={skill} className="rounded-md bg-slate-100 px-1.5 py-1 text-[10px] text-slate-600 dark:bg-muted dark:text-slate-300">{skill}</span>
                        ))}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 dark:bg-muted">
                          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${candidate.readiness}%` }} />
                        </div>
                        <span className="font-bold text-slate-700 dark:text-slate-200">{candidate.readiness}%</span>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge label={candidate.status} variant={statusVariant(candidate.status)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
