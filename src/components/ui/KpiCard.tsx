'use client';

import React, { useEffect, useRef, useState } from 'react';
import { animate } from 'framer-motion';
import './kpi-card.css';

/** Animates a number from its previous value (0 on first render) to `target`. */
export function useCountUp(target: number, reduceMotion: boolean) {
  // Always start at 0 so server and client render the same text; the effect then
  // animates (or, with reduced motion, jumps) to the real value.
  const [display, setDisplay] = useState(0);
  const current = useRef(0);

  useEffect(() => {
    if (reduceMotion) {
      current.current = target;
      setDisplay(target);
      return;
    }
    const controls = animate(current.current, target, {
      duration: 0.7,
      ease: 'easeOut',
      onUpdate: (value) => {
        current.current = value;
        setDisplay(value);
      },
    });
    return () => controls.stop();
  }, [target, reduceMotion]);

  return display;
}

const formatIN = (value: number) => Math.round(value).toLocaleString('en-IN');

export function CountUp({ value, reduceMotion, format = formatIN }: {
  value: number;
  reduceMotion: boolean;
  format?: (value: number) => string;
}) {
  const display = useCountUp(value, reduceMotion);
  return <>{format(display)}</>;
}

/** pointermove handler that feeds the cursor spotlight (.kpi-card-spotlight). */
export function trackSpotlight(event: React.PointerEvent<HTMLElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty('--spot-x', `${event.clientX - rect.left}px`);
  event.currentTarget.style.setProperty('--spot-y', `${event.clientY - rect.top}px`);
}

export type KpiTone = 'neutral' | 'amber' | 'rose';

const toneBorder: Record<KpiTone, string> = {
  neutral: 'border-border',
  amber: 'border-amber-300 dark:border-amber-700/70',
  rose: 'border-rose-300 dark:border-rose-700/70',
};

/**
 * Clickable KPI card. The whole card is one button (an overlay), so an optional
 * `action` (for example a "Create" button) can sit on top without nesting buttons.
 */
export function KpiCard({ label, value, subtitle, icon, visual, action, tone = 'neutral', onClick, ariaLabel }: {
  label: string;
  value: React.ReactNode;
  subtitle: React.ReactNode;
  icon: React.ReactNode;
  visual?: React.ReactNode;
  action?: React.ReactNode;
  tone?: KpiTone;
  onClick: () => void;
  ariaLabel: string;
}) {
  return (
    <div
      onPointerMove={trackSpotlight}
      className={`kpi-card kpi-card-spotlight kpi-card-has-hit min-w-0 rounded-2xl border bg-card p-6 ${toneBorder[tone]}`}
    >
      <button type="button" onClick={onClick} aria-label={ariaLabel} className="kpi-card-hit absolute inset-0 z-0 rounded-2xl focus-visible:outline-none" />
      <div className="pointer-events-none relative">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs text-muted-foreground">{label}</p>
          <span className="kpi-card-icon shrink-0">{icon}</span>
        </div>
        <p className="mt-4 truncate text-3xl font-semibold tabular-nums tracking-tight text-foreground">{value}</p>
        <div className="mt-2 truncate text-xs text-muted-foreground">{subtitle}</div>
        {visual && <div className="mt-4">{visual}</div>}
      </div>
      {action && <div className="relative z-10 mt-4">{action}</div>}
    </div>
  );
}
