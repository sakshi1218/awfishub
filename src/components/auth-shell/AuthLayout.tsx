'use client';

import React from 'react';
import { KeyRound } from 'lucide-react';

// Standalone shell for sign-in and account-setup pages: no dashboard sidebar, navbar or mock
// identity. Uses the existing theme variables (light and dark), centred and responsive.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col bg-gradient-to-br from-violet-50 via-white to-blue-50 dark:from-[#0d0820] dark:via-background dark:to-[#0a1230]">
      <header className="flex justify-center px-4 pt-10 sm:pt-14">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-gradient-to-tr from-violet-600 to-blue-600 text-white shadow-sm">
            <KeyRound className="size-5" aria-hidden="true" />
          </span>
          <span className="leading-tight">
            <span className="block text-lg font-black tracking-tight text-slate-900 dark:text-white">AWFIS HUB</span>
            <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">MindLyft Enterprise Operations</span>
          </span>
        </div>
      </header>

      <main className="flex flex-1 items-start justify-center px-4 py-8 sm:items-center sm:py-10">
        <div className="w-full max-w-md">{children}</div>
      </main>

      <footer className="px-4 pb-6 text-center text-xs text-slate-400 dark:text-slate-500">
        Secure sign-in · Access is limited to invited MindLyft employees
      </footer>
    </div>
  );
}
