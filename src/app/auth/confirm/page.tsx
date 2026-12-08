'use client';

import { useEffect, useRef, useState } from 'react';
import { type ConfirmLink, parseConfirmSearch, runOnce } from '@/lib/auth-url-tokens';

// Invitation / password-reset landing page (Milestone 6F). The email link carries a one-time
// token_hash in the query string. It is read once, removed from the address bar, and only sent to
// the server when the person clicks Continue, so link-scanners that prefetch URLs cannot use it.

export default function ConfirmPage() {
  const link = useRef<ConfirmLink | null>(null);
  const initialised = useRef(false);
  const [ready, setReady] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    // Strict Mode re-runs this effect in development after the URL was already stripped: read once.
    runOnce(initialised, () => {
      const parsed = parseConfirmSearch(window.location.search);
      if (window.location.search) {
        window.history.replaceState(window.history.state, '', window.location.pathname);
      }
      link.current = parsed;
      setReady(parsed !== null);
    });
  }, []);

  const onContinue = async () => {
    if (!link.current) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch('/api/auth/confirm', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token_hash: link.current.tokenHash, type: link.current.type }),
      });
      const data = (await response.json().catch(() => ({}))) as { next?: string; error?: string };
      link.current = null; // one attempt: the code is single use either way
      if (response.ok && data.next === '/auth/set-password') {
        window.location.assign(data.next);
        return;
      }
      setReady(false);
      setMessage(data.error ?? 'This link is invalid or has expired.');
    } catch {
      setMessage('Sign-in is temporarily unavailable. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full">
      <h1 className="mb-6 text-2xl font-semibold">Accept invitation</h1>
      <div className="space-y-4 rounded-lg border bg-card p-5">
        {ready === null && <p className="text-sm text-muted-foreground">Checking…</p>}
        {ready === true && (
          <>
            <p className="text-sm">Continue to verify your link and choose a password.</p>
            <button
              type="button"
              onClick={onContinue}
              disabled={busy}
              className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {busy ? 'Verifying…' : 'Continue'}
            </button>
          </>
        )}
        {ready === false && !message && (
          <p className="text-sm">This page needs the link from your invitation or password-reset email.</p>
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
