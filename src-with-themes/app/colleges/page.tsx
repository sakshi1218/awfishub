'use client';

import React, { useState } from 'react';
import { Building2, Award, Lock, Star } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { CollegePartner } from '@/types';
import { PageHeader } from '@/components/shared/PageHeader';
import { StatusBadge } from '@/components/shared/StatusBadge';

export default function CollegesAndExpertsPage() {
  const { colleges, experts, updateCollegeWorkshop, isChairperson } = useApp();
  const [tab, setTab] = useState<'COLLEGES' | 'EXPERTS'>('COLLEGES');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Colleges & Experts Directory"
        subtitle="College TPO partnerships, Workshop statuses (Not Taken, Assigned, Conducted), MoUs, and Guest Experts."
        icon={Building2}
        actions={
          <div className="flex bg-surface-2 p-1 rounded-xl border border-border text-xs">
            <button onClick={() => setTab('COLLEGES')} className={`px-3 py-1.5 rounded-lg font-bold ${tab === 'COLLEGES' ? 'bg-surface text-info shadow-sm' : 'text-muted'}`}>
              Colleges ({colleges.length})
            </button>
            <button onClick={() => setTab('EXPERTS')} className={`px-3 py-1.5 rounded-lg font-bold ${tab === 'EXPERTS' ? 'bg-surface text-info shadow-sm' : 'text-muted'}`}>
              Experts ({experts.length})
            </button>
          </div>
        }
      />

      {tab === 'COLLEGES' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {colleges.map((col) => (
            <div key={col.id} className="p-5 rounded-2xl bg-surface border border-border shadow-sm space-y-3 text-xs">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <span className="font-mono text-[10px] text-info font-bold">{col.id}</span>
                  <h3 className="text-sm font-bold text-text">{col.name}</h3>
                  <p className="text-[11px] text-muted">{col.address}</p>
                </div>
                <StatusBadge label={col.agreementStatus} variant={col.agreementStatus === 'Active' ? 'success' : 'warning'} />
              </div>

              <div className="p-3 rounded-xl bg-surface-2/50 space-y-1">
                <p>TPO: <b>{col.tpoName}</b></p>
                <p className="text-muted">{col.tpoPhone} • {col.tpoEmail}</p>
                <p>Visits: <b>{col.visitCount}</b> • FDPs: <b>{col.fdpCount}</b> • SDF: <b>{col.sdfSigned ? 'Yes' : 'No'}</b></p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-border">
                <span className="font-bold text-text">Workshop Status:</span>
                <select
                  value={col.workshopStatus}
                  onChange={(e) => updateCollegeWorkshop(col.id, e.target.value as CollegePartner['workshopStatus'])}
                  className="px-2.5 py-1 rounded-lg border border-border bg-surface-2 font-bold"
                >
                  <option value="Not Taken">Not Taken</option>
                  <option value="Assigned">Assigned</option>
                  <option value="Conducted">Conducted</option>
                </select>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {experts.map((exp) => (
            <div key={exp.id} className="p-5 rounded-2xl bg-surface border border-border shadow-sm space-y-3 text-xs">
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="text-sm font-bold text-text flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-warning" /> {exp.name}
                  </h3>
                  <p className="text-[11px] text-muted">{exp.email} • {exp.phone}</p>
                </div>
                <span className="flex items-center gap-1 font-bold text-warning">
                  <Star className="w-3.5 h-3.5 fill-warning text-warning" /> {exp.feedbackRating}
                </span>
              </div>

              <div className="flex flex-wrap gap-1">
                {exp.expertise.map((skill) => (
                  <span key={skill} className="px-2 py-0.5 rounded-lg bg-info/15 text-info text-[10px] font-semibold">
                    {skill}
                  </span>
                ))}
              </div>

              <p className="text-[11px] text-muted">Associated: <b>{exp.associatedEventOrCollege}</b> ({exp.sessionsCount} Sessions)</p>

              <div className="pt-2 border-t border-border flex justify-between items-center">
                <span className="text-muted">Honorarium:</span>
                {isChairperson ? (
                  <span className="font-bold text-success">₹{exp.honorariumAmount.toLocaleString('en-IN')} / session</span>
                ) : (
                  <span className="text-[11px] text-muted flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Chairperson Finance Only
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
