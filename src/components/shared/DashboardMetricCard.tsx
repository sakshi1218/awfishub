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

const toneMap = {
  blue: 'text-sky-700 dark:text-sky-300 bg-sky-500/10',
  emerald: 'text-primary dark:text-primary bg-primary/15',
  amber: 'text-amber-700 dark:text-amber-300 bg-amber-500/10',
  rose: 'text-rose-700 dark:text-rose-300 bg-rose-500/10',
  purple: 'text-primary dark:text-primary bg-primary/10',
  indigo: 'text-violet-700 dark:text-violet-300 bg-violet-500/10',
};

export function DashboardMetricCard({
  label,
  value,
  subtext,
  icon: Icon,
  tone = 'blue',
  compact = false,
}: DashboardMetricCardProps) {
  const cardSize = compact ? 'p-4 sm:p-5' : 'p-5 sm:p-6';
  const iconSize = compact ? 'h-4 w-4' : 'h-5 w-5';
  const valueSize = compact ? 'mt-2 text-2xl' : 'mt-3 text-2xl sm:text-3xl';
  return (
    <div className={`group rounded-2xl border border-border bg-card ${cardSize} shadow-[0_3px_14px_rgba(28,31,23,0.035)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_26px_rgba(28,31,23,0.075)]`}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-muted-foreground">
          {label}
        </span>
        <div className={`rounded-xl p-2 ${toneMap[tone]}`}>
          <Icon className={iconSize} />
        </div>
      </div>
      <p className={`${valueSize} font-semibold tracking-tight text-foreground`}>{value}</p>
      {subtext && <p className="mt-1 text-sm text-muted-foreground">{subtext}</p>}
    </div>
  );
}
