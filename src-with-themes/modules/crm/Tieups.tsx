'use client';

import React, { useState, useMemo } from 'react';
import {
  Tieup,
  PartnershipStatus,
  mockTieups,
} from '@/data/mock/salesCRM';

// ─── Helpers ────────────────────────────────────────────────────────────────

const statusColors: Record<PartnershipStatus, string> = {
  'Initial Discussion': 'bg-surface-2 text-text border-border',
  Interested: 'bg-info/15 text-info border-info/30',
  'Proposal Shared': 'bg-accent-soft text-accent border-accent/30',
  'Under Negotiation': 'bg-warning/15 text-warning border-warning/30',
  'Agreement Pending': 'bg-warning/15 text-warning border-warning/30',
  Signed: 'bg-accent-soft text-accent border-accent/30',
  Active: 'bg-success/15 text-success border-success/30',
  Expired: 'bg-danger/15 text-danger border-danger/30',
  Terminated: 'bg-danger/15 text-danger border-danger',
};

const statusDot: Record<PartnershipStatus, string> = {
  'Initial Discussion': 'bg-border',
  Interested: 'bg-info',
  'Proposal Shared': 'bg-accent',
  'Under Negotiation': 'bg-warning',
  'Agreement Pending': 'bg-warning',
  Signed: 'bg-accent',
  Active: 'bg-success',
  Expired: 'bg-danger',
  Terminated: 'bg-danger',
};

const TAB_FILTERS: { label: string; value: PartnershipStatus | 'All' }[] = [
  { label: 'All', value: 'All' },
  { label: 'Active', value: 'Active' },
  { label: 'Signed', value: 'Signed' },
  { label: 'Under Negotiation', value: 'Under Negotiation' },
  { label: 'Expired', value: 'Expired' },
  { label: 'Initial Discussion', value: 'Initial Discussion' },
];

function isNearExpiry(dateStr?: string): boolean {
  if (!dateStr) return false;
  const diff = new Date(dateStr).getTime() - Date.now();
  return diff > 0 && diff < 30 * 24 * 60 * 60 * 1000;
}

function fmt(dateStr?: string) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

// ─── Empty Form ──────────────────────────────────────────────────────────────

const emptyForm = (): Partial<Tieup> => ({
  collegeName: '',
  location: '',
  partnershipType: '',
  status: 'Initial Discussion',
  assignedEmployee: '',
  initialDiscussionDate: '',
  scopeOfCollaboration: '',
});

// ─── Modal ───────────────────────────────────────────────────────────────────

function TieupModal({
  initial,
  onClose,
  onSave,
}: {
  initial: Partial<Tieup>;
  onClose: () => void;
  onSave: (t: Partial<Tieup>) => void;
}) {
  const [form, setForm] = useState<Partial<Tieup>>(initial);

  const field = (
    label: string,
    key: keyof Tieup,
    type = 'text',
    opts?: string[]
  ) => (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-medium text-muted">{label}</label>
      {opts ? (
        <select
          className="border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
          value={(form[key] as string) ?? ''}
          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        >
          {opts.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : type === 'textarea' ? (
        <textarea
          rows={3}
          className="border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent resize-none"
          value={(form[key] as string) ?? ''}
          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        />
      ) : (
        <input
          type={type}
          className="border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
          value={(form[key] as string) ?? ''}
          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        />
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/40 backdrop-blur-sm">
      <div className="bg-surface rounded-2xl shadow-2xl w-full max-w-2xl mx-4 max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-surface px-6 py-4 border-b flex items-center justify-between rounded-t-2xl">
          <h2 className="text-lg font-semibold text-text">
            {initial.id ? 'Edit Tie-up' : 'Add New Tie-up'}
          </h2>
          <button
            onClick={onClose}
            className="text-muted hover:text-text text-2xl leading-none"
          >
            ×
          </button>
        </div>
        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {field('College Name', 'collegeName')}
          {field('Location', 'location')}
          {field('Partnership Type', 'partnershipType')}
          {field('Status', 'status', 'text', [
            'Initial Discussion',
            'Interested',
            'Proposal Shared',
            'Under Negotiation',
            'Agreement Pending',
            'Signed',
            'Active',
            'Expired',
            'Terminated',
          ] as PartnershipStatus[])}
          {field('Assigned Employee', 'assignedEmployee')}
          {field('Initial Discussion Date', 'initialDiscussionDate', 'date')}
          {field('Agreement Signing Date', 'agreementSigningDate', 'date')}
          {field('Expiry Date', 'expiryDate', 'date')}
          <div className="sm:col-span-2">
            {field('Scope of Collaboration', 'scopeOfCollaboration', 'textarea')}
          </div>
        </div>
        <div className="sticky bottom-0 bg-surface px-6 py-4 border-t flex justify-end gap-3 rounded-b-2xl">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-border text-sm text-muted hover:bg-surface"
          >
            Cancel
          </button>
          <button
            onClick={() => onSave(form)}
            className="px-5 py-2 rounded-lg bg-accent text-accent-contrast text-sm font-medium hover:bg-accent/90"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Card ────────────────────────────────────────────────────────────────────

function TieupCard({
  tieup,
  onViewCollege,
  onEdit,
}: {
  tieup: Tieup;
  onViewCollege: (id: string) => void;
  onEdit: (t: Tieup) => void;
}) {
  const nearExpiry = isNearExpiry(tieup.expiryDate);

  return (
    <div className="bg-surface rounded-2xl border border-border shadow-sm hover:shadow-md transition-shadow flex flex-col gap-4 p-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <button
            className="font-bold text-text text-sm hover:text-accent text-left leading-snug"
            onClick={() => onViewCollege(tieup.collegeId)}
          >
            {tieup.collegeName}
          </button>
          <p className="text-xs text-muted mt-0.5">{tieup.location}</p>
        </div>
        <span
          className={`text-xs font-semibold px-2.5 py-1 rounded-full border whitespace-nowrap ${statusColors[tieup.status]}`}
        >
          <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1.5 ${statusDot[tieup.status]}`} />
          {tieup.status}
        </span>
      </div>

      {/* Badges */}
      <div className="flex flex-wrap gap-2">
        <span className="text-xs bg-surface-2 text-muted px-2 py-0.5 rounded-full border border-border">
          {tieup.partnershipType}
        </span>
      </div>

      {/* Details */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-muted">
        <div>
          <span className="text-muted">Assigned:</span>{' '}
          <span className="font-medium text-text">{tieup.assignedEmployee}</span>
        </div>
        <div>
          <span className="text-muted">Discussion:</span>{' '}
          <span className="font-medium text-text">{fmt(tieup.initialDiscussionDate)}</span>
        </div>
        {tieup.agreementSigningDate && (
          <div>
            <span className="text-muted">Signed:</span>{' '}
            <span className="font-medium text-text">{fmt(tieup.agreementSigningDate)}</span>
          </div>
        )}
        {tieup.expiryDate && (
          <div>
            <span className={nearExpiry ? 'text-danger font-semibold' : 'text-muted'}>
              Expiry:
            </span>{' '}
            <span className={`font-medium ${nearExpiry ? 'text-danger' : 'text-text'}`}>
              {fmt(tieup.expiryDate)}
              {nearExpiry && ' ⚠️'}
            </span>
          </div>
        )}
      </div>

      {/* Scope */}
      {tieup.scopeOfCollaboration && (
        <p className="text-xs text-muted leading-relaxed line-clamp-2">
          {tieup.scopeOfCollaboration}
        </p>
      )}

      {/* Actions */}
      <div className="flex gap-2 mt-auto pt-1">
        <button
          onClick={() => onViewCollege(tieup.collegeId)}
          className="flex-1 text-xs py-1.5 rounded-lg border border-accent/30 text-accent hover:bg-accent-soft font-medium"
        >
          View
        </button>
        <button
          onClick={() => onEdit(tieup)}
          className="flex-1 text-xs py-1.5 rounded-lg border border-border text-muted hover:bg-surface font-medium"
        >
          Edit
        </button>
      </div>
    </div>
  );
}

// ─── Table Row ───────────────────────────────────────────────────────────────

function TieupTableRow({
  tieup,
  onViewCollege,
  onEdit,
}: {
  tieup: Tieup;
  onViewCollege: (id: string) => void;
  onEdit: (t: Tieup) => void;
}) {
  return (
    <tr className="hover:bg-surface transition-colors">
      <td className="px-4 py-3">
        <button
          className="font-medium text-sm text-accent hover:underline text-left"
          onClick={() => onViewCollege(tieup.collegeId)}
        >
          {tieup.collegeName}
        </button>
        <div className="text-xs text-muted">{tieup.location}</div>
      </td>
      <td className="px-4 py-3 text-sm text-muted">{tieup.partnershipType}</td>
      <td className="px-4 py-3">
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${statusColors[tieup.status]}`}>
          {tieup.status}
        </span>
      </td>
      <td className="px-4 py-3 text-sm text-muted">{tieup.assignedEmployee}</td>
      <td className="px-4 py-3 text-sm text-muted">{fmt(tieup.initialDiscussionDate)}</td>
      <td className="px-4 py-3 text-sm text-muted">{fmt(tieup.agreementSigningDate)}</td>
      <td className={`px-4 py-3 text-sm font-medium ${isNearExpiry(tieup.expiryDate) ? 'text-danger' : 'text-muted'}`}>
        {fmt(tieup.expiryDate)}
      </td>
      <td className="px-4 py-3">
        <div className="flex gap-2">
          <button
            onClick={() => onViewCollege(tieup.collegeId)}
            className="text-xs px-3 py-1 rounded-lg border border-accent/30 text-accent hover:bg-accent-soft"
          >
            View
          </button>
          <button
            onClick={() => onEdit(tieup)}
            className="text-xs px-3 py-1 rounded-lg border border-border text-muted hover:bg-surface"
          >
            Edit
          </button>
        </div>
      </td>
    </tr>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────────

export default function Tieups({
  onViewCollege,
}: {
  onViewCollege: (collegeId: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<PartnershipStatus | 'All'>('All');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [tieups, setTieups] = useState<Tieup[]>(mockTieups);
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Partial<Tieup> | null>(null);
  const [sortKey, setSortKey] = useState<keyof Tieup>('collegeName');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Filtered list
  const filtered = useMemo(() => {
    return tieups.filter((t) =>
      activeTab === 'All' ? true : t.status === activeTab
    );
  }, [tieups, activeTab]);

  // Sorted (table)
  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      const av = (a[sortKey] ?? '') as string;
      const bv = (b[sortKey] ?? '') as string;
      return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
  }, [filtered, sortKey, sortDir]);

  // Stats
  const stats = useMemo(() => ({
    active: tieups.filter((t) => t.status === 'Active').length,
    signed: tieups.filter((t) => t.status === 'Signed').length,
    pending: tieups.filter((t) =>
      ['Initial Discussion', 'Interested', 'Proposal Shared', 'Under Negotiation', 'Agreement Pending'].includes(t.status)
    ).length,
    expired: tieups.filter((t) => t.status === 'Expired').length,
  }), [tieups]);

  function openAdd() {
    setEditTarget(emptyForm());
    setModalOpen(true);
  }

  function openEdit(t: Tieup) {
    setEditTarget(t);
    setModalOpen(true);
  }

  function handleSave(form: Partial<Tieup>) {
    if (form.id) {
      setTieups((prev) => prev.map((t) => (t.id === form.id ? { ...t, ...form } as Tieup : t)));
    } else {
      const newTieup: Tieup = {
        ...form,
        id: `tu-${Date.now()}`,
        collegeId: `col-${Date.now()}`,
      } as Tieup;
      setTieups((prev) => [newTieup, ...prev]);
    }
    setModalOpen(false);
    setEditTarget(null);
  }

  function toggleSort(key: keyof Tieup) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  const SortIcon = ({ col }: { col: keyof Tieup }) =>
    sortKey === col ? (
      <span className="ml-1 text-accent">{sortDir === 'asc' ? '↑' : '↓'}</span>
    ) : (
      <span className="ml-1 text-muted">↕</span>
    );

  return (
    <div className="min-h-screen bg-surface">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">

        {/* ── Header ── */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-text">Tie-ups & Partnerships</h1>
            <p className="text-sm text-muted mt-0.5">
              {tieups.length} partnerships total
            </p>
          </div>
          <div className="flex items-center gap-3">
            {/* View toggle */}
            <div className="flex border border-border rounded-lg overflow-hidden">
              <button
                onClick={() => setViewMode('grid')}
                className={`px-3 py-2 text-sm flex items-center gap-1.5 ${viewMode === 'grid' ? 'bg-accent text-accent-contrast' : 'bg-surface text-muted hover:bg-surface'}`}
              >
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                  <path d="M5 3a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2V5a2 2 0 00-2-2H5zm0 8a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2v-2a2 2 0 00-2-2H5zm6-6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V5zm0 8a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
                </svg>
                Grid
              </button>
              <button
                onClick={() => setViewMode('table')}
                className={`px-3 py-2 text-sm flex items-center gap-1.5 ${viewMode === 'table' ? 'bg-accent text-accent-contrast' : 'bg-surface text-muted hover:bg-surface'}`}
              >
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M5 4a3 3 0 00-3 3v6a3 3 0 003 3h10a3 3 0 003-3V7a3 3 0 00-3-3H5zm-1 9v-1h5v2H5a1 1 0 01-1-1zm7 1h4a1 1 0 001-1v-1h-5v2zm0-4h5V8h-5v2zM9 8H4v2h5V8z" clipRule="evenodd" />
                </svg>
                Table
              </button>
            </div>
            <button
              onClick={openAdd}
              className="flex items-center gap-2 bg-accent hover:bg-accent/90 text-accent-contrast text-sm font-medium px-4 py-2 rounded-lg shadow-sm transition-colors"
            >
              <span className="text-lg leading-none">+</span> Add Tie-up
            </button>
          </div>
        </div>

        {/* ── Stats Row ── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { label: 'Active Partnerships', value: stats.active, color: 'emerald' },
            { label: 'Signed Agreements', value: stats.signed, color: 'violet' },
            { label: 'Pending', value: stats.pending, color: 'amber' },
            { label: 'Expired', value: stats.expired, color: 'rose' },
          ].map((s) => (
            <div
              key={s.label}
              className="bg-surface rounded-xl border border-border shadow-sm px-5 py-4 flex flex-col gap-1"
            >
              <span className="text-xs text-muted">{s.label}</span>
              <span className={`text-2xl font-bold text-${s.color}-600`}>{s.value}</span>
            </div>
          ))}
        </div>

        {/* ── Tabs ── */}
        <div className="flex gap-1 overflow-x-auto pb-1">
          {TAB_FILTERS.map((tab) => {
            const count =
              tab.value === 'All'
                ? tieups.length
                : tieups.filter((t) => t.status === tab.value).length;
            return (
              <button
                key={tab.value}
                onClick={() => setActiveTab(tab.value)}
                className={`flex-shrink-0 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  activeTab === tab.value
                    ? 'bg-accent text-accent-contrast shadow-sm'
                    : 'bg-surface text-muted border border-border hover:bg-surface'
                }`}
              >
                {tab.label}
                <span className={`ml-2 text-xs px-1.5 py-0.5 rounded-full ${activeTab === tab.value ? 'bg-accent text-accent-contrast' : 'bg-surface-2 text-muted'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* ── Content ── */}
        {viewMode === 'grid' ? (
          filtered.length === 0 ? (
            <div className="text-center py-16 text-muted">
              No tie-ups found for "{activeTab}".
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {filtered.map((t) => (
                <TieupCard
                  key={t.id}
                  tieup={t}
                  onViewCollege={onViewCollege}
                  onEdit={openEdit}
                />
              ))}
            </div>
          )
        ) : (
          <div className="bg-surface rounded-2xl border border-border shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-surface border-b border-border">
                    {(
                      [
                        { label: 'College', key: 'collegeName' },
                        { label: 'Type', key: 'partnershipType' },
                        { label: 'Status', key: 'status' },
                        { label: 'Assigned', key: 'assignedEmployee' },
                        { label: 'Discussion Date', key: 'initialDiscussionDate' },
                        { label: 'Signed Date', key: 'agreementSigningDate' },
                        { label: 'Expiry', key: 'expiryDate' },
                        { label: 'Actions', key: null },
                      ] as { label: string; key: keyof Tieup | null }[]
                    ).map((col) => (
                      <th
                        key={col.label}
                        className="px-4 py-3 text-xs font-semibold text-muted uppercase tracking-wider cursor-pointer select-none"
                        onClick={() => col.key && toggleSort(col.key)}
                      >
                        {col.label}
                        {col.key && <SortIcon col={col.key} />}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sorted.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-muted">
                        No records found.
                      </td>
                    </tr>
                  ) : (
                    sorted.map((t) => (
                      <TieupTableRow
                        key={t.id}
                        tieup={t}
                        onViewCollege={onViewCollege}
                        onEdit={openEdit}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ── Modal ── */}
      {modalOpen && editTarget && (
        <TieupModal
          initial={editTarget}
          onClose={() => { setModalOpen(false); setEditTarget(null); }}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
