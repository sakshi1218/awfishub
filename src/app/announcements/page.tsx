'use client';

import { useMemo, useState } from 'react';
import { CheckCheck, Megaphone, Search } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { useApp } from '@/context/AppContext';
import { MOCK_EMPLOYEE_ANNOUNCEMENTS } from '@/data/mock/employeeWorkspace';

type AnnouncementFilter = 'All' | 'Important' | 'Company' | 'Department';

function formatPublishedDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function AnnouncementsPage() {
  const { currentEmployee } = useApp();
  const [filter, setFilter] = useState<AnnouncementFilter>('All');
  const [query, setQuery] = useState('');
  const [readAnnouncementIds, setReadAnnouncementIds] = useState<string[]>([]);
  const [expandedAnnouncementId, setExpandedAnnouncementId] = useState<string | null>(null);

  const announcements = useMemo(() => MOCK_EMPLOYEE_ANNOUNCEMENTS
    .filter((announcement) => filter === 'All'
      || (filter === 'Important' ? announcement.priority === 'High' : announcement.category === filter))
    .filter((announcement) => {
      const searchableContent = `${announcement.title} ${announcement.description} ${announcement.publisher} ${announcement.category}`.toLowerCase();
      return searchableContent.includes(query.trim().toLowerCase());
    })
    .sort((a, b) => b.publishedDate.localeCompare(a.publishedDate)), [filter, query]);

  const markAsRead = (id: string) => {
    setReadAnnouncementIds((current) => current.includes(id) ? current : [...current, id]);
  };

  if (currentEmployee.role !== 'STAFF') {
    return <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">Announcements are available in the Staff role preview.</p>;
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Announcements"
        subtitle="Company news and updates relevant to your work."
        icon={Megaphone}
        actions={
          <button
            type="button"
            onClick={() => setReadAnnouncementIds(MOCK_EMPLOYEE_ANNOUNCEMENTS.map((announcement) => announcement.id))}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <CheckCheck className="h-4 w-4" /> Mark all as read
          </button>
        }
      />

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div role="tablist" aria-label="Filter announcements" className="flex flex-wrap gap-1.5">
            {(['All', 'Important', 'Company', 'Department'] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="tab"
                aria-selected={filter === option}
                onClick={() => setFilter(option)}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  filter === option
                    ? 'bg-violet-700 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
          <label className="relative block sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search announcements"
              aria-label="Search announcements"
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800 outline-none transition focus:border-violet-400 focus:ring-2 focus:ring-violet-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-violet-950"
            />
          </label>
        </div>

        <div className="mt-4 space-y-3">
          {announcements.map((announcement) => {
            const isRead = readAnnouncementIds.includes(announcement.id);
            const isExpanded = expandedAnnouncementId === announcement.id;

            return (
              <article
                key={announcement.id}
                className={`rounded-xl border p-4 transition ${
                  isRead
                    ? 'border-slate-100 dark:border-slate-800'
                    : 'border-violet-200 bg-violet-50/40 dark:border-violet-900 dark:bg-violet-950/20'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {!isRead && <span className="h-2 w-2 rounded-full bg-violet-600" aria-label="Unread" />}
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">{announcement.title}</h2>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {announcement.publisher} · {formatPublishedDate(announcement.publishedDate)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <StatusBadge label={announcement.category} variant="info" />
                    {announcement.priority === 'High' && <StatusBadge label="Important" variant="warning" />}
                  </div>
                </div>
                <p className={`mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300 ${isExpanded ? '' : 'line-clamp-2'}`}>
                  {announcement.description}
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedAnnouncementId(isExpanded ? null : announcement.id);
                      markAsRead(announcement.id);
                    }}
                    className="text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300"
                  >
                    {isExpanded ? 'Show less' : 'Read more'}
                  </button>
                  <span className="text-[10px] font-medium text-slate-400">{isRead ? 'Read' : 'Unread'}</span>
                </div>
              </article>
            );
          })}
          {!announcements.length && (
            <p className="rounded-xl border border-dashed border-slate-200 px-4 py-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
              No announcements match your search.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
