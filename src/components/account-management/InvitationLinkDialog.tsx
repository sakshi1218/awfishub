'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export interface ShownInvitation {
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  url: string;
  expiresAt: string;
}

/**
 * Shows a freshly issued one-time invitation link. The link lives only in the parent's state and
 * is dropped when this dialog closes; it is never written to storage, the address bar or logs.
 */
export function InvitationLinkDialog({ invitation, onClose }: { invitation: ShownInvitation | null; onClose: () => void }) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => setCopy('idle'), [invitation?.url]);

  const onCopy = async () => {
    if (!invitation) return;
    try {
      await navigator.clipboard.writeText(invitation.url);
      setCopy('copied');
    } catch {
      setCopy('failed'); // e.g. insecure context or permission denied: the link can still be selected manually
    }
  };

  return (
    <Dialog open={invitation !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Invitation link for {invitation?.employeeName}</DialogTitle>
          <DialogDescription>
            Send this link privately to {invitation?.employeeEmail}. They must sign in with that email address to link their account.
          </DialogDescription>
        </DialogHeader>

        {invitation && (
          <div className="space-y-3">
            <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <p>
                This link works <strong>once</strong> and is shown <strong>only now</strong>. It expires at{' '}
                <strong>{new Date(invitation.expiresAt).toLocaleString()}</strong>. Do not post it in shared channels. If it is lost, issue a new one
                (the previous link stops working).
              </p>
            </div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              One-time link
              <input
                readOnly
                value={invitation.url}
                autoComplete="off"
                spellCheck={false}
                onFocus={(e) => e.currentTarget.select()}
                className="mt-1 w-full rounded-md border border-purple-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 dark:border-purple-900 dark:bg-[#130d26] dark:text-slate-100"
              />
            </label>
            {copy === 'failed' && <p className="text-xs text-destructive">Copy failed. Select the link and copy it manually.</p>}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Done
          </Button>
          <Button onClick={onCopy} className="bg-violet-600 text-white hover:bg-violet-700">
            {copy === 'copied' ? <Check className="size-4" /> : <Copy className="size-4" />}
            {copy === 'copied' ? 'Copied' : 'Copy link'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
