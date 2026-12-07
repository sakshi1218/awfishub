'use client';

import { FormEvent, useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/shared/PageHeader';

export default function MyProfilePage() {
  const { currentEmployee, updateEmployee } = useApp();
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

  if (currentEmployee.role !== 'STAFF') {
    return <p className="rounded-2xl border p-6 text-sm border-border bg-surface text-text">My Profile is available in the Staff role preview.</p>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="My Profile" subtitle="Review your employee details and update your contact information." icon={UserRound} />
      <section className="rounded-2xl border p-5 shadow-sm border-border bg-surface sm:p-6">
        <div className="flex items-center gap-4 border-b pb-5 border-border">
          <div
            role="img"
            aria-label={`${currentEmployee.name} profile`}
            className={`grid h-14 w-14 place-items-center overflow-hidden rounded-2xl text-lg font-bold text-text ${currentEmployee.avatarColor}`}
            style={currentEmployee.avatarUrl ? { backgroundImage: `url("${currentEmployee.avatarUrl}")`, backgroundPosition: 'center', backgroundSize: 'cover' } : undefined}
          >
            {!currentEmployee.avatarUrl && currentEmployee.avatarInitials}
          </div>
          <div>
            <h2 className="text-base font-bold text-text">{currentEmployee.name}</h2>
            <p className="mt-1 text-xs text-muted">{currentEmployee.permanentId} · {currentEmployee.department}</p>
          </div>
        </div>
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-text">
              Employee ID
              <input value={currentEmployee.permanentId} readOnly className="mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm text-muted border-border bg-surface-2" />
            </label>
            <label className="block text-xs font-semibold text-text">
              Designation
              <input value={currentEmployee.designation} readOnly className="mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm text-muted border-border bg-surface-2" />
            </label>
            <label className="block text-xs font-semibold text-text">
              Department
              <input value={currentEmployee.department} readOnly className="mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm text-muted border-border bg-surface-2" />
            </label>
            <label className="block text-xs font-semibold text-text">
              Reporting manager
              <input value={currentEmployee.reportingManagerName} readOnly className="mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm text-muted border-border bg-surface-2" />
            </label>
            <label className="block text-xs font-semibold text-text">
              Email
              <input type="email" required value={email} onChange={(event) => { setEmail(event.target.value); setSaved(false); }} className="mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-accent/30 border-border bg-bg text-text" />
            </label>
            <label className="block text-xs font-semibold text-text">
              Phone
              <input type="tel" value={phone} onChange={(event) => { setPhone(event.target.value); setSaved(false); }} className="mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-accent/30 border-border bg-bg text-text" />
            </label>
          </div>
          <label className="block text-xs font-semibold text-text">
            About me
            <textarea rows={4} value={bio} onChange={(event) => { setBio(event.target.value); setSaved(false); }} className="mt-1.5 w-full rounded-xl border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-accent/30 border-border bg-bg text-text" />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 border-border">
            <p role="status" className="text-xs font-medium text-success">{saved ? 'Profile changes saved in this demo session.' : ''}</p>
            <button type="submit" className="rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-contrast transition hover:bg-accent-soft">Save permitted changes</button>
          </div>
        </form>
        <p className="mt-4 text-[11px] leading-5 text-muted">Prototype only: profile edits are held in the current UI session and are not written to a database.</p>
      </section>
    </div>
  );
}
