'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, BarChart3, BookOpen, BriefcaseBusiness, Code2, Users } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { AuthProvider } from '@/context/AuthContext';
import TechnicalEmployeesContent from '@/components/technical/TechnicalEmployeesContent';
import TechnicalProjectsContent from '@/components/technical/TechnicalProjectsContent';
import TechnicalDocumentationContent from '@/components/technical/TechnicalDocumentationContent';
import TechnicalReportsContent from '@/components/technical/TechnicalReportsContent';

const tabs = [
  { id: 'employees', label: 'Tech Employees', icon: Users },
  { id: 'projects', label: 'Projects', icon: BriefcaseBusiness },
  { id: 'documentation', label: 'Technical Documentation', icon: BookOpen },
  { id: 'reports', label: 'Technical Reports', icon: BarChart3 },
] as const;

type TechnicalTab = (typeof tabs)[number]['id'];

function MatrixBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = canvas?.closest('.technical-matrix-stage');
    const context = canvas?.getContext('2d');
    if (!canvas || !stage || !context) return;

    const cell = 19;
    const glyphs = 'アイウエオカキクケコサシスセソタチツテト012345789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let width = 0;
    let height = 0;
    let columns = 0;
    let rows = 0;
    let drops: number[] = [];
    let trail = new Float32Array(0);
    let frame = 0;
    let lastTime = 0;

    const resize = () => {
      const rect = stage.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      columns = Math.ceil(width / cell);
      rows = Math.ceil(height / cell);
      drops = Array.from({ length: columns }, () => Math.random() * rows);
      trail = new Float32Array(columns * rows);
      context.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
      context.textBaseline = 'top';
    };

    const onPointerMove = (event: Event) => {
      const pointer = event as PointerEvent;
      const rect = canvas.getBoundingClientRect();
      const centerX = Math.floor((pointer.clientX - rect.left) / cell);
      const centerY = Math.floor((pointer.clientY - rect.top) / cell);
      const radius = 5;
      for (let y = Math.max(0, centerY - radius); y <= Math.min(rows - 1, centerY + radius); y += 1) {
        for (let x = Math.max(0, centerX - radius); x <= Math.min(columns - 1, centerX + radius); x += 1) {
          const distance = Math.hypot(x - centerX, y - centerY);
          if (distance <= radius) trail[y * columns + x] = Math.max(trail[y * columns + x], 1 - distance / (radius + 1));
        }
      }
    };

    const draw = (time: number) => {
      frame = window.requestAnimationFrame(draw);
      if (time - lastTime < 45) return;
      lastTime = time;
      context.clearRect(0, 0, width, height);
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < columns; x += 1) {
          const index = y * columns + x;
          const glow = trail[index];
          trail[index] *= 0.91;
          if (trail[index] < 0.015) trail[index] = 0;
          const isDrop = Math.floor(drops[x]) === y;
          const alpha = Math.min(0.9, 0.09 + glow * 0.78 + (isDrop ? 0.24 : 0));
          context.fillStyle = glow > 0.02 || isDrop ? `rgba(190, 255, 64, ${alpha})` : `rgba(161, 174, 148, ${alpha})`;
          context.fillText(glyphs[Math.floor(Math.random() * glyphs.length)], x * cell, y * cell);
        }
      }
      drops = drops.map((drop) => {
        const nextDrop = drop + 0.32 + Math.random() * 0.16;
        return nextDrop >= rows ? Math.random() * -8 : nextDrop;
      });
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    stage.addEventListener('pointermove', onPointerMove);
    frame = window.requestAnimationFrame(draw);
    return () => {
      observer.disconnect();
      stage.removeEventListener('pointermove', onPointerMove);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={canvasRef} className="technical-matrix-canvas" aria-hidden="true" />;
}

export default function TechnicalDashboardPage() {
  const [activeTab, setActiveTab] = useState<TechnicalTab>('employees');

  return (
    <AuthProvider>
      <div className="technical-matrix-stage relative isolate space-y-6">
        <div className="technical-matrix-backdrop" aria-hidden="true"><MatrixBackground /></div>
        <div className="relative z-10 space-y-6">
          <PageHeader title="Technical Team Workspace" subtitle="Technical employees, projects, documentation and delivery reports." icon={Code2} className="dashboard-liquid-glass technical-glass-card" actions={<Link href="/overview" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:border-lime-300 dark:border-[#383b35] dark:bg-[#20221f] dark:text-slate-200"><ArrowLeft className="h-4 w-4" /> Back to Departments</Link>} />
          <section aria-label="Technical Team workspace" className="w-full">
        <div role="tablist" aria-label="Technical Team sections" className="flex w-full gap-2 overflow-x-auto pb-1">
          {tabs.map(({ id, label, icon: Icon }) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                id={`technical-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls="technical-tab-panel"
                onClick={() => setActiveTab(id)}
                className={`technical-glass-card inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-lime-500 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-50 dark:focus-visible:ring-offset-slate-950 ${
                  selected
                  ? 'border-lime-300 bg-lime-100 text-lime-900 shadow-sm dark:border-lime-700 dark:bg-lime-900/40 dark:text-lime-200'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-lime-300 hover:bg-lime-50 hover:text-lime-800 dark:border-[#383b35] dark:bg-[#20221f] dark:text-slate-300 dark:hover:border-lime-800 dark:hover:bg-[#292d23] dark:hover:text-lime-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>

        <div
          id="technical-tab-panel"
          role="tabpanel"
          aria-labelledby={`technical-tab-${activeTab}`}
          className="mt-5"
        >
          {activeTab === 'employees' && <TechnicalEmployeesContent />}
          {activeTab === 'projects' && <TechnicalProjectsContent />}
          {activeTab === 'documentation' && <TechnicalDocumentationContent />}
          {activeTab === 'reports' && <TechnicalReportsContent />}
        </div>
          </section>
        </div>
      </div>
    </AuthProvider>
  );
}
