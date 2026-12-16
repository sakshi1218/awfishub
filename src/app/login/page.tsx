'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { fetchSessionIdentity, logoutSession } from '@/lib/session-identity-client';
import { postLoginDestination } from '@/lib/return-path';
import { resolveVerifiedDashboard } from '@/lib/dashboard-mapping';
import { COUNSELOR_WORKSPACE_ROOT, isCounselorRoute } from '@/lib/counselor-workspace';
import { SALES_WORKSPACE_ROOT, isSalesRoute } from '@/lib/sales-workspace';

// Minimal Supabase sign-in page (Milestone 5). It does not change the app's demo identity
// (AppContext); it only signs in to Supabase and shows what GET /api/auth/me returns.

type MeState =
  | { kind: 'loading' }
  | { kind: 'signed-out' }
  | { kind: 'signed-in'; name: string; designation: string }
  | { kind: 'not-linked' }
  | { kind: 'unavailable' };

const postJson = (url: string, body?: unknown) =>
  fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function verifiedPostLoginDestination(search: string): Promise<string> {
  const destination = postLoginDestination(search);
  const session = await fetchSessionIdentity();
  const resolution = resolveVerifiedDashboard(session.kind, session.kind === 'signed-in' ? session.identity : null);
  if (resolution.kind === 'mapped' && resolution.dashboard === 'EMPLOYEE') {
    return destination === '/employee/workspace' || destination.startsWith('/employee/workspace/')
      ? destination
      : '/employee/workspace';
  }
  if (resolution.kind === 'mapped' && resolution.dashboard === 'COUNSELOR') {
    return isCounselorRoute(destination) ? destination : COUNSELOR_WORKSPACE_ROOT;
  }
  if (resolution.kind === 'mapped' && resolution.dashboard === 'SALES') {
    return isSalesRoute(destination) ? destination : SALES_WORKSPACE_ROOT;
  }
  return destination;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [me, setMe] = useState<MeState>({ kind: 'loading' });

  const refreshMe = useCallback(async () => {
    try {
      const response = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
      if (response.ok) {
        const data = (await response.json()) as { employee: { name: string; designation: string } };
        const next: MeState = { kind: 'signed-in', name: data.employee.name, designation: data.employee.designation };
        setMe(next);
        return next;
      } else if (response.status === 401) {
        const next: MeState = { kind: 'signed-out' };
        setMe(next);
        return next;
      } else if (response.status === 403) {
        const next: MeState = { kind: 'not-linked' };
        setMe(next);
        return next;
      }
      const next: MeState = { kind: 'unavailable' };
      setMe(next);
      return next;
    } catch {
      const next: MeState = { kind: 'unavailable' };
      setMe(next);
      return next;
    }
  }, []);

  useEffect(() => {
    let active = true;
    void refreshMe().then(async (identity) => {
      // Existing sessions go straight to the protected dashboard. `/` is intentionally the public login entry.
      if (active && identity.kind === 'signed-in' && new URLSearchParams(window.location.search).get('logout') !== 'failed') {
        router.replace(await verifiedPostLoginDestination(window.location.search));
      }
    });
    return () => { active = false; };
  }, [refreshMe, router]);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      const response = await postJson('/api/auth/login', { email, password });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.ok) {
        setPassword('');
        const identity = await refreshMe();
        if (identity.kind === 'signed-in') router.replace(await verifiedPostLoginDestination(window.location.search));
      } else {
        setMessage(data.error ?? 'Sign-in failed.');
      }
    } catch {
      setMessage('Sign-in is temporarily unavailable.');
    } finally {
      setSubmitting(false);
    }
  };

  const onSignOut = async () => {
    setMessage(null);
    setSigningOut(true);
    try {
      await logoutSession();
      setMe({ kind: 'signed-out' });
      router.replace('/login');
    } catch {
      setMessage('Sign-out could not be confirmed. Your current session may still be active.');
      await refreshMe();
    } finally {
      setSigningOut(false);
    }
  };

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('logout') === 'failed') {
      setMessage('Sign-out could not be confirmed. If you are still signed in, try again.');
    }
  }, []);

  return (
    <div className="w-full">
      <h1 className="mb-6 text-2xl font-semibold">Sign in</h1>
      {message && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {message}
        </p>
      )}

      {me.kind === 'signed-in' || me.kind === 'not-linked' ? (
        <div className="space-y-4 rounded-lg border bg-card p-5">
          <p className="text-sm">
            {me.kind === 'signed-in'
              ? `Signed in as ${me.name} (${me.designation}).`
              : 'Signed in, but this account is not linked to an employee profile yet.'}
          </p>
          <button
            type="button"
            onClick={onSignOut}
            disabled={signingOut}
            className="w-full rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4 rounded-lg border bg-card p-5" noValidate>
          {me.kind === 'unavailable' && (
            <p className="text-sm text-muted-foreground">Authentication is temporarily unavailable.</p>
          )}
          <label className="block text-sm font-medium">
            Email
            <input
              type="email"
              autoComplete="username"
              required
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm font-medium">
            Password
            <input
              type="password"
              autoComplete="current-password"
              required
              maxLength={200}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={submitting || me.kind === 'loading'}
            className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
          >
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      )}
    </div>
  );
}
