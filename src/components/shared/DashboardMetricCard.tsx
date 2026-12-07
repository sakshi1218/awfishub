'use client';

import React from 'react';
import { LucideIcon } from 'lucide-react';

interface DashboardMetricCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  icon: LucideIcon;
  tone?: 'blue' | 'emerald' | 'amber' | 'rose' | 'purple' | 'indigo';
  compact?: boolean;
}

// Icons are neutral; colour is reserved for status. `tone` is kept for API compatibility.
const toneMap = {
  blue: 'text-muted-foreground',
  emerald: 'text-muted-foreground',
  amber: 'text-muted-foreground',
  rose: 'text-muted-foreground',
  purple: 'text-muted-foreground',
  indigo: 'text-muted-foreground',
};

export function DashboardMetricCard({
  label,
  value,
  subtext,
  icon: Icon,
  tone = 'blue',
  compact = false,
}: DashboardMetricCardProps) {
  const cardSize = compact ? 'p-6' : 'p-6 sm:p-8';
  const iconSize = 'h-5 w-5';
  const valueSize = 'mt-4 text-3xl';
  return (
    <div className={`group rounded-2xl border border-border bg-card ${cardSize} transition-colors duration-200 ease-out hover:border-primary/40`}>
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          {label}
        </span>
        <Icon className={`${iconSize} ${toneMap[tone]}`} aria-hidden="true" />
      </div>
      <p className={`${valueSize} font-semibold tracking-tight text-foreground`}>{value}</p>
      {subtext && <p className="mt-2 text-xs text-muted-foreground">{subtext}</p>}
    </div>
  );
}
