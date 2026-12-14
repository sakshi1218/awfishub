import Link from 'next/link';

export default function EmployeeWorkspaceUnavailable({ title, details }: { title: string; details: string }) {
  return (
    <section className="mx-auto max-w-3xl rounded-2xl border border-border bg-card p-6 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Unavailable</p>
      <h1 className="mt-2 text-xl font-semibold">{title}</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{details}</p>
      <Link href="/employee/workspace" className="mt-5 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Return to Dashboard</Link>
    </section>
  );
}
