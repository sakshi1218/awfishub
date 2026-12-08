'use client';

import { FormEvent, useState } from 'react';

// Choose a password after accepting an invitation or opening a reset link (Milestone 6F).
// Requires the session created by /auth/confirm; the server verifies it with Supabase.

const MIN_LENGTH = 10;

export default function SetPasswordPage() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage(null);
    if (password.length < MIN_LENGTH) return setMessage(`Use at least ${MIN_LENGTH} characters.`);
    if (password !== confirm) return setMessage('The passwords do not match.');
    setBusy(true);
    try {
      const response = await fetch('/api/auth/password', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.ok) {
        setPassword('');
        setConfirm('');
        setDone(true);
      } else if (response.status === 401) {
        setMessage('Your link session has ended. Open a new invitation or reset link.');
      } else {
        setMessage(data.error ?? 'The password could not be updated.');
      }
    } catch {
      setMessage('This service is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full">
      <h1 className="mb-6 text-2xl font-semibold">Choose a password</h1>
      <div className="space-y-4 rounded-lg border bg-card p-5">
        {done ? (
          <p className="text-sm">
            Your password is set. To finish, open the one-time account link your administrator sends you (it links this
            sign-in to your employee profile).
          </p>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <label className="block text-sm font-medium">
              New password
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={MIN_LENGTH}
                maxLength={72}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm font-medium">
              Confirm password
              <input
                type="password"
                autoComplete="new-password"
                required
                maxLength={72}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
            </label>
            {message && (
              <p role="alert" className="text-sm text-destructive">
                {message}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Set password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
