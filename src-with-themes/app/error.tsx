'use client';

import React, { useEffect } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('AWFIS HUB Route Error:', error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full p-6 rounded-2xl bg-surface border border-border shadow-lg text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-full bg-danger/15 text-danger flex items-center justify-center">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h2 className="text-base font-bold text-text">
          Something went wrong loading this view
        </h2>
        <p className="text-xs text-muted">
          {error.message || 'An unexpected frontend error occurred.'}
        </p>
        <button
          onClick={() => reset()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-info hover:bg-info/90 text-bg text-xs font-bold"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Try Again
        </button>
      </div>
    </div>
  );
}
