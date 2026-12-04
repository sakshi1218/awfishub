'use client';

import React, { useState } from 'react';
import { jsPDF } from 'jspdf';
import { CalendarDays, ChevronDown, Download, Lock, MapPin, Search, Users, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';

type DemoEquipmentItem = { name: string; quantity: number };
type DemoEventReport = { equipment: DemoEquipmentItem[]; revenue: number };

const DEMO_EVENT_REPORT_DATA: Record<string, DemoEventReport> = {
  'EVT-401': {
    equipment: [
      { name: 'Laptop / Demo Workstation', quantity: 8 },
      { name: 'Tablet', quantity: 12 },
      { name: 'Portable Display Monitor', quantity: 6 },
      { name: 'Wireless Microphone Kit', quantity: 4 },
      { name: 'Wi-Fi Router', quantity: 2 },
      { name: 'Barcode Scanner', quantity: 2 },
      { name: 'Power Extension Board', quantity: 6 },
      { name: 'Presentation Clicker', quantity: 2 },
    ],
    revenue: 1250000,
  },
  'EVT-402': {
    equipment: [
      { name: 'Laptop', quantity: 8 },
      { name: 'Projector', quantity: 2 },
      { name: 'Wireless Microphone Kit', quantity: 2 },
      { name: 'Video Camera', quantity: 2 },
      { name: 'Wi-Fi Router', quantity: 2 },
      { name: 'Power Extension Board', quantity: 12 },
    ],
    revenue: 940000,
  },
  'EVT-403': {
    equipment: [
      { name: 'Laptop', quantity: 4 },
      { name: 'Projector', quantity: 2 },
      { name: 'Wireless Microphone Kit', quantity: 2 },
      { name: 'Portable Speaker', quantity: 4 },
    ],
    revenue: 580000,
  },
  'EVT-404': {
    equipment: [
      { name: 'Laptop', quantity: 18 },
      { name: 'Projector', quantity: 2 },
      { name: 'Wireless Microphone Kit', quantity: 4 },
      { name: 'Portable Speaker', quantity: 4 },
      { name: 'Wi-Fi Router', quantity: 2 },
      { name: 'Power Extension Board', quantity: 6 },
    ],
    revenue: 760000,
  },
  'EVT-405': {
    equipment: [
      { name: 'Laptop', quantity: 6 },
      { name: 'Projector', quantity: 1 },
      { name: 'Wireless Microphone', quantity: 1 },
      { name: 'Portable Speaker', quantity: 2 },
    ],
    revenue: 120000,
  },
  'EVT-406': {
    equipment: [
      { name: 'Laptop', quantity: 8 },
      { name: 'Conference Speakerphone', quantity: 2 },
      { name: 'Display Monitor', quantity: 2 },
      { name: 'Wi-Fi Router', quantity: 1 },
      { name: 'Whiteboard', quantity: 2 },
    ],
    revenue: 220000,
  },
};

const getReportButtonClassName = (status: string) => {
  const widthClass =
    status === 'Ongoing' ? 'min-w-[78px]' : status === 'Completed' ? 'min-w-[88px]' : 'min-w-[84px]';
  return `inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-bold text-indigo-600 transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-slate-800 dark:bg-slate-900 dark:text-indigo-400 dark:hover:bg-slate-800 ${widthClass}`;
};

export default function EventsPage() {
  const { events, isChairperson } = useApp();
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'Expo' | 'External Event' | 'Internal Event'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Upcoming' | 'Ongoing' | 'Completed'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<(typeof events)[number] | null>(null);
  const [showTeamMembers, setShowTeamMembers] = useState(false);
  const demoTeamMembers: Record<string, string[]> = {
    'EVT-401': ['Jayendra Walunj', 'Kavita Nair', 'Ritesh Deshmukh'],
    'EVT-402': ['Tanvi Patil', 'Kunal More', 'Neha Gupta'],
    'EVT-403': ['Anchal Agawane', 'Pooja Verma', 'Amit Verma'],
    'EVT-404': ['Ritesh Deshmukh', 'Jayendra Walunj', 'Rutuja Botre'],
    'EVT-405': ['Amit Verma', 'Pooja Verma'],
    'EVT-406': ['Tanvi Patil', 'Rohan Kulkarni', 'Neha Gupta'],
  };
  const demoTeamLeads: Record<string, string> = {
    'EVT-401': 'Jayendra Walunj',
    'EVT-402': 'Tanvi Patil',
    'EVT-403': 'Anchal Agawane',
    'EVT-404': 'Ritesh Deshmukh',
    'EVT-405': 'Amit Verma',
    'EVT-406': 'Rohan Kulkarni',
  };

  const filtered = events.filter((e) => {
    const matchesType =
      typeFilter === 'ALL' ||
      (typeFilter === 'External Event'
        ? e.eventType !== 'Expo' && e.eventType !== 'Internal Event'
        : e.eventType === typeFilter);
    const matchesStatus = statusFilter === 'ALL' || e.status === statusFilter;
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !query ||
      `${e.name} ${e.venue} ${e.organizer} ${e.externalOrganizerName} ${e.externalOrganizerOrganization} ${demoTeamLeads[e.id] ?? ''} ${e.eventType}`
        .toLowerCase()
        .includes(query);

    return matchesType && matchesStatus && matchesSearch;
  });
  const hasActiveFilters = typeFilter !== 'ALL' || statusFilter !== 'ALL' || searchQuery.trim().length > 0;

  const downloadEventReport = (evt: (typeof events)[number]) => {
    const reportData = DEMO_EVENT_REPORT_DATA[evt.id];
    const pdf = new jsPDF();
    const pageWidth = pdf.internal.pageSize.getWidth();
    const margin = 14;
    const contentWidth = pageWidth - margin * 2;
    const totalQuantity = reportData.equipment.reduce((total, item) => total + item.quantity, 0);

    pdf.setFillColor(30, 41, 59);
    pdf.rect(0, 0, pageWidth, 40, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(19);
    pdf.text('Event & Expo Report', margin, 19);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text('FOUNDER SUMMARY  |  DEMO DATA', margin, 29);

    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(15);
    let positionY = 53;
    const eventNameLines = pdf.splitTextToSize(evt.name, contentWidth);
    pdf.text(eventNameLines, margin, positionY);
    positionY += eventNameLines.length * 7 + 5;

    const organizerLines = pdf.splitTextToSize(
      `External organizer: ${evt.externalOrganizerName} · ${evt.externalOrganizerOrganization}`,
      contentWidth - 10
    );
    const teamLeadLines = pdf.splitTextToSize(
      `Team Lead (MindLyftAI): ${demoTeamLeads[evt.id] ?? 'Unassigned'}`,
      contentWidth - 10
    );
    const venueLines = pdf.splitTextToSize(evt.venue, contentWidth - 12);
    const detailsHeight = 29 + (organizerLines.length + teamLeadLines.length + venueLines.length) * 4;
    pdf.setFillColor(248, 250, 252);
    pdf.roundedRect(margin, positionY, contentWidth, detailsHeight, 3, 3, 'F');
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(71, 85, 105);
    pdf.text(`Event ID: ${evt.id}`, margin + 5, positionY + 8);
    pdf.text(`Type: ${evt.eventType}`, margin + 92, positionY + 8);
    pdf.text(`Date: ${evt.date}`, margin + 5, positionY + 16);
    pdf.text(`Status: ${evt.status}`, margin + 92, positionY + 16);
    pdf.text(organizerLines, margin + 5, positionY + 24);
    const teamLeadY = positionY + 24 + organizerLines.length * 4;
    pdf.text(teamLeadLines, margin + 5, teamLeadY);
    const venueY = teamLeadY + teamLeadLines.length * 4;
    pdf.text(venueLines, margin + 5, venueY, { maxWidth: contentWidth - 10 });
    positionY += detailsHeight + 9;

    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.text('Equipment Inventory', margin, positionY);
    positionY += 5;

    const rowHeight = 9;
    pdf.setFillColor(79, 70, 229);
    pdf.roundedRect(margin, positionY, contentWidth, rowHeight, 2, 2, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(9);
    pdf.text('Equipment name', margin + 4, positionY + 6);
    pdf.text('Quantity', pageWidth - margin - 4, positionY + 6, { align: 'right' });
    positionY += rowHeight;

    reportData.equipment.forEach((item, index) => {
      if (index % 2 === 0) {
        pdf.setFillColor(248, 250, 252);
        pdf.rect(margin, positionY, contentWidth, rowHeight, 'F');
      }
      pdf.setTextColor(51, 65, 85);
      pdf.setFont('helvetica', 'normal');
      pdf.text(item.name, margin + 4, positionY + 6);
      pdf.text(String(item.quantity), pageWidth - margin - 4, positionY + 6, { align: 'right' });
      positionY += rowHeight;
    });

    pdf.setDrawColor(203, 213, 225);
    pdf.line(margin, positionY, pageWidth - margin, positionY);
    positionY += 8;

    const summary = [
      { label: 'Equipment types', value: String(reportData.equipment.length) },
      { label: 'Total quantity', value: String(totalQuantity) },
      { label: 'Revenue', value: `INR ${reportData.revenue.toLocaleString('en-IN')}` },
      { label: 'Total expense', value: `INR ${evt.expenseRef.toLocaleString('en-IN')}` },
    ];
    const summaryGap = 3;
    const summaryWidth = (contentWidth - summaryGap * (summary.length - 1)) / summary.length;
    summary.forEach((item, index) => {
      const x = margin + index * (summaryWidth + summaryGap);
      pdf.setFillColor(238, 242, 255);
      pdf.roundedRect(x, positionY, summaryWidth, 28, 2, 2, 'F');
      pdf.setTextColor(71, 85, 105);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.5);
      pdf.text(item.label, x + summaryWidth / 2, positionY + 8, { align: 'center' });
      pdf.setTextColor(30, 41, 59);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8);
      pdf.text(pdf.splitTextToSize(item.value, summaryWidth - 4), x + summaryWidth / 2, positionY + 19, {
        align: 'center',
      });
    });

    pdf.setTextColor(100, 116, 139);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.text(
      'Sample data for preview only. Verify equipment, revenue, and expense figures before business use.',
      margin,
      285,
      { maxWidth: contentWidth },
    );

    pdf.save(`${evt.id}-event-report.pdf`);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Events, Expos & Post-Event ROI"
        subtitle="Unified management for Expos, Internal Workshops, College Workshops, FDPs, and External Events."
        icon={CalendarDays}
        badge={`${filtered.length} Events`}
      />

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'Expo', 'External Event', 'Internal Event'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTypeFilter(t)}
                className={`h-9 px-3 rounded-xl text-xs font-bold ${
                  typeFilter === t
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="relative h-9 min-w-[220px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search event name, venue, organizer..."
              aria-label="Search events"
              className="h-full w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(event) => {
              const status = event.target.value;
              if (status === 'ALL' || status === 'Upcoming' || status === 'Ongoing' || status === 'Completed') {
                setStatusFilter(status);
              }
            }}
            aria-label="Filter events by status"
            className="h-9 min-w-[220px] flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-900 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          >
            <option value="ALL">All</option>
            <option value="Upcoming">Upcoming</option>
            <option value="Ongoing">Ongoing</option>
            <option value="Completed">Complete</option>
          </select>
        </div>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('ALL');
              setTypeFilter('ALL');
            }}
            className="mt-3 text-sm font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
          >
            Clear filters
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 auto-rows-fr">
        {filtered.map((evt) => (
          <div key={evt.id} className="h-full">
            <div className="h-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900">
              <div
                role="button"
                tabIndex={0}
                aria-haspopup="dialog"
                onClick={() => {
                  setSelectedEvent(evt);
                  setShowTeamMembers(false);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setSelectedEvent(evt);
                    setShowTeamMembers(false);
                  }
                }}
                className="flex h-full cursor-pointer flex-col p-5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                  <div className="space-y-3">
                    <div className="flex justify-between items-start">
                  <div>
                    <span className="font-mono text-[10px] font-bold text-indigo-600">{evt.id} • {evt.eventType}</span>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">{evt.name}</h3>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <StatusBadge label={evt.status} variant={evt.status === 'Completed' ? 'success' : 'info'} />
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        downloadEventReport(evt);
                      }}
                      onKeyDown={(event) => event.stopPropagation()}
                      className={getReportButtonClassName(evt.status)}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Report
                    </button>
                  </div>
                </div>

                  <p className="flex items-center gap-1.5 text-slate-500">
                    <MapPin className="w-3.5 h-3.5 shrink-0" /> {evt.venue} • {evt.date}
                  </p>
                  {evt.boothDetails && <p className="text-indigo-600 font-semibold">Expo Stall: {evt.boothDetails}</p>}
                  <p className="text-slate-500">External Organizer: <b>{evt.externalOrganizerName}</b> · {evt.externalOrganizerOrganization}</p>
                  <p className="text-slate-500">Team Lead (MindLyftAI): <b>{demoTeamLeads[evt.id] ?? 'Unassigned'}</b></p>
                </div>

                {/* Post-Event Report Metrics */}
                <div className="mt-auto grid grid-cols-4 gap-2 border-t border-slate-100 pt-3 text-center dark:border-slate-800">
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/40"><b>{evt.leadsCollected}</b><span className="block text-[10px] text-slate-400">Leads</span></div>
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/40"><b>{evt.qualifiedLeads}</b><span className="block text-[10px] text-slate-400">Qualified</span></div>
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/40"><b className="text-emerald-600">{evt.conversions}</b><span className="block text-[10px] text-slate-400">Converted</span></div>
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/40">
                    {isChairperson ? (
                      <>
                        <b>₹{(evt.expenseRef / 100000).toFixed(1)}L</b>
                        <span className="block text-[10px] text-slate-400">Expense</span>
                      </>
                    ) : (
                      <span className="text-[10px] text-slate-400 flex flex-col items-center justify-center h-full">
                        <Lock className="w-3 h-3 mb-0.5" /> Restricted
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
      {filtered.length === 0 && (
        <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          No events match the current filters.
        </p>
      )}
      {selectedEvent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={() => {
            setSelectedEvent(null);
            setShowTeamMembers(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="event-details-title"
            onClick={(event) => event.stopPropagation()}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-[10px] font-bold text-indigo-600">
                  {selectedEvent.id} • {selectedEvent.eventType}
                </p>
                <h2 id="event-details-title" className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                  {selectedEvent.name}
                </h2>
              </div>
              <div className="flex items-start gap-2">
                <div className="flex flex-col items-end gap-2">
                  <StatusBadge
                    label={selectedEvent.status}
                    variant={selectedEvent.status === 'Completed' ? 'success' : 'info'}
                  />
                  <button
                    type="button"
                    onClick={() => downloadEventReport(selectedEvent)}
                    className={getReportButtonClassName(selectedEvent.status)}
                  >
                    <Download className="h-3 w-3" />
                    Report
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEvent(null);
                    setShowTeamMembers(false);
                  }}
                  aria-label="Close event details"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <p className="flex items-center gap-1.5 text-slate-500">
                <MapPin className="h-3.5 w-3.5 shrink-0" /> {selectedEvent.venue} • {selectedEvent.date}
              </p>
              {selectedEvent.boothDetails && (
                <p className="font-semibold text-indigo-600">Expo Stall: {selectedEvent.boothDetails}</p>
              )}
              <p className="text-slate-500">
                External Organizer: <b>{selectedEvent.externalOrganizerName}</b> · {selectedEvent.externalOrganizerOrganization}
              </p>
              <p className="text-slate-500">
                Team Lead (MindLyftAI): <b>{demoTeamLeads[selectedEvent.id] ?? 'Unassigned'}</b> • Teams: {selectedEvent.participatingDepartments.join(', ')}
              </p>

              <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-slate-700 dark:text-slate-200">Team Members</h3>
                    <p className="mt-0.5 text-[10px] text-slate-500">{(demoTeamMembers[selectedEvent.id] ?? []).length} assigned members</p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={showTeamMembers}
                    onClick={() => setShowTeamMembers((current) => !current)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] font-semibold text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70"
                  >
                    <Users className="h-3.5 w-3.5" />
                    {showTeamMembers ? 'Hide team' : 'View team'}
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showTeamMembers ? 'rotate-180' : ''}`} />
                  </button>
                </div>
                {showTeamMembers && (
                  <ul aria-label="Event team members" className="mt-3 grid gap-2 sm:grid-cols-2">
                    {(demoTeamMembers[selectedEvent.id] ?? []).map((member) => (
                      <li
                        key={member}
                        className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/40"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                          {member.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium text-slate-700 dark:text-slate-200">{member}</span>
                        {demoTeamLeads[selectedEvent.id] === member && (
                          <span className="shrink-0 rounded-full bg-indigo-100 px-2 py-1 text-[9px] font-bold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                            Team Lead
                          </span>
                        )}
                      </li>
                    ))}
                    {!demoTeamMembers[selectedEvent.id]?.length && (
                      <li className="col-span-full rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-[11px] text-slate-500 dark:border-slate-700">
                        No team members have been assigned to this event.
                      </li>
                    )}
                  </ul>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-center dark:border-slate-800 sm:grid-cols-4">
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800/40">
                  <b>{selectedEvent.leadsCollected}</b>
                  <span className="block text-[10px] text-slate-400">Leads</span>
                </div>
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800/40">
                  <b>{selectedEvent.qualifiedLeads}</b>
                  <span className="block text-[10px] text-slate-400">Qualified</span>
                </div>
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800/40">
                  <b className="text-emerald-600">{selectedEvent.conversions}</b>
                  <span className="block text-[10px] text-slate-400">Converted</span>
                </div>
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800/40">
                  {isChairperson ? (
                    <>
                      <b>₹{(selectedEvent.expenseRef / 100000).toFixed(1)}L</b>
                      <span className="block text-[10px] text-slate-400">Expense</span>
                    </>
                  ) : (
                    <span className="flex h-full flex-col items-center justify-center text-[10px] text-slate-400">
                      <Lock className="mb-0.5 h-3 w-3" /> Restricted
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
