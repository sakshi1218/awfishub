import { LockKeyhole } from 'lucide-react';

export default function TrainerUnavailablePage({ title }: { title: string }) {
  return <section className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-muted-foreground"><LockKeyhole aria-hidden="true" className="h-5 w-5" /></span>
    <h1 className="mt-4 text-xl font-semibold text-foreground">{title}</h1>
    <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">This feature is unavailable because there is no live Trainer data API for it yet. No sample training records are shown.</p>
  </section>;
}
