'use client';

import React from 'react';
import { Inbox } from 'lucide-react';

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="p-10 rounded-2xl border border-dashed border-border bg-surface/40 text-center">
      <div className="w-10 h-10 mx-auto rounded-xl bg-surface-2 flex items-center justify-center text-muted mb-3">
        <Inbox className="w-5 h-5" />
      </div>
      <h4 className="text-sm font-bold text-text">{title}</h4>
      <p className="text-xs text-muted mt-1 max-w-sm mx-auto">{description}</p>
    </div>
  );
}
