'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { UNLINK_REASON, validateUnlinkReason } from '@/lib/account-management-client';

export interface ConfirmActionDialogProps {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  /** When true, a reason (10–500 characters after trimming) is required before confirming. */
  requireReason?: boolean;
  busy: boolean;
  error: string | null;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

/** Confirmation for destructive actions. Never auto-confirms and never retries on its own. */
export function ConfirmActionDialog({ open, title, description, confirmLabel, requireReason = false, busy, error, onConfirm, onCancel }: ConfirmActionDialogProps) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) {
      setReason('');
      setTouched(false);
    }
  }, [open]);

  const reasonError = requireReason ? validateUnlinkReason(reason) : null;
  const trimmedLength = reason.trim().length;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {requireReason && (
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
            Reason (required)
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onBlur={() => setTouched(true)}
              maxLength={UNLINK_REASON.max + 50}
              rows={3}
              disabled={busy}
              className="mt-1 w-full rounded-md border border-purple-200 bg-white px-3 py-2 text-sm text-slate-800 dark:border-purple-900 dark:bg-[#130d26] dark:text-slate-100"
            />
            <span className="mt-1 flex justify-between font-normal text-slate-500">
              <span>{touched && reasonError ? <span className="text-destructive">{reasonError}</span> : `${UNLINK_REASON.min}–${UNLINK_REASON.max} characters`}</span>
              <span>{trimmedLength}/{UNLINK_REASON.max}</span>
            </span>
          </label>
        )}

        {error && (
          <p role="alert" className="rounded-md bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={busy || reasonError !== null}
            onClick={() => {
              setTouched(true);
              if (!reasonError) onConfirm(reason.trim());
            }}
          >
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
