'use client';

import React from 'react';
import {
  Building2,
  GraduationCap,
  Handshake,
  Users,
  FileCheck2,
  CalendarClock,
  ArrowRight,
  MapPin,
  Clock,
  BarChart3,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
} from 'lucide-react';
import {
  mockColleges,
  mockCollegeVisits,
  mockFDPSessions,
  mockTieups,
  mockInterestedClients,
  mockAgreements,
  mockSalesFollowUps,
} from '@/data/mock/salesCRM';

interface SalesDashboardProps {
  onNavigate: (section: string, collegeId?: string) => void;
}

export default function SalesDashboard({ onNavigate }: SalesDashboardProps) {
  const activeTieupsCount = mockTieups.filter(
    (t) => t.status === 'Active' || t.status === 'Signed'
  ).length;
  const agreementsSignedCount = mockAgreements.filter(
    (a) => a.status === 'Active' || a.status === 'Signed'
  ).length;
  const pendingFollowUpsCount = mockSalesFollowUps.filter(
    (f) => f.status === 'Pending' || f.status === 'Overdue'
  ).length;
  const overdueFollowUpsCount = mockSalesFollowUps.filter(
    (f) => f.status === 'Overdue'
  ).length;

  const topStats = [
    {
      label: 'Total Colleges',
      value: mockColleges.length,
      sub: 'Unified Profiles',
      icon: Building2,
      color: 'bg-accent-soft text-accent',
    },
    {
      label: 'Total College Visits',
      value: mockCollegeVisits.length,
      sub: 'Logged Field Visits',
      icon: MapPin,
      color: 'bg-accent-soft text-accent',
    },
    {
      label: 'FDP Sessions',
      value: mockFDPSessions.length,
      sub: `${mockFDPSessions.filter((f) => f.status === 'Approved').length} Approved`,
      icon: GraduationCap,
      color: 'bg-info/15 text-info',
    },
    {
      label: 'Active Tie-ups',
      value: activeTieupsCount,
      sub: `${mockTieups.length} Total Partnerships`,
      icon: Handshake,
      color: 'bg-success/15 text-success',
    },
    {
      label: 'Interested Clients',
      value: mockInterestedClients.length,
      sub: 'Active CRM Pipeline',
      icon: Users,
      color: 'bg-warning/15 text-warning',
    },
    {
      label: 'Agreements Signed',
      value: agreementsSignedCount,
      sub: `${mockAgreements.filter((a) => a.status === 'Expiring Soon').length} Expiring Soon`,
      icon: FileCheck2,
      color: 'bg-danger/15 text-danger',
    },
    {
      label: 'Follow-ups Pending',
      value: pendingFollowUpsCount,
      sub: `${overdueFollowUpsCount} Overdue`,
      icon: CalendarClock,
      color: 'bg-accent-soft text-accent',
    },
  ];

  const navCards = [
    {
      id: 'visits',
      title: 'College Visits',
      description: 'Schedule and track college visits, TPO discussions, requirements, and follow-ups.',
      count: `${mockCollegeVisits.length} Visits`,
      icon: Building2,
      iconBg: 'bg-accent-soft text-accent',
      borderHover: 'hover:border-accent',
      badgeColor: 'bg-accent-soft text-accent border-accent/30',
    },
    {
      id: 'fdp',
      title: 'FDP Sessions',
      description: 'Manage Faculty Development Programs (FDPs), institutional proposals, pitches, and outcomes.',
      count: `${mockFDPSessions.length} Sessions`,
      icon: GraduationCap,
      iconBg: 'bg-info/15 text-info',
      borderHover: 'hover:border-info',
      badgeColor: 'bg-info/15 text-info border-info/30',
    },
    {
      id: 'tieups',
      title: 'Tie-ups',
      description: 'Track college partnerships, MoUs, collaborations, validity dates, and negotiation status.',
      count: `${mockTieups.length} Tie-ups`,
      icon: Handshake,
      iconBg: 'bg-success/15 text-success',
      borderHover: 'hover:border-success',
      badgeColor: 'bg-success/15 text-success border-success/30',
    },
    {
      id: 'clients',
      title: 'Interested Clients',
      description: 'Manage potential clients, enquiries, pipeline stages (Kanban & Table), and interaction timelines.',
      count: `${mockInterestedClients.length} Clients`,
      icon: Users,
      iconBg: 'bg-warning/15 text-warning',
      borderHover: 'hover:border-warning',
      badgeColor: 'bg-warning/15 text-warning border-warning/30',
    },
    {
      id: 'agreements',
      title: 'Agreements',
      description: 'Upload, preview, and manage signed MoUs, training agreements, versions, and expiry alerts.',
      count: `${mockAgreements.length} Agreements`,
      icon: FileCheck2,
      iconBg: 'bg-danger/15 text-danger',
      borderHover: 'hover:border-danger',
      badgeColor: 'bg-danger/15 text-danger border-danger/30',
    },
  ];

  // Outcome breakdown bars
  const outcomeGroups = [
    { label: 'Interested', count: mockCollegeVisits.filter((v) => v.outcome === 'Interested').length, color: 'bg-success' },
    { label: 'Tie-up in Discussion / Completed', count: mockCollegeVisits.filter((v) => v.outcome === 'Tie-up in Discussion' || v.outcome === 'Tie-up Completed').length, color: 'bg-accent' },
    { label: 'Proposal / Meeting', count: mockCollegeVisits.filter((v) => v.outcome === 'Proposal Requested' || v.outcome === 'Meeting Scheduled').length, color: 'bg-info' },
    { label: 'Follow-up Required', count: mockCollegeVisits.filter((v) => v.outcome === 'Follow-up Required').length, color: 'bg-warning' },
    { label: 'Not Interested', count: mockCollegeVisits.filter((v) => v.outcome === 'Not Interested').length, color: 'bg-danger' },
  ];
  const maxOutcome = Math.max(1, ...outcomeGroups.map((g) => g.count));

  const recentVisits = [...mockCollegeVisits]
    .sort((a, b) => b.visitDate.localeCompare(a.visitDate))
    .slice(0, 5);

  const pendingFollowUps = [...mockSalesFollowUps]
    .filter((f) => f.status === 'Pending' || f.status === 'Overdue')
    .sort((a, b) => (a.status === 'Overdue' ? -1 : b.status === 'Overdue' ? 1 : a.followUpDate.localeCompare(b.followUpDate)))
    .slice(0, 5);

  return (
    <div className="space-y-6">
      {/* Top Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {topStats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="p-3.5 rounded-2xl bg-surface border border-border shadow-sm flex flex-col justify-between"
            >
              <div className="flex items-center justify-between mb-2">
                <span className={`w-8 h-8 rounded-xl flex items-center justify-center ${stat.color}`}>
                  <Icon className="w-4 h-4" />
                </span>
              </div>
              <div>
                <p className="text-xl font-black text-text leading-none">{stat.value}</p>
                <p className="text-[11px] font-bold text-text mt-1">{stat.label}</p>
                <p className="text-[10px] text-muted mt-0.5">{stat.sub}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Box-Based Navigation */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-sm font-bold text-text">Sales Department Modules</h2>
            <p className="text-xs text-muted">Click any module card to open its workspace directly</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onNavigate('followups')}
              className="px-3 py-1.5 rounded-xl bg-warning/15 text-warning border border-warning/30 text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <CalendarClock className="w-3.5 h-3.5" />
              Follow-ups ({pendingFollowUpsCount})
            </button>
            <button
              onClick={() => onNavigate('analytics')}
              className="px-3 py-1.5 rounded-xl bg-accent-soft text-accent border border-accent/30 text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Analytics & Reports
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {navCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                onClick={() => onNavigate(card.id)}
                className={`group text-left p-5 rounded-2xl bg-surface border border-border ${card.borderHover} shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-4`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${card.iconBg}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${card.badgeColor}`}>
                    {card.count}
                  </span>
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-text group-hover:text-accent transition-colors flex items-center justify-between">
                    {card.title}
                    <ArrowRight className="w-4 h-4 opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all text-accent" />
                  </h3>
                  <p className="text-xs text-muted mt-1 leading-relaxed">
                    {card.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Recent Activity + Mini Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent College Visits */}
        <div className="p-5 rounded-2xl bg-surface border border-border shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-text flex items-center gap-2">
              <MapPin className="w-4 h-4 text-accent" />
              Recent College Visits
            </h3>
            <button onClick={() => onNavigate('visits')} className="text-xs font-bold text-accent hover:underline">
              View All
            </button>
          </div>
          <div className="space-y-2.5">
            {recentVisits.map((visit) => (
              <div
                key={visit.id}
                onClick={() => onNavigate('college', visit.collegeId)}
                className="p-3 rounded-xl bg-surface-2/50 border border-border cursor-pointer transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-bold text-text truncate">{visit.collegeName}</p>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-accent-soft text-accent shrink-0">
                    {visit.outcome}
                  </span>
                </div>
                <div className="flex items-center justify-between mt-1.5 text-[11px] text-muted">
                  <span>{visit.assignedEmployee}</span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3" /> {visit.visitDate}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Pending & Overdue Follow-ups */}
        <div className="p-5 rounded-2xl bg-surface border border-border shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-text flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-warning" />
              Pending & Overdue Follow-ups
            </h3>
            <button onClick={() => onNavigate('followups')} className="text-xs font-bold text-accent hover:underline">
              Open Tracker
            </button>
          </div>
          <div className="space-y-2.5">
            {pendingFollowUps.map((fu) => (
              <div
                key={fu.id}
                onClick={() => fu.collegeId && onNavigate('college', fu.collegeId)}
                className={`p-3 rounded-xl border transition-colors ${
                  fu.status === 'Overdue'
                    ? 'bg-danger/15 border-danger/30'
                    : 'bg-surface-2/50 border-border'
                } ${fu.collegeId ? 'cursor-pointer hover:border-accent/30' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-bold text-text">{fu.title}</p>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 flex items-center gap-1 ${
                      fu.status === 'Overdue'
                        ? 'bg-danger/15 text-danger'
                        : 'bg-warning/15 text-warning'
                    }`}
                  >
                    {fu.status === 'Overdue' ? <AlertCircle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                    {fu.status}
                  </span>
                </div>
                <div className="flex items-center justify-between mt-1.5 text-[11px] text-muted">
                  <span className="truncate">{fu.relatedCollege} • {fu.assignedEmployee}</span>
                  <span className="font-semibold shrink-0">{fu.followUpDate}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Mini Analytics: Visits by Outcome */}
        <div className="p-5 rounded-2xl bg-surface border border-border shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-text flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-success" />
              Visits by Outcome
            </h3>
            <button onClick={() => onNavigate('analytics')} className="text-xs font-bold text-accent hover:underline">
              Full Report
            </button>
          </div>
          <div className="space-y-3">
            {outcomeGroups.map((g) => (
              <div key={g.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-text">{g.label}</span>
                  <span className="font-bold text-text">{g.count}</span>
                </div>
                <div className="w-full h-2 rounded-full bg-surface-2 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${g.color}`}
                    style={{ width: `${Math.round((g.count / maxOutcome) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-border">
            <p className="text-[11px] font-bold text-muted mb-2">Quick College Profiles</p>
            <div className="flex flex-wrap gap-1.5">
              {mockColleges.slice(0, 6).map((c) => (
                <button
                  key={c.id}
                  onClick={() => onNavigate('college', c.id)}
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-accent-soft text-accent border border-accent/30 transition-colors"
                >
                  {c.name.split('(')[0].trim()}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
