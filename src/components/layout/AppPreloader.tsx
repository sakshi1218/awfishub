'use client';

import { useEffect, useState } from 'react';

const MINIMUM_DISPLAY_MS = 1200;
const MAXIMUM_WAIT_MS = 8000;
const FADE_DURATION_MS = 460;

export default function AppPreloader() {
  const [isMounted, setIsMounted] = useState(true);
  const [isLeaving, setIsLeaving] = useState(false);

  useEffect(() => {
    let hasScheduledDismissal = false;
    let dismissTimer = 0;
    let unmountTimer = 0;
    let fallbackTimer = 0;

    const dismissAfterLoad = () => {
      if (hasScheduledDismissal) return;
      hasScheduledDismissal = true;
      window.clearTimeout(fallbackTimer);

      const remainingDisplayTime = Math.max(
        0,
        MINIMUM_DISPLAY_MS - window.performance.now(),
      );
      dismissTimer = window.setTimeout(
        () => setIsLeaving(true),
        remainingDisplayTime,
      );
      unmountTimer = window.setTimeout(
        () => setIsMounted(false),
        remainingDisplayTime + FADE_DURATION_MS,
      );
    };

    window.addEventListener('load', dismissAfterLoad, { once: true });
    fallbackTimer = window.setTimeout(dismissAfterLoad, MAXIMUM_WAIT_MS);
    if (document.readyState === 'complete') dismissAfterLoad();

    return () => {
      window.removeEventListener('load', dismissAfterLoad);
      window.clearTimeout(dismissTimer);
      window.clearTimeout(unmountTimer);
      window.clearTimeout(fallbackTimer);
    };
  }, []);

  if (!isMounted) return null;

  return (
    <div
      className={`app-preloader${isLeaving ? ' is-leaving' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="Loading AWFIS HUB workspace"
    >
      <div className="app-preloader__scene">
        <div className="app-preloader__orbit" aria-hidden="true">
          <span className="app-preloader__ring app-preloader__ring--one" />
          <span className="app-preloader__ring app-preloader__ring--two" />
          <span className="app-preloader__ring app-preloader__ring--three" />
          <span className="app-preloader__satellite app-preloader__satellite--one" />
          <span className="app-preloader__satellite app-preloader__satellite--two" />
          <div className="app-preloader__emblem">
            <span>A</span>
          </div>
        </div>
        <p className="app-preloader__eyebrow">MindLyft · Enterprise Operations</p>
        <p className="app-preloader__wordmark">
          <span>AWFIS</span> <strong>HUB</strong>
        </p>
        <p className="app-preloader__message">
          <span aria-hidden="true" />
          Preparing your workspace
        </p>
        <div className="app-preloader__progress" aria-hidden="true">
          <span />
        </div>
      </div>
    </div>
  );
}
