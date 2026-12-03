'use client';

import React, { useState } from 'react';
import { CalendarDays, Clock3, LayoutGrid, List, MapPin, Plus, Search, Users, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/shared/PageHeader';
import { DashboardMetricCard } from '@/components/shared/DashboardMetricCard';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { MOCK_EMPLOYEE_MEETINGS } from '@/data/mock/employeeWorkspace';
import { getLocalDateKey } from '@/lib/attendance';

export default function MeetingsPage() {
  const { currentEmployee } = useApp();
  const isStaff = currentEmployee.role === 'STAFF';
  const [employeeQuery, setEmployeeQuery] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState<'All' | 'Today' | 'Upcoming' | 'Completed'>('All');
  const [employeeView, setEmployeeView] = useState<'List' | 'Calendar'>('List');
  const [selectedEmployeeMeetingId, setSelectedEmployeeMeetingId] = useState<string | null>(null);
  const [meetings, setMeetings] = useState([
    { id: 'MTG-01', title: 'Q4 Executive Review & Expo Readiness', type: 'Chairperson Review', time: '2026-11-25 11:00 AM', organizer: 'Pooja Ahire', location: 'Boardroom A / Google Meet' },
    { id: 'MTG-02', title: 'LMS Assessment Engine v2.4 Architecture Sync', type: 'Technical Sync', time: '2026-11-25 03:00 PM', organizer: 'Rutuja Botre', location: 'Zoom Engineering Room' },
    { id: 'MTG-03', title: 'Campus MoU & TeleCaller Conversion Review', type: 'Sales Directorate', time: '2026-11-26 10:30 AM', organizer: 'Anchal Agawane', location: 'Google Meet' },
  ]);
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const today = getLocalDateKey();
  const currentTime = Date.now();
  const employeeMeetings = MOCK_EMPLOYEE_MEETINGS.filter((meeting) => meeting.attendeeIds.includes(currentEmployee.id));
  const getMeetingStatus = (startsAt: string) => {
    const startTime = new Date(startsAt).getTime();
    if (startTime < currentTime) return 'Completed';
    return startsAt.slice(0, 10) === today ? 'Today' : 'Upcoming';
  };
  const filteredEmployeeMeetings = employeeMeetings
    .filter((meeting) => {
      const searchable = `${meeting.title} ${meeting.type} ${meeting.organizer} ${meeting.location}`.toLowerCase();
      return searchable.includes(employeeQuery.trim().toLowerCase());
    })
    .filter((meeting) => employeeFilter === 'All' || getMeetingStatus(meeting.startsAt) === employeeFilter)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const selectedEmployeeMeeting = employeeMeetings.find((meeting) => meeting.id === selectedEmployeeMeetingId);

  if (isStaff) {
    const todaysMeetingCount = employeeMeetings.filter((meeting) => getMeetingStatus(meeting.startsAt) === 'Today').length;
    const upcomingMeetingCount = employeeMeetings.filter((meeting) => getMeetingStatus(meeting.startsAt) === 'Upcoming').length;
    const completedMeetingCount = employeeMeetings.filter((meeting) => getMeetingStatus(meeting.startsAt) === 'Completed').length;

    return (
      <div className="space-y-5">
        <PageHeader title="My Meetings" subtitle="Your meeting schedule, team reviews, and sessions." icon={CalendarDays} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <DashboardMetricCard label="Today" value={todaysMeetingCount} icon={Clock3} tone="blue" />
          <DashboardMetricCard label="Upcoming" value={upcomingMeetingCount} icon={CalendarDays} tone="purple" />
          <DashboardMetricCard label="Completed" value={completedMeetingCount} icon={Users} tone="emerald" />
        </div>
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="relative block sm:max-w-xs sm:flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={employeeQuery} onChange={(event) => setEmployeeQuery(event.target.value)} placeholder="Search meetings" aria-label="Search meetings" className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-xs outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-violet-950" />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {(['All', 'Today', 'Upcoming', 'Completed'] as const).map((filter) => (
                <button key={filter} type="button" aria-pressed={employeeFilter === filter} onClick={() => setEmployeeFilter(filter)} className={`rounded-lg px-3 py-2 text-[11px] font-semibold ${employeeFilter === filter ? 'bg-violet-700 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                  {filter}
                </button>
              ))}
              <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-700" aria-label="Meeting view">
                <button type="button" aria-label="List view" aria-pressed={employeeView === 'List'} onClick={() => setEmployeeView('List')} className={`rounded-md p-1.5 ${employeeView === 'List' ? 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300' : 'text-slate-500'}`}><List className="h-4 w-4" /></button>
                <button type="button" aria-label="Calendar view" aria-pressed={employeeView === 'Calendar'} onClick={() => setEmployeeView('Calendar')} className={`rounded-md p-1.5 ${employeeView === 'Calendar' ? 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300' : 'text-slate-500'}`}><LayoutGrid className="h-4 w-4" /></button>
              </div>
            </div>
          </div>
          <div className={`mt-4 ${employeeView === 'Calendar' ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' : 'space-y-3'}`}>
            {filteredEmployeeMeetings.map((meeting) => (
              <article key={meeting.id} className="rounded-xl border border-slate-100 p-4 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300">
                      <CalendarDays className="h-5 w-5" />
                    </span>
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">{meeting.title}</h2>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{meeting.time}</p>
                    </div>
                  </div>
                  <StatusBadge label={getMeetingStatus(meeting.startsAt)} variant={getMeetingStatus(meeting.startsAt) === 'Completed' ? 'success' : 'info'} />
                </div>
                <div className="mt-3 grid gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 sm:grid-cols-2">
                  <p>Organizer: <span className="font-semibold text-slate-700 dark:text-slate-200">{meeting.organizer}</span></p>
                  <p>Type: {meeting.type}</p>
                  <p className="flex items-center gap-1 sm:col-span-2"><MapPin className="h-3.5 w-3.5 shrink-0" /> {meeting.location}</p>
                </div>
                <button type="button" onClick={() => setSelectedEmployeeMeetingId(meeting.id)} className="mt-3 text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300">
                  View details
                </button>
              </article>
            ))}
            {!filteredEmployeeMeetings.length && <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">No meetings match your search or filter.</p>}
          </div>
        </section>
        {selectedEmployeeMeeting && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onClick={() => setSelectedEmployeeMeetingId(null)}>
            <section role="dialog" aria-modal="true" aria-labelledby="meeting-details-title" className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900" onClick={(event) => event.stopPropagation()}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="meeting-details-title" className="text-base font-bold text-slate-900 dark:text-white">{selectedEmployeeMeeting.title}</h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{selectedEmployeeMeeting.type}</p>
                </div>
                <button type="button" aria-label="Close meeting details" onClick={() => setSelectedEmployeeMeetingId(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-4 w-4" /></button>
              </div>
              <div className="mt-4 space-y-3 text-xs text-slate-600 dark:text-slate-300">
                <p><strong>Date and time:</strong> {selectedEmployeeMeeting.time}</p>
                <p><strong>Organizer:</strong> {selectedEmployeeMeeting.organizer}</p>
                <p><strong>Participants:</strong> {selectedEmployeeMeeting.attendeeIds.length} assigned attendee{selectedEmployeeMeeting.attendeeIds.length === 1 ? '' : 's'}</p>
                <p><strong>Location:</strong> {selectedEmployeeMeeting.location}</p>
              </div>
            </section>
          </div>
        )}
      </div>
    );
  }

  const visibleMeetings = meetings;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isStaff ? 'My Meetings' : 'Meetings & Review Sessions'}
        subtitle={isStaff ? 'Meetings assigned to your employee profile.' : 'Scheduled review meetings, technical syncs, and department standups.'}
        icon={CalendarDays}
        actions={!isStaff ? (
          <button onClick={() => setShowAdd(true)} className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> Schedule Meeting
          </button>
        ) : undefined}
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {visibleMeetings.map((m) => (
          <div key={m.id} className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2 text-xs">
            <StatusBadge label={m.type} variant="info" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">{m.title}</h3>
            <p className="text-slate-500">{m.time}</p>
            <p className="text-slate-500">Organizer: <b>{m.organizer}</b></p>
            <p className="text-blue-600 font-semibold">{m.location}</p>
          </div>
        ))}
        {!visibleMeetings.length && (
          <p className="col-span-full rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
            No meetings are assigned to your profile.
          </p>
        )}
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Schedule Review Session</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setMeetings([{ id: `MTG-${meetings.length + 1}`, title, type: 'Department Sync', time: '2026-11-27 02:00 PM', organizer: currentEmployee.name, location: 'Google Meet' }, ...meetings]);
                setTitle('');
                setShowAdd(false);
              }}
              className="mt-4 space-y-3 text-xs"
            >
              <input required placeholder="Meeting Title" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAdd(false)} className="px-3 py-1.5 text-slate-500">Cancel</button>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white font-bold">Schedule</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
