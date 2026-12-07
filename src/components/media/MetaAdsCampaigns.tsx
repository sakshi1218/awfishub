'use client';

import React, { FormEvent, useEffect, useRef, useState } from 'react';
import { CalendarDays, ExternalLink, FileText, Pencil, Plus, Target, Users, X } from 'lucide-react';
import { Employee } from '@/types';

type CampaignStatus = 'Draft' | 'Planned' | 'Active' | 'Paused' | 'Completed' | 'Cancelled';
type Campaign = {
  id: string;
  name: string;
  objective: string;
  platform: 'Facebook' | 'Instagram' | 'Both';
  startDate: string;
  endDate: string;
  status: CampaignStatus;
  audience: string;
  description: string;
  employeeId: string;
  project: string;
  creativeName: string;
  creativeFile: File | null;
  campaignUrl: string;
  budget: number;
  spent: number;
  impressions: number;
  reach: number;
  clicks: number;
  leads: number;
  engagement: number;
  cpl: number | '';
  observations: string;
  history: string[];
};

type Props = { employees: Employee[]; projects: string[] };
const STATUS: CampaignStatus[] = ['Draft', 'Planned', 'Active', 'Paused', 'Completed', 'Cancelled'];
const INPUT = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-800 outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white';

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section role="dialog" aria-modal="true" aria-label={title} className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h2><button ref={closeRef} type="button" onClick={onClose} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 dark:border-slate-700" aria-label="Close dialog"><X className="h-4 w-4" /></button></div>
        {children}
      </section>
    </div>
  );
}

const seedCampaigns = (employees: Employee[]): Campaign[] => {
  const assignee = employees.find((employee) => employee.department === 'Media')?.permanentId || employees[0]?.permanentId || '';
  return [
    { id: 'META-001', name: 'Admissions Lead Sprint', objective: 'Lead generation', platform: 'Both', startDate: '2026-05-04', endDate: '2026-05-31', status: 'Active', audience: 'Parents and professionals aged 25–44 in Delhi NCR', description: 'Generate qualified course enquiries for the summer admission cycle.', employeeId: assignee, project: 'Admissions 2026', creativeName: 'admissions-summer-carousel.zip', creativeFile: null, campaignUrl: 'https://ads.example.com/campaign/admissions-2026', budget: 240000, spent: 168500, impressions: 428900, reach: 311200, clicks: 18420, leads: 842, engagement: 12640, cpl: 200, observations: 'Carousels are outperforming single-image placements in the 25–34 segment.', history: ['30 Apr 2026: Campaign created in Draft', '03 May 2026: Status changed to Active', '12 May 2026: Performance updated — ₹168,500 spent'] },
    { id: 'META-002', name: 'MindLyft Employer Webinar', objective: 'Event promotion', platform: 'Instagram', startDate: '2026-06-10', endDate: '2026-06-22', status: 'Planned', audience: 'HR leaders and learning managers', description: 'Promote registrations for the employer wellbeing webinar.', employeeId: assignee, project: 'MindLyft Leadership', creativeName: 'webinar-reel-storyboard.pdf', creativeFile: null, campaignUrl: '', budget: 95000, spent: 0, impressions: 0, reach: 0, clicks: 0, leads: 0, engagement: 0, cpl: '', observations: 'Creative review scheduled before launch.', history: ['18 Apr 2026: Campaign created in Planned'] },
  ];
};

export default function MetaAdsCampaigns({ employees, projects }: Props) {
  const [campaigns, setCampaigns] = useState<Campaign[]>(() => seedCampaigns(employees));
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'list' | 'add' | 'view' | 'edit'>('list');
  const [selected, setSelected] = useState<Campaign | null>(null);
  const empty: Campaign = { id: '', name: '', objective: '', platform: 'Both', startDate: new Date().toISOString().slice(0, 10), endDate: '', status: 'Draft', audience: '', description: '', employeeId: employees[0]?.permanentId || '', project: '', creativeName: '', creativeFile: null, campaignUrl: '', budget: 0, spent: 0, impressions: 0, reach: 0, clicks: 0, leads: 0, engagement: 0, cpl: '', observations: '', history: [] };
  const [form, setForm] = useState<Campaign>(empty);
  const [cplError, setCplError] = useState('');
  const setField = (field: keyof Campaign, value: string | number) => setForm((current) => ({ ...current, [field]: value }));
  const openAdd = () => { setForm({ ...empty, history: [`${new Date().toLocaleDateString('en-IN')}: Form opened for new campaign`] }); setMode('add'); };
  const openView = (campaign: Campaign) => { setSelected(campaign); setMode('view'); };
  const openEdit = (campaign: Campaign) => { setForm({ ...campaign }); setSelected(campaign); setMode('edit'); };

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (form.cpl !== '' && (!Number.isFinite(Number(form.cpl)) || Number(form.cpl) < 0)) {
      setCplError('Enter a valid cost per lead, for example 20.83.');
      return;
    }
    setCplError('');
    if (mode === 'edit' && selected) {
      const entry = `${new Date().toLocaleDateString('en-IN')}: Campaign details or performance updated`;
      const updated = { ...form, id: selected.id, history: [...selected.history, entry] };
      setCampaigns((current) => current.map((campaign) => campaign.id === selected.id ? updated : campaign));
      setSelected(updated);
    } else {
      const next: Campaign = { ...form, id: `META-${String(campaigns.length + 1).padStart(3, '0')}`, history: [`${new Date().toLocaleDateString('en-IN')}: Campaign created in ${form.status}`, ...form.history] };
      setCampaigns((current) => [next, ...current]);
      setSelected(next);
    }
    setMode('view');
  };
  const handleCreative = (file?: File) => setForm((current) => ({ ...current, creativeName: file?.name || current.creativeName, creativeFile: file || current.creativeFile }));
  const openCreative = (campaign: Campaign) => {
    if (!campaign.creativeFile) return;
    const url = URL.createObjectURL(campaign.creativeFile);
    const link = document.createElement('a');
    link.href = url;
    link.download = campaign.creativeFile.name;
    link.click();
    URL.revokeObjectURL(url);
  };
  const statusStyle = (status: CampaignStatus) => ({ Draft: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300', Planned: 'bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300', Active: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300', Paused: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300', Completed: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300', Cancelled: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300' }[status]);

  return (
    <>
      <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#383b35] dark:bg-[#20221f]">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-lime-700 dark:text-lime-300">Meta Ads workspace</p>
          <h2 className="mt-2 text-2xl font-black text-slate-900 dark:text-white">Campaign planning and integration</h2>
          <p className="mt-2 text-base leading-6 text-slate-500 dark:text-[#a5a69f]">This workspace will connect campaign links, budgets, creatives and performance data in one place.</p>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Campaign integration', 'Connect Meta campaign URLs and account references.'],
            ['Budget tracking', 'Plan budget, record spend and monitor remaining funds.'],
            ['Audience & creative', 'Store targeting details, creative files and campaign objectives.'],
            ['Performance reports', 'Track reach, impressions, clicks, leads and cost per lead.'],
          ].map(([title, detail]) => <div key={title} className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-[#343731] dark:bg-[#252723]"><p className="text-base font-bold text-slate-800 dark:text-[#f0f0eb]">{title}</p><p className="mt-1.5 text-sm leading-5 text-slate-500 dark:text-[#a5a69f]">{detail}</p></div>)}
        </div>
      </section>
      <div className="flex justify-end"><button type="button" onClick={() => { setMode('list'); setOpen(true); }} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-base font-bold text-lime-800 shadow-sm transition-colors hover:bg-lime-50 dark:border-[#383b35] dark:bg-[#20221f] dark:text-lime-300 dark:hover:bg-[#292d23]"><Target className="h-5 w-5" /> Open Meta Ads Campaigns</button></div>
      {open && (
        <Modal title="Meta Ads Campaigns" onClose={() => setOpen(false)}>
          {mode === 'list' && (
            <>
              <div className="mb-3 flex items-center justify-between gap-3"><p className="text-xs text-slate-500">{campaigns.length} manually recorded campaigns</p><button type="button" onClick={openAdd} className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" /> Add Campaign</button></div>
              <div className="grid gap-3 md:grid-cols-2">
                {campaigns.map((campaign) => (
                  <article key={campaign.id} className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                    <div className="flex items-start justify-between gap-2"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${statusStyle(campaign.status)}`}>{campaign.status}</span><span className="text-[10px] font-semibold text-slate-400">{campaign.platform}</span></div>
                    <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">{campaign.name}</h3>
                    <p className="mt-1 text-[11px] text-slate-500">{campaign.objective} · {campaign.project || 'No project'}</p>
                    <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500"><CalendarDays className="h-3.5 w-3.5" />{campaign.startDate} – {campaign.endDate || 'No end date'}</div>
                    <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500"><Users className="h-3.5 w-3.5" />Assigned: {employees.find((employee) => employee.permanentId === campaign.employeeId)?.name || 'Unassigned'}</div>
                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-center dark:border-slate-800"><div><p className="text-[10px] text-slate-400">Budget</p><p className="mt-1 text-xs font-bold">₹{campaign.budget.toLocaleString('en-IN')}</p></div><div><p className="text-[10px] text-slate-400">Spent</p><p className="mt-1 text-xs font-bold">₹{campaign.spent.toLocaleString('en-IN')}</p></div></div>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-center"><div><p className="text-[10px] text-slate-400">Leads</p><p className="mt-1 text-xs font-bold">{campaign.leads.toLocaleString('en-IN')}</p></div><div><p className="text-[10px] text-slate-400">Reach</p><p className="mt-1 text-xs font-bold">{campaign.reach.toLocaleString('en-IN')}</p></div></div>
                    <div className="mt-3 flex gap-2"><button type="button" onClick={() => openView(campaign)} className="flex-1 rounded-xl border border-slate-200 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">View campaign</button>{campaign.campaignUrl && <a href={campaign.campaignUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700"><ExternalLink className="h-3.5 w-3.5" /> Open link</a>}</div>
                  </article>
                ))}
              </div>
            </>
          )}
          {(mode === 'add' || mode === 'edit') && (
            <form onSubmit={save} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                ['name', 'Campaign name'], ['objective', 'Objective'], ['startDate', 'Start date'], ['endDate', 'End date'], ['audience', 'Audience'], ['campaignUrl', 'Campaign URL (optional)'],
              ].map(([field, label]) => <label key={field} className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{label}<input required={['name', 'objective', 'startDate', 'audience'].includes(field)} type={field.includes('Date') ? 'date' : field === 'campaignUrl' ? 'url' : 'text'} value={String(form[field as keyof Campaign] ?? '')} onChange={(event) => setField(field as keyof Campaign, event.target.value)} className={`${INPUT} mt-1`} /></label>)}
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Platform<select value={form.platform} onChange={(event) => setField('platform', event.target.value)} className={`${INPUT} mt-1`}><option>Facebook</option><option>Instagram</option><option>Both</option></select></label>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Status<select value={form.status} onChange={(event) => setField('status', event.target.value)} className={`${INPUT} mt-1`}>{STATUS.map((status) => <option key={status}>{status}</option>)}</select></label>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Assigned employee<select value={form.employeeId} onChange={(event) => setField('employeeId', event.target.value)} className={`${INPUT} mt-1`}><option value="">Select employee</option>{employees.map((employee) => <option key={employee.permanentId} value={employee.permanentId}>{employee.name} · {employee.department}</option>)}</select></label>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Related project<select value={form.project} onChange={(event) => setField('project', event.target.value)} className={`${INPUT} mt-1`}><option value="">No project</option>{Array.from(new Set(projects.filter(Boolean))).map((project) => <option key={project} value={project}>{project}</option>)}</select></label>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 sm:col-span-2">Description<textarea required rows={3} value={form.description} onChange={(event) => setField('description', event.target.value)} className={`${INPUT} mt-1`} /></label>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 sm:col-span-2">Creative file (local only)<input type="file" onChange={(event) => handleCreative(event.target.files?.[0])} className="mt-1 block w-full text-xs text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-bold dark:file:bg-slate-800" />{form.creativeName && <span className="mt-1 block text-slate-500"><FileText className="mr-1 inline h-3.5 w-3.5" />{form.creativeName}</span>}</label>
              <div className="sm:col-span-2"><p className="mb-2 text-xs font-bold text-slate-900 dark:text-white">Manual performance</p><div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {(['budget', 'spent', 'impressions', 'reach', 'clicks', 'leads', 'engagement'] as const).map((field) => <label key={field} className="text-[11px] font-semibold capitalize text-slate-600 dark:text-slate-300">{field}<input type="number" min="0" value={form[field]} onChange={(event) => setField(field, Number(event.target.value))} className={`${INPUT} mt-1`} /></label>)}
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">CPL (optional)<input type="number" inputMode="decimal" min="0" step="0.01" value={form.cpl} aria-invalid={Boolean(cplError)} aria-describedby={cplError ? 'meta-cpl-error' : undefined} onChange={(event) => { setField('cpl', event.target.value === '' ? '' : Number(event.target.value)); setCplError(''); }} className={`${INPUT} mt-1`} />{cplError && <span id="meta-cpl-error" role="alert" className="mt-1 block text-[10px] font-medium text-rose-600">{cplError}</span>}</label>
              </div></div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 sm:col-span-2">Observations<textarea rows={3} value={form.observations} onChange={(event) => setField('observations', event.target.value)} className={`${INPUT} mt-1`} /></label>
              <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => setMode(selected ? 'view' : 'list')} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 dark:border-slate-700">Cancel</button><button type="submit" className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white">Save</button></div>
            </form>
          )}
          {mode === 'view' && selected && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-[10px] font-semibold text-slate-400">{selected.id}</p><h3 className="mt-1 text-base font-bold text-slate-900 dark:text-white">{selected.name}</h3></div><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${statusStyle(selected.status)}`}>{selected.status}</span></div>
              <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2 dark:bg-slate-800/60">
                {[
                  ['Objective', selected.objective], ['Platform', selected.platform], ['Start date', selected.startDate], ['End date', selected.endDate || 'Not specified'], ['Audience', selected.audience], ['Assigned employee', employees.find((employee) => employee.permanentId === selected.employeeId)?.name || 'Unassigned'], ['Related project', selected.project || 'Not specified'], ['Campaign URL', selected.campaignUrl || 'Not specified'], ['Description', selected.description], ['Observations', selected.observations || 'No observations'], ['Creative file', selected.creativeName || 'No file attached'],
                ].map(([label, value]) => <div key={label} className={['Description', 'Observations', 'Creative file'].includes(label) ? 'sm:col-span-2' : ''}><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-1 break-words text-xs font-medium text-slate-800 dark:text-slate-100">{value}</p></div>)}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[['Budget', selected.budget], ['Spent', selected.spent], ['Impressions', selected.impressions], ['Reach', selected.reach], ['Clicks', selected.clicks], ['Leads', selected.leads], ['Engagement', selected.engagement], ['CPL', selected.cpl === '' ? '—' : selected.cpl]].map(([label, value]) => <div key={String(label)} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><p className="text-[10px] text-slate-400">{label}</p><p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">{label === 'Budget' || label === 'Spent' || label === 'CPL' ? (typeof value === 'number' ? `₹${value.toLocaleString('en-IN')}` : value) : typeof value === 'number' ? value.toLocaleString('en-IN') : value}</p></div>)}</div>
              {selected.creativeName && <div className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300"><FileText className="h-4 w-4" /><span className="flex-1 truncate">{selected.creativeName}</span>{selected.creativeFile ? <button type="button" onClick={() => openCreative(selected)} className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold dark:border-slate-700">Open / Download</button> : <span className="text-[10px] text-slate-400">Seed reference</span>}</div>}
              <div><p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white"><Users className="h-3.5 w-3.5" /> History</p><div className="space-y-1.5">{selected.history.map((entry, index) => <p key={`${entry}-${index}`} className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">{entry}</p>)}</div></div>
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setMode('list')} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 dark:border-slate-700">Back</button><button type="button" onClick={() => openEdit(selected)} className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white"><Pencil className="h-3.5 w-3.5" /> Edit</button></div>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
