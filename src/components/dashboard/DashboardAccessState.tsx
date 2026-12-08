'use client';

// M14: explicit dashboard states for the real identity. Reuses the existing card pattern of the theme
// (see the "Administrator access required" card in AdminDashboard). No state here shows or implies a dashboard.
import React from 'react';
import Link from 'next/link';
import { Loader2, LockKeyhole, ShieldAlert, UserX, Unplug } from 'lucide-react';
import type { DashboardResolution } from '@/lib/dashboard-mapping';

type StateKind = Exclude<DashboardResolution['kind'], 'mapped'> | 'preview-required';

interface DashboardAccessStateProps {
  kind: StateKind;
  roles?: string[];
  onRetry?: () => void;
}

const COPY: Record<StateKind, { title: string; body: string }> = {
  loading: { title: 'Checking your sign-in…', body: 'Your dashboard appears once your account is confirmed.' },
  'signed-out': { title: 'You are not signed in', body: 'Sign in to see your dashboard.' },
  'not-linked': {
    title: 'Your account is not linked to an employee record',
    body: 'Ask an administrator to link your account. No dashboard is shown until the link is in place.',
  },
  ineligible: {
    title: 'Your employee record is not yet verified',
    body: 'Access opens once your record is verified. No dashboard is shown until then.',
  },
  unavailable: {
    title: 'We could not confirm your sign-in',
    body: 'Your account could not be checked just now. Try again in a moment.',
  },
  unsupported: {
    title: 'No dashboard is available for your role yet',
    body: 'Your role does not have a dashboard here yet. The modules you can use are still checked on every request.',
  },
  'preview-required': {
    title: 'This page is available in the demo preview',
    body: 'It shows sample data for a demo persona, not your account. Choose a persona from the demo preview menu in the top bar to explore it.',
  },
};

export default function DashboardAccessState({ kind, roles, onRetry }: DashboardAccessStateProps) {
  const Icon =
    kind === 'loading' ? Loader2 : kind === 'signed-out' ? LockKeyhole : kind === 'not-linked' ? Unplug : kind === 'unavailable' ? ShieldAlert : UserX;
  const copy = COPY[kind];

  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-8 text-center" data-testid={`dashboard-state-${kind}`}>
      <Icon className={`mx-auto h-8 w-8 text-primary ${kind === 'loading' ? 'animate-spin' : ''}`} />
      <h1 className="mt-4 text-xl font-bold text-foreground">{copy.title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{copy.body}</p>
      {kind === 'unsupported' && (
        <p className="mt-3 text-xs text-muted-foreground">
          Your roles:{' '}
          <span className="font-semibold text-foreground">
            {roles && roles.length ? roles.map((role) => role.replace(/_/g, ' ')).join(', ') : 'none assigned'}
          </span>
        </p>
      )}
      {kind === 'signed-out' && (
        <Link
          href="/login"
          className="mt-5 inline-flex rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground"
        >
          Sign in
        </Link>
      )}
      {kind === 'unavailable' && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-5 inline-flex rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground"
        >
          Try again
        </button>
      )}
    </div>
  );
}
