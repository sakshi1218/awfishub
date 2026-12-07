'use client';

import React, { useEffect, useState } from 'react';
import { ArrowUpRight, CalendarDays, CirclePlay, Cpu, GraduationCap, Lightbulb, Search, Users, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { FOUNDER_PILLARS } from '@/data/mock/founderPillars';
import { useDashboardEntrance } from '@/components/layout/DashboardEntranceContext';
import VerticalDetailView from './VerticalDetailView';
import HomeSpotlight from './HomeSpotlight';

const founderPillars = [
  {
    id: 'education',
    title: 'Education',
    description: 'Learning, institutions, and student outcomes.',
    icon: GraduationCap,
  },
  {
    id: 'innovation',
    title: 'Innovation',
    description: 'Ideas, partnerships, and ventures in motion.',
    icon: Lightbulb,
  },
  {
    id: 'ai-it-solutions',
    title: 'AI & IT Solutions',
    description: 'Technology, products, and intelligent systems.',
    icon: Cpu,
  },
] as const;

// Softer accent beams for light mode.
const LIGHT_SPOTLIGHT = {
  gradientFirst: 'radial-gradient(68.54% 68.72% at 55.02% 31.46%, rgb(var(--accent-rgb) / 14%) 0, rgb(var(--accent-rgb) / 5%) 50%, rgb(var(--accent-rgb) / 0%) 80%)',
  gradientSecond: 'radial-gradient(50% 50% at 50% 50%, rgb(var(--accent-rgb) / 10%) 0, rgb(var(--accent-rgb) / 4%) 80%, transparent 100%)',
  gradientThird: 'radial-gradient(50% 50% at 50% 50%, rgb(var(--accent-rgb) / 8%) 0, rgb(var(--accent-rgb) / 3%) 80%, transparent 100%)',
};

export default function FounderDashboard() {
  const [selectedVertical, setSelectedVertical] = useState<string | null>(null);
  const playDashboardEntrance = useDashboardEntrance();
  const router = useRouter();
  const { currentEmployee, darkMode } = useApp();

  useEffect(() => {
    const handleOpenVertical = (event: Event) => {
      const verticalId = (event as CustomEvent<string>).detail;
      if (verticalId && FOUNDER_PILLARS[verticalId]) setSelectedVertical(verticalId);
    };

    window.addEventListener('founder:open-vertical', handleOpenVertical);

    const pendingVertical = sessionStorage.getItem('founder:pending-vertical');
    if (pendingVertical) {
      sessionStorage.removeItem('founder:pending-vertical');
      if (FOUNDER_PILLARS[pendingVertical]) setSelectedVertical(pendingVertical);
    }
    return () => window.removeEventListener('founder:open-vertical', handleOpenVertical);
  }, []);

  if (selectedVertical && FOUNDER_PILLARS[selectedVertical]) {
    return (
      <VerticalDetailView
        pillar={FOUNDER_PILLARS[selectedVertical]}
        onBack={() => setSelectedVertical(null)}
      />
    );
  }

  const openPillar = (pillarId: (typeof founderPillars)[number]['id']) => {
    if (pillarId === 'education') {
      router.push('/tasks?view=education');
      return;
    }

    window.dispatchEvent(new CustomEvent('founder:open-vertical', { detail: pillarId }));
  };

  return (
    <div className={`founder-home founder-home-spotlit${playDashboardEntrance ? ' dashboard-entrance-active' : ''}`}>
      <div className="founder-home-grid" aria-hidden="true" />
      <HomeSpotlight {...(darkMode ? {} : LIGHT_SPOTLIGHT)} />
      <header className="founder-home-intro dashboard-entrance-welcome">
        <span className="founder-home-eyebrow">AWFIS HUB · EXECUTIVE WORKSPACE</span>
        <h1>Welcome back, {currentEmployee.name}</h1>
        <p>Explore the teams and ideas shaping what comes next.</p>
      </header>

      <div className="founder-pillar-grid" aria-label="Company pillars">
        <span className="founder-connection founder-connection-one" aria-hidden="true" />
        <span className="founder-connection founder-connection-two" aria-hidden="true" />
        {founderPillars.map(({ id, title, description, icon: Icon }, index) => (
          <button
            key={id}
            type="button"
            className={`founder-pillar-card founder-pillar-card-${index + 1}`}
            onClick={() => openPillar(id)}
          >
            <span className="founder-pillar-icon"><Icon aria-hidden="true" /></span>
            <span className="founder-pillar-copy">
              <span className="founder-pillar-title">{title}</span>
              <span className="founder-pillar-description">{description}</span>
            </span>
            <ArrowUpRight className="founder-pillar-arrow" aria-hidden="true" />
          </button>
        ))}
      </div>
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
  return <section className="space-y-4 rounded-3xl border p-5 shadow-sm border-accent/30 bg-surface sm:p-6"><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-accent">Founder dashboard</p><h2 className="mt-1 text-xl font-black text-text">Podcast Overview</h2><p className="mt-1 text-xs text-muted">Monitor podcast sessions, guests, recording progress and published content.</p></div><span className="rounded-full px-3 py-1.5 text-[10px] font-bold bg-accent-soft text-accent">Executive view</span></div><div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{kpis.map(([label, value]) => <div key={String(label)} className="rounded-2xl border p-3 border-border bg-surface"><p className="text-[10px] font-semibold text-muted">{label}</p><p className="mt-1 text-lg font-black text-text">{value}</p></div>)}</div><div className="flex flex-wrap items-center gap-2 border-b pb-3 border-border">{(['Ongoing', 'Upcoming', 'Completed'] as const).map((item) => <button key={item} type="button" onClick={() => setTab(item)} className={`rounded-xl px-4 py-2 text-xs font-bold ${tab === item ? 'bg-accent text-accent-contrast' : 'text-text hover:bg-surface-2'}`}>{item}</button>)}<div className="ml-auto flex flex-wrap gap-2"><label className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs border-border"><Search className="h-3.5 w-3.5 text-muted" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search guest or topic" className="w-36 bg-transparent outline-none" /></label><select value={organization} onChange={(event) => setOrganization(event.target.value)} className="rounded-xl border px-3 py-2 text-xs border-border bg-surface"><option>All organizations</option>{organizations.map((item) => <option key={item}>{item}</option>)}</select></div></div><div className="grid gap-3 lg:grid-cols-2">{filtered.map((record) => <article key={record.id} className="rounded-2xl border p-4 border-border"><div className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-bold text-text">{record.topic}</h3><p className="mt-1 text-xs text-muted">{record.guestName} · {record.designation}</p></div><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${tab === 'Ongoing' ? 'bg-warning/15 text-warning' : tab === 'Upcoming' ? 'bg-accent-soft text-accent' : 'bg-success/15 text-success'}`}>{tab}</span></div><p className="mt-3 text-xs leading-5 text-text">{record.summary}</p><div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-muted"><p><Users className="mr-1 inline h-3.5 w-3.5" />{record.organization}</p><p><CalendarDays className="mr-1 inline h-3.5 w-3.5" />{record.recordingDate}</p><p>Host: {record.presenter}</p><p>{tab === 'Completed' ? 'Video available' : 'Recording status: ' + record.stage}</p></div><div className="mt-4 flex gap-2"><button type="button" onClick={() => setSelectedGuest(record.guestName)} className="rounded-lg border px-3 py-1.5 text-[11px] font-bold border-border text-accent">Guest details</button>{tab === 'Completed' && <button type="button" onClick={() => setSelectedVideo(record.id)} className="rounded-lg bg-accent px-3 py-1.5 text-[11px] font-bold text-accent-contrast"><CirclePlay className="mr-1 inline h-3.5 w-3.5" />Play video</button>}</div></article>)}{filtered.length === 0 && <p className="py-8 text-center text-xs text-muted lg:col-span-2">No podcasts match the selected filters.</p>}</div>{(selectedGuestRecord || selectedVideoRecord) && <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/50 p-4" onMouseDown={() => { setSelectedGuest(null); setSelectedVideo(null); }}><div className="w-full max-w-lg rounded-2xl p-5 shadow-2xl bg-surface" onMouseDown={(event) => event.stopPropagation()}><div className="flex justify-between gap-3"><div><p className="text-[10px] font-bold uppercase text-accent">{selectedVideoRecord ? 'Video preview' : 'Guest profile'}</p><h3 className="mt-1 text-lg font-black">{selectedVideoRecord?.topic || selectedGuestRecord?.guestName}</h3></div><button type="button" onClick={() => { setSelectedGuest(null); setSelectedVideo(null); }}><X className="h-5 w-5 text-muted" /></button></div>{selectedVideoRecord ? <div className="mt-5 rounded-xl bg-surface-2 p-10 text-center text-text"><CirclePlay className="mx-auto h-12 w-12 text-accent" /><p className="mt-3 text-xs">Mock video preview</p><p className="mt-1 text-[10px] text-muted">Add a valid preview URL to enable playback.</p></div> : <div className="mt-5 space-y-3 text-xs"><p><b>Guest:</b> {selectedGuestRecord?.guestName}</p><p><b>Designation:</b> {selectedGuestRecord?.designation}</p><p><b>Organization:</b> {selectedGuestRecord?.organization}</p><p><b>Location:</b> {selectedGuestRecord?.location}</p><p><b>Industry:</b> {selectedGuestRecord?.industry}</p><p><b>Host:</b> {selectedGuestRecord?.presenter}</p><p><b>Associated episode:</b> {selectedGuestRecord?.topic}</p></div>}</div></div>}</section>;
}
