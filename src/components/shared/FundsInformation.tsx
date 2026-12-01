'use client';

import React, { FormEvent, useEffect, useRef, useState } from 'react';
import { FileText, Landmark, Pencil, Plus, Target, X } from 'lucide-react';
import { Employee } from '@/types';

type FundsRecord = {
  id: string;
  title: string;
  category: string;
  amount: number | '';
  source: string;
  purpose: string;
  department: string;
  project: string;
  date: string;
  notes: string;
  receivedInBankAccount?: string;
  fileName: string;
  attachment: File | null;
  campaignSpends?: CampaignSpend[];
};

type CampaignSpend = {
  campaignId: string;
  amountSpent: number | '';
};

type CampaignOption = {
  id: string;
  name: string;
};

type Props = {
  scope: 'Accounts' | 'Media';
  employees: Employee[];
  projects: string[];
  campaignOptions?: CampaignOption[];
};

const INPUT = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-800 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white';

function FundsModal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h2>
          <button ref={closeRef} type="button" onClick={onClose} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800" aria-label="Close dialog"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </section>
    </div>
  );
}

export default function FundsInformation({ scope, employees, projects, campaignOptions = [] }: Props) {
  const [records, setRecords] = useState<FundsRecord[]>(scope === 'Accounts' ? [
    { id: 'AF-001', title: 'Training reimbursement pool', category: 'Department allocation', amount: 275000, source: 'Corporate budget', purpose: 'Support approved employee certification costs', department: 'Accounts', project: 'FY26 Operations', date: '2026-02-14', notes: 'Release in tranches after approved claim review.', receivedInBankAccount: 'HDFC Bank · Operations (last 4: 4821)', fileName: 'accounts-allocation-approval.pdf', attachment: null },
    { id: 'AF-002', title: 'Vendor advance reference', category: 'Advance', amount: 120000, source: 'Finance reserve', purpose: 'Advance for annual audit support', department: 'Accounts', project: 'Audit Readiness', date: '2026-03-06', notes: 'Reference only; not a payment instruction.', receivedInBankAccount: 'ICICI Bank · Corporate (last 4: 7392)', fileName: '', attachment: null },
  ] : [
    { id: 'MF-001', title: 'Digital campaign reserve', category: 'Campaign reserve', amount: 185000, source: 'Marketing budget', purpose: 'Fund paid social promotion for admissions and employer outreach', department: 'Media', project: 'Admissions 2026 / MindLyft Leadership', date: '2026-04-02', notes: 'Coordinate usage with the Media head.', fileName: 'media-campaign-reserve.xlsx', attachment: null, campaignSpends: [{ campaignId: 'META-001', amountSpent: 82500 }, { campaignId: 'META-002', amountSpent: 21500 }] },
    { id: 'MF-002', title: 'Podcast production fund', category: 'Production', amount: 64000, source: 'Department allocation', purpose: 'Seasonal podcast editing and guest travel', department: 'Media', project: 'MindLyft Leaders Podcast', date: '2026-03-18', notes: 'Keep receipts against this reference.', fileName: '', attachment: null },
  ]);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'list' | 'add' | 'view' | 'edit'>('list');
  const [selected, setSelected] = useState<FundsRecord | null>(null);
  const accent = scope === 'Accounts' ? 'violet' : 'rose';

  const empty: FundsRecord = { id: '', title: '', category: '', amount: '', source: '', purpose: '', department: scope === 'Accounts' ? 'Accounts' : 'Media', project: '', date: new Date().toISOString().slice(0, 10), notes: '', receivedInBankAccount: '', fileName: '', attachment: null, campaignSpends: [] };
  const [form, setForm] = useState<FundsRecord>(empty);

  const openAdd = () => { setForm(empty); setMode('add'); };
  const openView = (record: FundsRecord) => { setSelected(record); setMode('view'); };
  const openEdit = (record: FundsRecord) => { setForm({ ...record }); setSelected(record); setMode('edit'); };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (mode === 'edit' && selected) {
      setRecords((current) => current.map((record) => record.id === selected.id ? { ...form, id: selected.id } : record));
      setSelected({ ...form, id: selected.id });
    } else {
      const next = { ...form, id: `${scope === 'Accounts' ? 'AF' : 'MF'}-${String(records.length + 1).padStart(3, '0')}` };
      setRecords((current) => [next, ...current]);
      setSelected(next);
    }
    setMode('view');
  };
  const setField = (field: keyof FundsRecord, value: string | number) => setForm((current) => ({ ...current, [field]: value }));
  const setCampaignSpend = (index: number, field: keyof CampaignSpend, value: string | number) => {
    setForm((current) => ({
      ...current,
      campaignSpends: (current.campaignSpends || []).map((spend, spendIndex) => spendIndex === index
        ? { ...spend, [field]: value }
        : spend),
    }));
  };
  const addCampaignSpend = () => setForm((current) => ({
    ...current,
    campaignSpends: [...(current.campaignSpends || []), { campaignId: '', amountSpent: '' }],
  }));
  const removeCampaignSpend = (index: number) => setForm((current) => ({
    ...current,
    campaignSpends: (current.campaignSpends || []).filter((_, spendIndex) => spendIndex !== index),
  }));
  const campaignName = (campaignId: string) => campaignOptions.find((campaign) => campaign.id === campaignId)?.name || 'Campaign unavailable';
  const handleFile = (file?: File) => setForm((current) => ({ ...current, fileName: file?.name || current.fileName, attachment: file || current.attachment }));
  const openAttachment = (record: FundsRecord) => {
    if (!record.attachment) return;
    const url = URL.createObjectURL(record.attachment);
    const link = document.createElement('a');
    link.href = url;
    link.download = record.attachment.name;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <button type="button" onClick={() => { setMode('list'); setOpen(true); }} className={`group w-full rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-${accent}-300 dark:border-slate-800 dark:bg-slate-900`}>
        <div className="flex items-center justify-between gap-3">
          <span className={`grid h-10 w-10 place-items-center rounded-xl ${scope === 'Accounts' ? 'bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'}`}><Landmark className="h-5 w-5" /></span>
          <span className="rounded-full border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-500 dark:border-slate-700">{records.length} records</span>
        </div>
        <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">{scope} Funds Information</h3>
        <p className="mt-1 text-xs text-slate-500">Reference information and supporting notes</p>
      </button>

      {open && (
        <FundsModal title={`${scope} Funds Information`} onClose={() => setOpen(false)}>
          {mode === 'list' && (
            <>
              <div className="mb-3 flex justify-end"><button type="button" onClick={openAdd} className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-white ${scope === 'Accounts' ? 'bg-violet-600' : 'bg-rose-600'}`}><Plus className="h-3.5 w-3.5" /> Add Information</button></div>
              <div className="space-y-2">
                {records.map((record) => (
                  <article key={record.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                    <button type="button" onClick={() => openView(record)} className="min-w-0 flex-1 text-left">
                      <p className="text-xs font-bold text-slate-900 dark:text-white">{record.title}</p>
                      <p className="mt-1 text-[11px] text-slate-500">{record.category} · {record.department} · {record.date}</p>
                      {scope === 'Accounts' && record.receivedInBankAccount && (
                        <p className="mt-1 text-[11px] text-violet-600 dark:text-violet-300">Received: {record.receivedInBankAccount}</p>
                      )}
                    </button>
                    {record.amount !== '' && <span className="shrink-0 text-xs font-bold text-slate-700 dark:text-slate-200">₹{Number(record.amount).toLocaleString('en-IN')}</span>}
                    <button type="button" onClick={() => openView(record)} className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300">View</button>
                  </article>
                ))}
              </div>
            </>
          )}
          {(mode === 'add' || mode === 'edit') && (
            <form onSubmit={save} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                ['title', 'Title'],
                ['category', 'Category'],
                ['source', 'Source'],
                ['purpose', 'Purpose'],
                ['project', 'Related project'],
                ['date', 'Date'],
              ].map(([field, label]) => (
                <label key={field} className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{label}
                  <input required={field !== 'project'} type={field === 'date' ? 'date' : 'text'} value={String(form[field as keyof FundsRecord] ?? '')} onChange={(event) => setField(field as keyof FundsRecord, event.target.value)} className={`${INPUT} mt-1`} />
                </label>
              ))}
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Amount (optional)<input type="number" min="0" value={form.amount} onChange={(event) => setField('amount', event.target.value === '' ? '' : Number(event.target.value))} className={`${INPUT} mt-1`} /></label>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Related department
                <select value={form.department} onChange={(event) => setField('department', event.target.value)} className={`${INPUT} mt-1`}><option value="">Select department</option>{Array.from(new Set(['Accounts', 'Media', ...employees.map((employee) => employee.department)])).map((department) => <option key={department}>{department}</option>)}</select>
              </label>
              {scope === 'Accounts' && (
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 sm:col-span-2">Received in bank account
                  <input
                    type="text"
                    maxLength={100}
                    autoComplete="off"
                    value={form.receivedInBankAccount || ''}
                    onChange={(event) => setField('receivedInBankAccount', event.target.value)}
                    placeholder="HDFC Bank · Operations (last 4: 4821)"
                    className={`${INPUT} mt-1`}
                  />
                  <span className="mt-1 block text-[10px] font-normal text-slate-400">Optional. Use a bank/nickname and masked last four only — do not enter a full account number.</span>
                </label>
              )}
              {scope === 'Media' && (
                <section className="space-y-3 rounded-xl border border-rose-100 bg-rose-50/50 p-3 dark:border-rose-950/60 dark:bg-rose-950/10 sm:col-span-2" aria-label="Campaign spend">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">Campaign spend</h3>
                      <p className="mt-1 text-[10px] text-slate-500">Manually record the amount spent for each Meta Ads campaign.</p>
                    </div>
                    <button type="button" onClick={addCampaignSpend} disabled={campaignOptions.length === 0} className="flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[10px] font-bold text-rose-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-900 dark:bg-slate-900 dark:text-rose-300">
                      <Plus className="h-3 w-3" /> Add campaign
                    </button>
                  </div>
                  {campaignOptions.length === 0 ? (
                    <p className="rounded-lg bg-white/70 px-3 py-2 text-[10px] text-slate-500 dark:bg-slate-900/60">Add a Meta Ads campaign before recording campaign spend.</p>
                  ) : (form.campaignSpends || []).length === 0 ? (
                    <p className="rounded-lg bg-white/70 px-3 py-2 text-[10px] text-slate-500 dark:bg-slate-900/60">No campaign spend added. Use “Add campaign” to record an amount.</p>
                  ) : (
                    <div className="space-y-2">
                      {(form.campaignSpends || []).map((spend, index) => (
                        <div key={index} className="grid grid-cols-1 items-end gap-2 rounded-lg bg-white/70 p-2 dark:bg-slate-900/60 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.65fr)_auto]">
                          <div className="flex items-center gap-2 sm:col-span-3">
                            <span className="grid h-5 w-5 place-items-center rounded-full bg-rose-100 text-[9px] font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">{index + 1}</span>
                            <span className="text-[10px] font-bold uppercase tracking-wide text-rose-700 dark:text-rose-300">Campaign allocation</span>
                          </div>
                          <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">Campaign
                            <select required value={spend.campaignId} onChange={(event) => setCampaignSpend(index, 'campaignId', event.target.value)} className={`${INPUT} mt-1`}>
                              <option value="">Select campaign</option>
                              {campaignOptions.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}
                            </select>
                          </label>
                          <label className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">Amount spent (₹)
                            <input required type="number" min="0" step="0.01" value={spend.amountSpent} onChange={(event) => setCampaignSpend(index, 'amountSpent', event.target.value === '' ? '' : Number(event.target.value))} className={`${INPUT} mt-1`} />
                          </label>
                          <button type="button" onClick={() => removeCampaignSpend(index)} className="mb-0.5 rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800" aria-label={`Remove campaign spend row ${index + 1}`}>
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 sm:col-span-2">Notes<textarea rows={3} value={form.notes} onChange={(event) => setField('notes', event.target.value)} className={`${INPUT} mt-1`} /></label>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 sm:col-span-2">Supporting file (local only)<input type="file" onChange={(event) => handleFile(event.target.files?.[0])} className="mt-1 block w-full text-xs text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-bold dark:file:bg-slate-800" /></label>
              {form.fileName && <p className="text-[11px] text-slate-500 sm:col-span-2"><FileText className="mr-1 inline h-3.5 w-3.5" />Attached: {form.fileName}</p>}
              <div className="flex justify-end gap-2 pt-1 sm:col-span-2"><button type="button" onClick={() => setMode(selected ? 'view' : 'list')} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 dark:border-slate-700">Cancel</button><button type="submit" className={`rounded-xl px-3 py-2 text-xs font-bold text-white ${scope === 'Accounts' ? 'bg-violet-600' : 'bg-rose-600'}`}>Save</button></div>
            </form>
          )}
          {mode === 'view' && selected && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2 dark:bg-slate-800/60">
                {[
                  ['Title', selected.title], ['Category', selected.category], ['Amount', selected.amount === '' ? 'Not specified' : `₹${Number(selected.amount).toLocaleString('en-IN')}`], ['Source', selected.source],
                  ['Purpose', selected.purpose], ['Department', selected.department], ['Project', selected.project || 'Not specified'], ['Date', selected.date], ['Notes', selected.notes || 'No notes'],
                ].map(([label, value]) => <div key={label}><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-1 text-xs font-medium text-slate-800 dark:text-slate-100">{value}</p></div>)}
                {scope === 'Accounts' && <div><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Received in bank account</p><p className="mt-1 text-xs font-medium text-slate-800 dark:text-slate-100">{selected.receivedInBankAccount || 'Not specified'}</p></div>}
              </div>
              {scope === 'Media' && (
                <section className="rounded-xl border border-rose-100 bg-rose-50/40 p-4 dark:border-rose-950/60 dark:bg-rose-950/10" aria-label="Campaign spend details">
                  <div className="flex items-center gap-2">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"><Target className="h-4 w-4" /></span>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-white">Campaign spend</h3>
                      <p className="mt-0.5 text-[10px] text-slate-500">Manually recorded amounts by campaign</p>
                    </div>
                  </div>
                  {(selected.campaignSpends || []).length > 0 ? (
                    <ul className="mt-3 space-y-2">
                      {(selected.campaignSpends || []).map((spend, index) => (
                        <li key={`${spend.campaignId}-${index}`} className="flex items-center justify-between gap-3 rounded-lg border border-rose-100/80 bg-white px-3 py-2.5 text-xs dark:border-rose-950/50 dark:bg-slate-900/70">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300"><Target className="h-3.5 w-3.5" /></span>
                            <div className="min-w-0">
                              <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Campaign {index + 1}</p>
                              <span className="block truncate font-medium text-slate-700 dark:text-slate-200">{campaignName(spend.campaignId)}</span>
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Amount spent</p>
                            <p className="mt-0.5 font-bold tabular-nums text-slate-900 dark:text-white">{spend.amountSpent === '' ? 'Not specified' : `₹${Number(spend.amountSpent).toLocaleString('en-IN')}`}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-2 text-[11px] text-slate-500">No campaign spend recorded.</p>}
                </section>
              )}
              {selected.fileName && <div className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300"><FileText className="h-4 w-4" /><span className="flex-1 truncate">{selected.fileName}</span>{selected.attachment ? <button type="button" onClick={() => openAttachment(selected)} className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold dark:border-slate-700">Open / Download</button> : <span className="text-[10px] text-slate-400">Seed reference</span>}</div>}
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setMode('list')} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 dark:border-slate-700">Back</button><button type="button" onClick={() => openEdit(selected)} className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2 text-xs font-bold text-white"><Pencil className="h-3.5 w-3.5" /> Edit</button></div>
            </div>
          )}
        </FundsModal>
      )}
    </>
  );
}
