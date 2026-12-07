'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, CalendarDays, Clock3, GraduationCap, Search } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import {
  COUNSELOR_DEMO_TODAY,
  demoCounselorAdmissions,
  demoCounselorEnquiries,
  demoCounselorSessions,
  demoCounselors,
  type CounselorEnquiry,
  type CounselorSession,
} from '@/lib/counselor-demo-data';

function isActiveEnquiry(enquiry: CounselorEnquiry) {
  return enquiry.stage !== 'Admitted' && enquiry.stage !== 'Not Interested / Lost';
}

function formatDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function sessionDate(session: CounselorSession) {
  return session.status === 'Rescheduled' ? session.rescheduledTo ?? session.sessionDate : session.sessionDate;
}

function sessionTimeInMinutes(value: string) {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(value);
  if (!match) return 0;
  const hour = Number(match[1]) % 12 + (match[3].toUpperCase() === 'PM' ? 12 : 0);
  return hour * 60 + Number(match[2]);
}

function counselorName(id: string) {
  return demoCounselors.find((counselor) => counselor.id === id)?.name ?? 'Unassigned';
}

function DashboardPanel({
  title,
  detail,
  href,
  children,
}: {
  title: string;
  detail: string;
  href: string;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <h2 className="text-sm font-bold text-foreground">{title}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
        </div>
        <Link href={href} className="inline-flex items-center gap-1 text-xs font-semibold text-[#607c1e] hover:underline dark:text-primary">
          Open CRM <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      {children}
    </section>
  );
}

export default function CounselorDashboard() {
  const activeEnquiries = demoCounselorEnquiries.filter(isActiveEnquiry);
  const admittedCount = demoCounselorAdmissions.filter((admission) => admission.status === 'Admitted').length;
  const conversionRate = demoCounselorEnquiries.length
    ? (admittedCount / demoCounselorEnquiries.length) * 100
    : 0;
  const upcomingSessions = demoCounselorSessions
    .filter((session) =>
      session.status !== 'Completed' &&
      session.status !== 'Cancelled' &&
      sessionDate(session) >= COUNSELOR_DEMO_TODAY
    )
    .sort((a, b) =>
      sessionDate(a).localeCompare(sessionDate(b)) ||
      sessionTimeInMinutes(a.sessionTime) - sessionTimeInMinutes(b.sessionTime)
    );
  const followUps = activeEnquiries
    .filter((enquiry) => enquiry.nextFollowUpDate)
    .sort((a, b) => (a.nextFollowUpDate ?? '').localeCompare(b.nextFollowUpDate ?? ''));
  const overdueFollowUps = followUps.filter((enquiry) => (enquiry.nextFollowUpDate ?? '') < COUNSELOR_DEMO_TODAY);
  const dueFollowUps = followUps.filter((enquiry) => (enquiry.nextFollowUpDate ?? '') >= COUNSELOR_DEMO_TODAY);
  const enquiryById = new Map(demoCounselorEnquiries.map((enquiry) => [enquiry.id, enquiry]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Counselor Dashboard"
        subtitle="A daily overview of enquiries, counselling sessions and follow-ups."
        icon={GraduationCap}
        actions={
          <>
            <Link
              href="/departments"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs font-semibold text-foreground transition hover:border-primary"
            >
              <ArrowLeft className="h-4 w-4" /> Back
            </Link>
            <Link
              href="/counselor/crm"
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary-hover"
            >
              Open Counselor CRM <ArrowRight className="h-4 w-4" />
            </Link>
          </>
        }
      />

      <section aria-label="Counselor key metrics" className="grid gap-4 sm:grid-cols-3">
        {[
          { label: 'Total enquiries', value: demoCounselorEnquiries.length, detail: `${activeEnquiries.length} active`, icon: Search },
          { label: 'Admissions', value: admittedCount, detail: 'Confirmed in the selected demo data', icon: GraduationCap },
          { label: 'Admission conversion', value: `${conversionRate.toFixed(1)}%`, detail: 'Admitted enquiries ÷ total enquiries', icon: ArrowRight },
        ].map(({ label, value, detail, icon: Icon }) => (
          <article key={label} className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-semibold text-muted-foreground">{label}</p>
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-accent-foreground">
                <Icon className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-4 text-3xl font-bold tracking-tight text-foreground">{value}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{detail}</p>
          </article>
        ))}
      </section>

      <DashboardPanel
        title="Today's & upcoming sessions"
        detail={`Sessions scheduled from ${formatDate(COUNSELOR_DEMO_TODAY)} onward`}
        href="/counselor/crm?section=sessions"
      >
        {upcomingSessions.length ? (
          <ul className="divide-y divide-border">
            {upcomingSessions.slice(0, 6).map((session) => {
              const enquiry = enquiryById.get(session.enquiryId);
              const date = sessionDate(session);
              return (
                <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {enquiry?.studentName ?? session.enquiryId}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {session.programme} · {counselorName(session.counselorId)} · {session.mode}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <CalendarDays className="h-4 w-4 text-[#607c1e] dark:text-primary" />
                    <span>{date === COUNSELOR_DEMO_TODAY ? 'Today' : formatDate(date)} · {session.sessionTime}</span>
                    <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-semibold text-muted-foreground">{session.status}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-8 text-center text-xs text-muted-foreground">No upcoming sessions are scheduled.</p>
        )}
      </DashboardPanel>

      <DashboardPanel
        title="Follow-ups due & overdue"
        detail={`${dueFollowUps.length} upcoming or due · ${overdueFollowUps.length} overdue`}
        href="/counselor/crm?section=enquiries"
      >
        {followUps.length ? (
          <ul className="divide-y divide-border">
            {followUps.slice(0, 8).map((enquiry) => {
              const overdue = (enquiry.nextFollowUpDate ?? '') < COUNSELOR_DEMO_TODAY;
              return (
                <li key={enquiry.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {enquiry.studentName} <span className="font-normal text-slate-500">· {enquiry.id}</span>
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {enquiry.programme} · {counselorName(enquiry.counselorId)} · {enquiry.stage}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock3 className={`h-4 w-4 ${overdue ? 'text-rose-600' : 'text-amber-600'}`} />
                    <span className={`text-xs font-semibold ${overdue ? 'text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-300'}`}>
                      {overdue ? 'Overdue' : enquiry.nextFollowUpDate === COUNSELOR_DEMO_TODAY ? 'Due today' : 'Due'} · {formatDate(enquiry.nextFollowUpDate ?? '')}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-8 text-center text-xs text-muted-foreground">No due follow-ups.</p>
        )}
      </DashboardPanel>

      <p className="text-[11px] text-muted-foreground">
        Counselor dashboard data is illustrative demo data. For enquiry and session management, open the Counselor CRM.
      </p>
    </div>
  );
}
