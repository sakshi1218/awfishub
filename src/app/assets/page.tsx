'use client';

import React, { useState } from 'react';
import { ArrowRightLeft, ChevronDown, HardDrive, History, Laptop, Lock, Package, RotateCcw, Smartphone } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { CompanyAsset } from '@/types';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { EmptyState } from '@/components/shared/EmptyState';

type AssetTab = 'laptop' | 'phone' | 'other';

const ASSET_TABS = [
  { id: 'laptop', label: 'Laptop', icon: Laptop, iconStyle: 'bg-accent text-accent-foreground' },
  { id: 'phone', label: 'Phone', icon: Smartphone, iconStyle: 'bg-accent text-accent-foreground' },
  { id: 'other', label: 'Other', icon: Package, iconStyle: 'bg-accent text-accent-foreground' },
] as const;

const ASSET_CATEGORIES_BY_TAB: Record<AssetTab, CompanyAsset['category'][]> = {
  laptop: ['Laptops'],
  phone: ['Mobile phones', 'SIM cards'],
  other: ['Cameras', 'Accessories', 'Software licenses', 'Email accounts', 'Other company property'],
};

export default function AssetsPage() {
  const { assets, employees, currentEmployee, isChairperson, assignAsset, returnAsset } = useApp();
  const [assignTarget, setAssignTarget] = useState<CompanyAsset | null>(null);
  const [assignEmpId, setAssignEmpId] = useState(employees[0]?.id || '');
  const [activeTab, setActiveTab] = useState<AssetTab>('laptop');
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  // Chairperson sees full company-wide inventory & purchase prices; other employees see ONLY their own assigned assets
  const visibleAssets = isChairperson
    ? assets
    : assets.filter((a) => a.assignedToId === currentEmployee.id);
  const filteredAssets = visibleAssets.filter((asset) =>
    ASSET_CATEGORIES_BY_TAB[activeTab].includes(asset.category)
  );

  return (
    <div className="assets-workspace space-y-6">
      <PageHeader
        title={isChairperson ? 'Company Asset Inventory' : 'My Assigned Company Assets'}
        subtitle={
          isChairperson
            ? 'Lifecycle: Available → Assigned → In Use → Return Pending → Returned • Includes purchase references & custody history.'
            : 'Personal view of company hardware, SIM cards, and software seats assigned to you.'
        }
        icon={HardDrive}
        badge={isChairperson ? `${assets.length} Total Assets` : `${visibleAssets.length} Assigned to You`}
      />

      {!isChairperson && (
        <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-muted/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
          <Lock className="w-4 h-4 text-slate-500 shrink-0" />
          Company-wide asset inventory and purchase prices are visible only in the Chairperson interface.
        </div>
      )}

      <div role="tablist" aria-label="Asset categories" className="grid grid-cols-1 overflow-hidden rounded-2xl border border-border bg-card shadow-sm divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {ASSET_TABS.map((tab) => {
          const selected = activeTab === tab.id;
          const Icon = tab.icon;
          const count = visibleAssets.filter((asset) =>
            ASSET_CATEGORIES_BY_TAB[tab.id].includes(asset.category)
          ).length;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-16 w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors sm:px-4 ${
                selected
                  ? 'bg-accent/70 border-b-2 border-b-primary'
                  : 'bg-card hover:bg-muted'
              }`}
            >
              <span className="flex items-center gap-2">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tab.iconStyle}`}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="text-sm font-semibold text-foreground">{tab.label}</span>
              </span>
              <span className="text-base font-bold text-foreground">{count}</span>
            </button>
          );
        })}
      </div>

      {filteredAssets.length === 0 ? (
        <EmptyState
          title="No Assets Currently Assigned"
          description="You do not have any company laptops, cameras, SIM cards, or hardware assigned in your custody."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredAssets.map((asset) => (
            <div key={asset.id} className="p-5 rounded-2xl bg-card border border-border shadow-sm space-y-3 text-xs">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <span className="font-mono text-[10px] font-bold text-[#607c1e] dark:text-primary">{asset.id} • {asset.category}</span>
                  <h3 className="text-sm font-bold text-foreground mt-0.5">{asset.name}</h3>
                </div>
                <StatusBadge
                  label={asset.status}
                  variant={asset.status === 'Available' ? 'success' : asset.status === 'Return Pending' ? 'danger' : 'info'}
                />
              </div>

              <div className="p-3 rounded-xl bg-muted/70 text-foreground space-y-1">
                <p>Serial: <span className="font-mono">{asset.serialNumber}</span></p>
                <p>Condition: <b>{asset.condition}</b></p>
                <p>Custody: <b>{asset.assignedToName || 'Unassigned (Available)'}</b></p>
                {asset.issueDate && <p className="text-muted-foreground">Issued: {asset.issueDate}</p>}
                {isChairperson && (
                  <p className="text-[#526c1f] dark:text-primary font-bold pt-1">
                    Purchase Value: ₹{asset.purchaseValue.toLocaleString('en-IN')} ({asset.purchaseRef})
                  </p>
                )}
              </div>

              <div className="overflow-hidden rounded-xl border border-border">
                <button
                  type="button"
                  aria-expanded={expandedHistoryId === asset.id}
                  aria-controls={`asset-history-${asset.id}`}
                  onClick={() => setExpandedHistoryId((current) => current === asset.id ? null : asset.id)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-muted"
                >
                  <span className="flex min-w-0 items-center gap-2 font-semibold text-foreground">
                    <History className="h-3.5 w-3.5 shrink-0 text-[#607c1e] dark:text-primary" />
                    <span className="truncate">Custody history</span>
                    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                      {asset.custodyHistory.length}
                    </span>
                  </span>
                  <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${expandedHistoryId === asset.id ? 'rotate-180' : ''}`} />
                </button>
                {expandedHistoryId === asset.id && (
                  <div id={`asset-history-${asset.id}`} className="border-t border-border bg-muted/50 px-3 py-3">
                    <p className="mb-2 text-[10px] font-medium text-muted-foreground">Previous holders · demo history</p>
                    {asset.custodyHistory.length ? (
                      <ol aria-label={`Custody history for ${asset.name}`} className="space-y-2.5">
                        {asset.custodyHistory.map((entry, index) => {
                          const isCurrentHolder =
                            !entry.returned &&
                            entry.employeeName === asset.assignedToName &&
                            asset.status !== 'Available';
                          return (
                            <li key={`${entry.employeeName}-${entry.issued}-${index}`} className="flex items-start gap-2.5">
                              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${isCurrentHolder ? 'bg-primary' : 'bg-slate-300 dark:bg-slate-600'}`} />
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                                  <span className="font-semibold text-foreground">{entry.employeeName}</span>
                                  <span className={`rounded-full px-2 py-0.5 text-[9px] font-semibold ${isCurrentHolder ? 'bg-accent text-[#526c1f] dark:text-primary' : 'bg-muted text-muted-foreground'}`}>
                                    {isCurrentHolder ? 'Current holder' : 'Previous holder'}
                                  </span>
                                </span>
                                <span className="mt-1 block text-[10px] text-muted-foreground">
                                  Issued {entry.issued}{entry.returned ? ` · Returned ${entry.returned}` : isCurrentHolder ? ' · Not yet returned' : ' · Return date not recorded'}
                                </span>
                              </span>
                            </li>
                          );
                        })}
                      </ol>
                    ) : (
                      <p className="text-[10px] text-muted-foreground">No custody history has been recorded for this asset.</p>
                    )}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                {isChairperson && asset.status === 'Available' && (
                  <button
                    onClick={() => setAssignTarget(asset)}
                    className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground font-bold flex items-center gap-1 transition hover:bg-primary-hover"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" /> Assign Asset
                  </button>
                )}
                {asset.status !== 'Available' && (
                  <button
                    onClick={() => returnAsset(asset.id, isChairperson ? 'Available' : 'Return Pending')}
                    className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground font-bold flex items-center gap-1 transition hover:bg-primary-hover"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> {isChairperson ? 'Mark Returned' : 'Initiate Return'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {assignTarget && isChairperson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-card border border-border rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-3 text-sm">
            <h3 className="text-base font-bold text-foreground">Assign Asset: {assignTarget.name}</h3>
            <select value={assignEmpId} onChange={(e) => setAssignEmpId(e.target.value)} className="w-full p-2.5 rounded-xl border border-border bg-muted text-foreground">
              {employees.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.permanentId})</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <button onClick={() => setAssignTarget(null)} className="px-3 py-1.5 text-muted-foreground">Cancel</button>
              <button
                onClick={() => {
                  assignAsset(assignTarget.id, assignEmpId);
                  setAssignTarget(null);
                }}
                className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground font-bold transition hover:bg-primary-hover"
              >
                Confirm Assignment
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
