'use client';

import { FormEvent, useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/shared/PageHeader';

export default function MyProfilePage() {
  const { currentEmployee, updateEmployee, demoPreview } = useApp();
  const [email, setEmail] = useState(currentEmployee.email);
  const [phone, setPhone] = useState(currentEmployee.phone);
  const [bio, setBio] = useState(currentEmployee.bio);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setEmail(currentEmployee.email);
    setPhone(currentEmployee.phone);
    setBio(currentEmployee.bio);
  }, [currentEmployee]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    updateEmployee(currentEmployee.id, { email: email.trim(), phone: phone.trim(), bio: bio.trim() });
    setSaved(true);
  };

  // M14: the profile shown here is a demo persona's, so it appears only inside an active demo preview.
  if (!demoPreview || currentEmployee.role !== 'STAFF') {
    return <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">My Profile is available in the Staff role preview.</p>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="My Profile" subtitle="Review your employee details and update your contact information." icon={UserRound} />
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex items-center gap-4 border-b border-slate-100 pb-5 dark:border-slate-800">
          <div
            role="img"
            aria-label={`${currentEmployee.name} profile`}
            className={`grid h-14 w-14 place-items-center overflow-hidden rounded-2xl text-lg font-bold text-white ${currentEmployee.avatarColor}`}
            style={currentEmployee.avatarUrl ? { backgroundImage: `url("${currentEmployee.avatarUrl}")`, backgroundPosition: 'center', backgroundSize: 'cover' } : undefined}
          >
            {!currentEmployee.avatarUrl && currentEmployee.avatarInitials}
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">{currentEmployee.name}</h2>
            <p className="mt-1 text-xs text-slate-500">{currentEmployee.permanentId} · {currentEmployee.department}</p>
          </div>
        </div>
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Employee ID
              <input value={currentEmployee.permanentId} readOnly className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800" />
            </label>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Designation
              <input value={currentEmployee.designation} readOnly className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800" />
            </label>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Department
              <input value={currentEmployee.department} readOnly className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800" />
            </label>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Reporting manager
              <input value={currentEmployee.reportingManagerName} readOnly className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-800" />
            </label>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Email
              <input type="email" required value={email} onChange={(event) => { setEmail(event.target.value); setSaved(false); }} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
            </label>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Phone
              <input type="tel" value={phone} onChange={(event) => { setPhone(event.target.value); setSaved(false); }} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
            </label>
          </div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            About me
            <textarea rows={4} value={bio} onChange={(event) => { setBio(event.target.value); setSaved(false); }} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <p role="status" className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{saved ? 'Profile changes saved in this demo session.' : ''}</p>
            <button type="submit" className="rounded-xl bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-800">Save permitted changes</button>
          </div>
        </form>
        <p className="mt-4 text-[11px] leading-5 text-slate-500">Prototype only: profile edits are held in the current UI session and are not written to a database.</p>
      </section>
    </div>
  );
}
