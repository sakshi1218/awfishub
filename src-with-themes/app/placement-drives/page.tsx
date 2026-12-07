'use client';

import React, { useState } from 'react';
import {
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  ChevronDown,
  GraduationCap,
  MapPin,
  Users,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import {
  MOCK_PLACEMENT_DRIVES,
  MOCK_RECRUITMENT_CANDIDATES,
} from '@/data/mock/placementDrives';

type PlacementTab = 'drives' | 'students';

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
  const activeDrives = MOCK_PLACEMENT_DRIVES.filter((drive) => drive.status !== 'Completed').length;
  const totalApplicants = MOCK_PLACEMENT_DRIVES.reduce((total, drive) => total + drive.applicants, 0);
  const studentsWithOffers = MOCK_RECRUITMENT_CANDIDATES.filter((candidate) => candidate.status === 'Offer received').length;

  return (
    <div className="placement-workspace space-y-5">
      <PageHeader
        title="Placement Drives"
        subtitle="Founder overview of hiring activity, student readiness, and placement outcomes."
        icon={BriefcaseBusiness}
        badge="Founder View"
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { label: 'Active Drives', value: activeDrives, icon: BriefcaseBusiness, detail: 'Open or screening' },
          { label: 'Total Applicants', value: totalApplicants, icon: Users, detail: 'Across all listed drives' },
          { label: 'Offers Received', value: studentsWithOffers, icon: GraduationCap, detail: 'In this sample dataset' },
        ].map(({ label, value, icon: Icon, detail }) => (
          <div key={label} className="flex items-center gap-3 rounded-2xl border p-4 shadow-sm border-border bg-card">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-primary">
              <Icon className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-text">{label}</p>
              <p className="text-xl font-black text-text">{value}</p>
              <p className="text-xs text-text">{detail}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="flex gap-2 border-b border-border">
        <button
          type="button"
          onClick={() => setActiveTab('drives')}
          className={`border-b-2 px-4 py-2.5 text-sm font-bold transition-colors ${
            activeTab === 'drives'
              ? 'border-primary text-primary dark:text-primary'
              : 'border-transparent text-muted hover:text-text'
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
              : 'border-transparent text-muted hover:text-text'
          }`}
          aria-pressed={activeTab === 'students'}
        >
          Recruit Students <span className="ml-1 text-xs opacity-70">{MOCK_RECRUITMENT_CANDIDATES.length}</span>
        </button>
      </div>

      {activeTab === 'drives' ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {MOCK_PLACEMENT_DRIVES.map((drive) => (
            <article
              key={drive.id}
              role="button"
              tabIndex={0}
              aria-haspopup="dialog"
              onClick={() => {
                setShowTeamMembers(false);
                setSelectedDrive(drive);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setShowTeamMembers(false);
                  setSelectedDrive(drive);
                }
              }}
              className="cursor-pointer rounded-2xl border p-5 shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent border-border bg-card"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-info/15 text-info">
                    <Building2 className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-base font-bold text-text">{drive.company}</p>
                    <p className="mt-0.5 text-sm text-text">{drive.role}</p>
                  </div>
                </div>
                <StatusBadge label={drive.status} variant={statusVariant(drive.status)} />
              </div>

              <div className="mt-4 grid grid-cols-2 gap-y-3 text-sm text-text">
                <div className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-muted" /> {drive.location}
                </div>
                <div className="flex items-center gap-1.5">
                  <CalendarDays className="h-3.5 w-3.5 text-muted" /> Drive: {drive.driveDate}
                </div>
                <p><span className="text-muted">Package:</span> {drive.package}</p>
                <p><span className="text-muted">Applicants:</span> {drive.applicants} / {drive.openings} openings</p>
                <p className="col-span-2">
                  <span className="text-muted">External Organizer:</span> <b>{drive.externalContactName}</b> · {drive.company} <span className="text-sm text-muted">(Demo contact)</span>
                </p>
                <p className="col-span-2">
                  <span className="text-muted">Team Lead (MindLyftAI):</span> <b>{drive.coordinator}</b>
                </p>
              </div>

              <div className="mt-4 border-t pt-3 border-border">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-text">
                  Eligible programs · Apply by {drive.applicationDeadline}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {drive.eligiblePrograms.map((program) => (
                    <span key={program} className="rounded-full px-2.5 py-1 text-xs font-semibold bg-surface-2 text-text">
                      {program}
                    </span>
                  ))}
                </div>
              </div>
            </article>
          ))}
          {selectedDrive && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-bg/60 p-4 backdrop-blur-sm"
              onClick={() => {
                setShowTeamMembers(false);
                setSelectedDrive(null);
              }}
            >
              <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="placement-drive-dialog-title"
                onClick={(event) => event.stopPropagation()}
                className="w-full max-w-2xl rounded-2xl border p-5 shadow-2xl border-border bg-card"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 id="placement-drive-dialog-title" className="text-base font-bold text-text">
                      {selectedDrive.company}
                    </h2>
                    <p className="mt-1 text-sm text-text">{selectedDrive.role}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowTeamMembers(false);
                      setSelectedDrive(null);
                    }}
                    aria-label="Close drive details"
                    className="rounded-lg p-1.5 text-muted hover:bg-surface-2"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 text-sm text-text sm:grid-cols-2">
                  <p><span className="text-muted">Status:</span> {selectedDrive.status}</p>
                  <p><span className="text-muted">Location:</span> {selectedDrive.location}</p>
                  <p><span className="text-muted">Drive date:</span> {selectedDrive.driveDate}</p>
                  <p><span className="text-muted">Package:</span> {selectedDrive.package}</p>
                  <p><span className="text-muted">Applicants:</span> {selectedDrive.applicants} / {selectedDrive.openings} openings</p>
                  <p><span className="text-muted">External Organizer:</span> <b>{selectedDrive.externalContactName}</b> · {selectedDrive.company} <span className="text-sm text-muted">(Demo contact)</span></p>
                  <p><span className="text-muted">Team Lead (MindLyftAI):</span> <b>{selectedDrive.coordinator}</b></p>
                  <p><span className="text-muted">Application deadline:</span> {selectedDrive.applicationDeadline}</p>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-text">Team members</h3>
                        <p className="mt-0.5 text-xs text-text">{selectedDrive.teamMembers.length} assigned members</p>
                      </div>
                      <button
                        type="button"
                        aria-expanded={showTeamMembers}
                        onClick={() => setShowTeamMembers((current) => !current)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition border-accent/30 bg-accent-soft text-accent hover:bg-accent-soft"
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
                            className="flex min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm border-border bg-surface-2/40"
                          >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold bg-accent-soft text-accent">
                              {member.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()}
                            </span>
                            <span className="min-w-0 flex-1 truncate font-medium text-text">{member}</span>
                            {member === selectedDrive.coordinator && (
                              <span className="shrink-0 rounded-full px-2 py-1 text-xs font-bold bg-accent-soft text-accent">
                                Team Lead
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-text">Assets</h3>
                    <ul className="mt-2 space-y-1.5 text-sm text-text">
                      {selectedDrive.assets.map((asset) => <li key={asset}>{asset}</li>)}
                    </ul>
                  </div>
                </div>

                <div className="mt-4 border-t pt-3 border-border">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-text">Eligible programs</h3>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedDrive.eligiblePrograms.map((program) => (
                      <span key={program} className="rounded-full px-2.5 py-1 text-xs font-semibold bg-surface-2 text-text">
                        {program}
                      </span>
                    ))}
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border shadow-sm border-border bg-card">
          <div className="border-b px-5 py-4 border-border">
            <h2 className="text-sm font-bold text-text">Placement-ready students</h2>
            <p className="mt-1 text-xs text-muted">Sample candidate pool and recruitment pipeline status.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="text-[10px] font-bold uppercase text-muted bg-surface-2/60">
                <tr>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-5 py-3">Program & College</th>
                  <th className="px-5 py-3">Skills</th>
                  <th className="px-5 py-3">Readiness</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {MOCK_RECRUITMENT_CANDIDATES.map((candidate) => (
                  <tr key={candidate.id}>
                    <td className="px-5 py-3.5">
                      <p className="font-bold text-text">{candidate.name}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-muted">{candidate.id}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-text">{candidate.program}</p>
                      <p className="mt-0.5 text-[10px] text-muted">{candidate.college}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap gap-1">
                        {candidate.skills.map((skill) => (
                          <span key={skill} className="rounded-md px-1.5 py-1 text-[10px] bg-surface-2 text-text">{skill}</span>
                        ))}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2">
                          <div className="h-full rounded-full bg-success" style={{ width: `${candidate.readiness}%` }} />
                        </div>
                        <span className="font-bold text-text">{candidate.readiness}%</span>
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
