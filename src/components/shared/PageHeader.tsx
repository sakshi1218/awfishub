'use client';

import React from 'react';
import { LucideIcon } from 'lucide-react';

interface PageHeaderProps {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  badge?: string;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({ title, subtitle, icon: Icon, badge, actions, className = '' }: PageHeaderProps) {
  return (
    <div className={`flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-[0_3px_14px_rgba(28,31,23,0.035)] sm:flex-row sm:items-center sm:p-6 ${className}`}>
      <div className="flex items-start gap-3">
        <div className="p-2.5 rounded-xl bg-primary/10 text-primary shrink-0">
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl lg:text-2xl font-bold text-foreground tracking-tight">
              {title}
            </h1>
            {badge && (
              <span className="rounded-full border border-primary/30 bg-accent px-2.5 py-1 text-[10px] font-semibold text-accent-foreground">
                {badge}
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>
        </div>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0 flex-wrap">{actions}</div>}
    </div>
  );
}
