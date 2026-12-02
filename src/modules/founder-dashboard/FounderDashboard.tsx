'use client';

import React, { useState } from 'react';
import { CalendarDays, CirclePlay, ArrowRight, BadgeDollarSign, Code2, Film, Mic, Search, Users, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { FOUNDER_PILLARS } from '@/data/mock/founderPillars';
import VerticalDetailView from './VerticalDetailView';

export default function FounderDashboard() {
  const [selectedVertical, setSelectedVertical] = useState<string | null>(null);
  const router = useRouter();
  if (selectedVertical && FOUNDER_PILLARS[selectedVertical]) {
    return (
      <VerticalDetailView
        pillar={FOUNDER_PILLARS[selectedVertical]}
        onBack={() => setSelectedVertical(null)}
      />
    );
  }

  const pillarsList = [
    FOUNDER_PILLARS['education'],
    FOUNDER_PILLARS['innovation'],
    FOUNDER_PILLARS['ai-it-solutions'],
  ];
  const otherModules = [
    { name: 'MEDIA', description: 'Manage media campaigns, content and brand activity.', href: '/media', icon: Film, openLabel: 'Media' },
    { name: 'SALES', description: 'Manage sales activity, client relationships and performance.', href: '/sales', icon: BadgeDollarSign, openLabel: 'Sales' },
    { name: 'TECHNICAL TEAM', description: 'Manage technical projects, development and team work.', href: '/technical/dashboard', icon: Code2, openLabel: 'Technical Team' },
    { name: 'ACCOUNTS', description: 'Manage finance and accounts workflows.', href: '/accounts', icon: BadgeDollarSign, openLabel: 'Accounts' },
    { name: 'PODCAST', description: 'Manage podcast episodes, guests and publishing workflows.', href: '/podcast', icon: Mic, openLabel: 'Podcast' },
  ];

  return (
    <div className="w-full space-y-8 sm:space-y-10 py-3 sm:py-6">
      {/* Executive Welcome Header */}
      <header className="space-y-1.5 text-left">
        <h1 className="text-2xl sm:text-3xl lg:text-[34px] font-bold tracking-tight text-slate-900 dark:text-white">
          Welcome Back, Founder!
        </h1>
        <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400">
          Manage all three business verticals from one central workspace.
        </p>
      </header>

      {/* Exactly Three Main Company Pillars in a single horizontal row on desktop */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-7 items-stretch">
        {pillarsList.map((pillar) => {
          return (
            <div
              key={pillar.id}
              onClick={() => {
                if (pillar.id === 'education') {
                  router.push('/tasks');
                  return;
                }
                setSelectedVertical(pillar.id);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (pillar.id === 'education') {
                    router.push('/tasks');
                    return;
                  }
                  setSelectedVertical(pillar.id);
                }
              }}
              className="group text-left p-7 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141824] shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-lg hover:border-slate-400 dark:hover:border-slate-600 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-white"
            >
              <div>
                {/* Vertical Name */}
                <div className="flex items-center justify-between">
                  <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    {pillar.name}
                  </h2>
                </div>

                {/* Short Description */}
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed min-h-[42px]">
                  {pillar.description}
                </p>

              </div>

              {/* Simple Text Link at the bottom */}
              <div className="mt-8 pt-4 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors flex items-center gap-1.5">
                  Open {pillar.name === 'AI IT SOLUTIONS' ? 'AI IT Solutions' : pillar.name.charAt(0) + pillar.name.slice(1).toLowerCase()}
                </span>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 group-hover:translate-x-1 transition-all" />
              </div>
            </div>
          );
        })}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Other Department
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-7 items-stretch">
          {otherModules.map((module) => {
            const Icon = module.icon;
            return (
              <button
                key={module.href}
                type="button"
                onClick={() => router.push(module.href)}
                className="group text-left p-7 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141824] shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-lg hover:border-slate-400 dark:hover:border-slate-600 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-white"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-xl sm:text-[22px] font-bold tracking-tight text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      {module.name}
                    </h3>
                    <Icon className="w-5 h-5 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors" />
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed min-h-[42px]">
                    {module.description}
                  </p>
                </div>
                <div className="mt-8 pt-4 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    Open {module.openLabel}
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 group-hover:translate-x-1 transition-all" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

    </div>
  );
}

function PodcastOverview() {
  const { podcasts } = useApp();
  const [tab, setTab] = useState<'Ongoing' | 'Upcoming' | 'Completed'>('Ongoing');
  const [query, setQuery] = useState('');
  const [organization, setOrganization] = useState('All organizations');
  const [selectedGuest, setSelectedGuest] = useState<string | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<string | null>(null);
  const enrich = (episode: typeof podcasts[number]) => ({
    ...episode,
    organization: episode.guestInstitution || 'Institution not provided',
    location: 'India',
    industry: 'Technology & Education',
    designation: 'Industry expert',
    summary: episode.summary || `A founder-focused conversation about ${episode.topic.toLowerCase()}.`,
  });
  const records = podcasts.map(enrich);
  const organizations = Array.from(new Set(records.map((record) => record.organization)));
  const filtered = records.filter((record) => {
    const matchesTab = tab === 'Ongoing' ? record.stage === 'Ongoing' : tab === 'Upcoming' ? record.stage === 'Upcoming' : record.stage === 'Done';
    const matchesQuery = `${record.topic} ${record.guestName}`.toLowerCase().includes(query.toLowerCase());
    return matchesTab && matchesQuery && (organization === 'All organizations' || record.organization === organization);
  });
  const selectedGuestRecord = selectedGuest ? records.find((record) => record.guestName === selectedGuest) : null;
  const selectedVideoRecord = selectedVideo ? records.find((record) => record.id === selectedVideo) : null;
  const kpis = [
    ['Total Podcasts', records.length], ['Ongoing Podcasts', records.filter((record) => record.stage === 'Ongoing').length], ['Upcoming Podcasts', records.filter((record) => record.stage === 'Upcoming').length], ['Completed Podcasts', records.filter((record) => record.stage === 'Done').length], ['Total Guests', new Set(records.map((record) => record.guestName)).size], ['Recording Duration', '—'],
  ];
  return <section className="space-y-4 rounded-3xl border border-violet-100 bg-white p-5 shadow-sm dark:border-violet-900/40 dark:bg-[#141824] sm:p-6"><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-violet-600">Founder dashboard</p><h2 className="mt-1 text-xl font-black text-slate-900 dark:text-white">Podcast Overview</h2><p className="mt-1 text-xs text-slate-500">Monitor podcast sessions, guests, recording progress and published content.</p></div><span className="rounded-full bg-violet-50 px-3 py-1.5 text-[10px] font-bold text-violet-700 dark:bg-violet-950/40 dark:text-violet-300">Executive view</span></div><div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{kpis.map(([label, value]) => <div key={String(label)} className="rounded-2xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900"><p className="text-[10px] font-semibold text-slate-500">{label}</p><p className="mt-1 text-lg font-black text-slate-900 dark:text-white">{value}</p></div>)}</div><div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">{(['Ongoing', 'Upcoming', 'Completed'] as const).map((item) => <button key={item} type="button" onClick={() => setTab(item)} className={`rounded-xl px-4 py-2 text-xs font-bold ${tab === item ? 'bg-violet-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>{item}</button>)}<div className="ml-auto flex flex-wrap gap-2"><label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700"><Search className="h-3.5 w-3.5 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search guest or topic" className="w-36 bg-transparent outline-none" /></label><select value={organization} onChange={(event) => setOrganization(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"><option>All organizations</option>{organizations.map((item) => <option key={item}>{item}</option>)}</select></div></div><div className="grid gap-3 lg:grid-cols-2">{filtered.map((record) => <article key={record.id} className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800"><div className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-bold text-slate-900 dark:text-white">{record.topic}</h3><p className="mt-1 text-xs text-slate-500">{record.guestName} · {record.designation}</p></div><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${tab === 'Ongoing' ? 'bg-amber-50 text-amber-700' : tab === 'Upcoming' ? 'bg-indigo-50 text-indigo-700' : 'bg-emerald-50 text-emerald-700'}`}>{tab}</span></div><p className="mt-3 text-xs leading-5 text-slate-600 dark:text-slate-300">{record.summary}</p><div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-slate-500"><p><Users className="mr-1 inline h-3.5 w-3.5" />{record.organization}</p><p><CalendarDays className="mr-1 inline h-3.5 w-3.5" />{record.recordingDate}</p><p>Host: {record.presenter}</p><p>{tab === 'Completed' ? 'Video available' : 'Recording status: ' + record.stage}</p></div><div className="mt-4 flex gap-2"><button type="button" onClick={() => setSelectedGuest(record.guestName)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-bold text-violet-700 dark:border-slate-700 dark:text-violet-300">Guest details</button>{tab === 'Completed' && <button type="button" onClick={() => setSelectedVideo(record.id)} className="rounded-lg bg-violet-600 px-3 py-1.5 text-[11px] font-bold text-white"><CirclePlay className="mr-1 inline h-3.5 w-3.5" />Play video</button>}</div></article>)}{filtered.length === 0 && <p className="py-8 text-center text-xs text-slate-500 lg:col-span-2">No podcasts match the selected filters.</p>}</div>{(selectedGuestRecord || selectedVideoRecord) && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={() => { setSelectedGuest(null); setSelectedVideo(null); }}><div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900" onMouseDown={(event) => event.stopPropagation()}><div className="flex justify-between gap-3"><div><p className="text-[10px] font-bold uppercase text-violet-600">{selectedVideoRecord ? 'Video preview' : 'Guest profile'}</p><h3 className="mt-1 text-lg font-black">{selectedVideoRecord?.topic || selectedGuestRecord?.guestName}</h3></div><button type="button" onClick={() => { setSelectedGuest(null); setSelectedVideo(null); }}><X className="h-5 w-5 text-slate-400" /></button></div>{selectedVideoRecord ? <div className="mt-5 rounded-xl bg-slate-950 p-10 text-center text-white"><CirclePlay className="mx-auto h-12 w-12 text-violet-300" /><p className="mt-3 text-xs">Mock video preview</p><p className="mt-1 text-[10px] text-slate-400">Add a valid preview URL to enable playback.</p></div> : <div className="mt-5 space-y-3 text-xs"><p><b>Guest:</b> {selectedGuestRecord?.guestName}</p><p><b>Designation:</b> {selectedGuestRecord?.designation}</p><p><b>Organization:</b> {selectedGuestRecord?.organization}</p><p><b>Location:</b> {selectedGuestRecord?.location}</p><p><b>Industry:</b> {selectedGuestRecord?.industry}</p><p><b>Host:</b> {selectedGuestRecord?.presenter}</p><p><b>Associated episode:</b> {selectedGuestRecord?.topic}</p></div>}</div></div>}</section>;
}
