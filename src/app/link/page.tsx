'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { parseLinkHash, runOnce } from '@/lib/auth-url-tokens';

// Account-link page (Milestone 6E). The invitation arrives as /link#token=...: a URL fragment is
// never sent to any server, and it is removed from the address bar (and history entry) as soon as
// the page loads. The token then lives only in memory; it is never stored or logged. Sign-in is
// inline so the token does not have to survive a navigation.

type Phase =
  | { kind: 'loading' }
  | { kind: 'no-token' }
  | { kind: 'sign-in' }
  | { kind: 'ready' }
  | { kind: 'already-linked'; name: string }
  | { kind: 'linked' }
  | { kind: 'unavailable' };

const postJson = (url: string, body: unknown) =>
  fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

export default function LinkAccountPage() {
  const token = useRef<string | null>(null);
  const initialised = useRef(false);
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const checkSession = useCallback(async () => {
    try {
      const response = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
      if (response.ok) {
        const data = (await response.json()) as { employee: { name: string } };
        setPhase({ kind: 'already-linked', name: data.employee.name });
      } else if (response.status === 401) setPhase({ kind: 'sign-in' });
      else if (response.status === 403) setPhase({ kind: 'ready' }); // signed in, not linked yet
      else setPhase({ kind: 'unavailable' });
    } catch {
      setPhase({ kind: 'unavailable' });
    }
  }, []);

  useEffect(() => {
    // Read the token once, then strip the fragment so it is not left in the address bar or history.
    // Strict Mode re-runs this effect in development: runOnce prevents a second (empty) read and a
    // duplicate session request.
    runOnce(initialised, () => {
      const fromHash = parseLinkHash(window.location.hash);
      if (window.location.hash) {
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      }
      token.current = fromHash;
      if (!token.current) {
        setPhase({ kind: 'no-token' });
        return;
      }
      void checkSession();
    });
  }, [checkSession]);

  const onSignIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const response = await postJson('/api/auth/login', { email, password });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.ok) {
        setPassword('');
        await checkSession();
      } else {
        setMessage(data.error ?? 'Sign-in failed.');
      }
    } catch {
      setMessage('Sign-in is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  };

  const onLink = async () => {
    if (!token.current) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await postJson('/api/auth/link', { token: token.current });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.ok) {
        token.current = null; // single use: drop it from memory
        setPhase({ kind: 'linked' });
      } else if (response.status === 401) {
        setPhase({ kind: 'sign-in' });
        setMessage('Please sign in again.');
      } else {
        if (response.status === 400) token.current = null; // invalid or expired: nothing to retry with
        setMessage(data.error ?? 'Linking failed.');
      }
    } catch {
      setMessage('Account linking is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full">
      <h1 className="mb-6 text-2xl font-semibold">Link your account</h1>
      <div className="space-y-4 rounded-lg border bg-card p-5">
        {phase.kind === 'loading' && <p className="text-sm text-muted-foreground">Checking…</p>}

        {phase.kind === 'no-token' && (
          <p className="text-sm">This page needs the one-time link you were sent. Ask your administrator for a new link.</p>
        )}

        {phase.kind === 'unavailable' && <p className="text-sm">Account linking is temporarily unavailable. Please try again later.</p>}

        {phase.kind === 'already-linked' && (
          <p className="text-sm">You are already signed in as {phase.name}. Your account is linked.</p>
        )}

        {phase.kind === 'linked' && (
          <p className="text-sm">Your account is now linked to your employee profile.</p>
        )}

        {phase.kind === 'sign-in' && (
          <form onSubmit={onSignIn} className="space-y-4" noValidate>
            <p className="text-sm">Sign in with the account you were invited with, then confirm the link.</p>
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
              disabled={busy}
              className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        )}

        {phase.kind === 'ready' && (
          <>
            <p className="text-sm">You are signed in. Confirm to link this account to your employee profile.</p>
            <button
              type="button"
              onClick={onLink}
              disabled={busy || !token.current}
              className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {busy ? 'Linking…' : 'Link account'}
            </button>
          </>
        )}

        {message && (
          <p role="alert" className="text-sm text-destructive">
            {message}
          </p>
        )}
      </div>
    </div>
  );
}
