'use client';

import React, { useMemo, useState } from 'react';
import { ArrowRight, BadgeDollarSign, Code2, Film } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { FOUNDER_PILLARS } from '@/data/mock/founderPillars';
import { demoEnrollmentTrend } from '@/lib/lms-demo-data';
import { useApp } from '@/context/AppContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import {
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from 'recharts';
import VerticalDetailView from './VerticalDetailView';

const employeeChartConfig = {
  value: { label: 'Avg. task progress', color: '#7c3aed' },
} satisfies ChartConfig;

const departmentChartConfig = {
  value: { label: 'Approved tasks (%)', color: '#2563eb' },
} satisfies ChartConfig;

const enrollmentChartConfig = {
  value: { label: 'New students', color: '#0891b2' },
} satisfies ChartConfig;

const courseChartConfig = {
  value: { label: 'Avg. course progress (%)', color: '#059669' },
} satisfies ChartConfig;

const taskChartConfig = {
  value: { label: 'Tasks', color: '#d97706' },
} satisfies ChartConfig;

const financeChartConfig = {
  amount: { label: 'Amount (₹)', color: '#db2777' },
} satisfies ChartConfig;

export default function FounderDashboard() {
  const [selectedVertical, setSelectedVertical] = useState<string | null>(null);
  const router = useRouter();
  const { employees, tasks, courses, students, crmLeads, expenseClaims } = useApp();

  const employeePerformance = useMemo(() => {
    const performanceByEmployee = new Map<string, { progressTotal: number; tasks: number }>();
    tasks.forEach((task) => {
      const current = performanceByEmployee.get(task.assignedToName) ?? { progressTotal: 0, tasks: 0 };
      current.progressTotal += task.progressPct;
      current.tasks += 1;
      performanceByEmployee.set(task.assignedToName, current);
    });
    return Array.from(performanceByEmployee, ([name, data]) => ({
      name: name.split(' ')[0],
      value: Math.round(data.progressTotal / data.tasks),
    })).sort((a, b) => b.value - a.value).slice(0, 6);
  }, [tasks]);

  const departmentPerformance = useMemo(() => {
    const performanceByDepartment = new Map<string, { approved: number; tasks: number }>();
    tasks.forEach((task) => {
      const current = performanceByDepartment.get(task.department) ?? { approved: 0, tasks: 0 };
      current.tasks += 1;
      if (task.status === 'Approved') current.approved += 1;
      performanceByDepartment.set(task.department, current);
    });
    return Array.from(performanceByDepartment, ([name, data]) => ({
      name: name.replace(' Department', ''),
      value: data.tasks ? Math.round((data.approved / data.tasks) * 100) : 0,
    })).sort((a, b) => b.value - a.value).slice(0, 6);
  }, [tasks]);

  const courseCompletion = useMemo(() => courses.map((course) => {
    const courseStudents = students.filter((student) => student.course === course.name);
    const progress = courseStudents.length
      ? courseStudents.reduce((total, student) => total + student.progressPct, 0) / courseStudents.length
      : 0;
    return { name: course.name, value: Math.round(progress) };
  }), [courses, students]);

  const taskStatusData = useMemo(() => {
    const statuses = [
      { status: 'Assigned', name: 'Assigned' },
      { status: 'In Progress', name: 'In progress' },
      { status: 'Submitted', name: 'Submitted' },
      { status: 'Approved', name: 'Approved' },
      { status: 'Returned', name: 'Returned' },
    ];
    return statuses.map(({ status, name }) => ({
      name,
      value: tasks.filter((task) => task.status === status).length,
    }));
  }, [tasks]);

  const financeData = useMemo(() => [
    {
      name: 'Won opportunities',
      amount: crmLeads.filter((lead) => lead.stage === 'Won').reduce((total, lead) => total + lead.expectedOpportunity, 0),
    },
    {
      name: 'Expense claims',
      amount: expenseClaims.reduce((total, claim) => total + claim.amount, 0),
    },
  ], [crmLeads, expenseClaims]);

  if (selectedVertical && FOUNDER_PILLARS[selectedVertical]) {
    return (
      <VerticalDetailView
        pillar={FOUNDER_PILLARS[selectedVertical]}
        onBack={() => setSelectedVertical(null)}
      />
    );
  }

  const pillarsList = [
    FOUNDER_PILLARS['education'],
    FOUNDER_PILLARS['innovation'],
    FOUNDER_PILLARS['ai-it-solutions'],
  ];
  const otherModules = [
    { name: 'MEDIA', description: 'Manage media campaigns, content and brand activity.', href: '/media', icon: Film, openLabel: 'Media' },
    { name: 'SALES', description: 'Manage sales activity, client relationships and performance.', href: '/sales', icon: BadgeDollarSign, openLabel: 'Sales' },
    { name: 'TECHNICAL TEAM', description: 'Manage technical projects, development and team work.', href: '/technical/dashboard', icon: Code2, openLabel: 'Technical Team' },
    { name: 'ACCOUNTS', description: 'Manage finance and accounts workflows.', href: '/accounts', icon: BadgeDollarSign, openLabel: 'Accounts' },
  ];

  const dashboardCharts = [
    { title: 'Employee performance', description: 'Average progress on assigned tasks', data: employeePerformance, config: employeeChartConfig, max: 100, suffix: '%' },
    { title: 'Department performance', description: 'Share of tasks approved', data: departmentPerformance, config: departmentChartConfig, max: 100, suffix: '%' },
    { title: 'Student enrollment', description: 'Monthly enrollment sample', data: demoEnrollmentTrend.map((point) => ({ name: point.month, value: point.students })), config: enrollmentChartConfig },
    { title: 'Course completion', description: `Average learner progress across ${courses.length} courses`, data: courseCompletion, config: courseChartConfig, max: 100, suffix: '%' },
    { title: 'Task completion', description: `Task status distribution · ${tasks.length} total tasks`, data: taskStatusData, config: taskChartConfig },
  ];

  return (
    <div className="w-full space-y-8 sm:space-y-10 py-3 sm:py-6">
      {/* Executive Welcome Header */}
      <header className="space-y-1.5 text-left">
        <h1 className="text-2xl sm:text-3xl lg:text-[34px] font-bold tracking-tight text-slate-900 dark:text-white">
          Welcome Back, Founder!
        </h1>
        <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400">
          Manage all three business verticals from one central workspace.
        </p>
      </header>

      {/* Exactly Three Main Company Pillars in a single horizontal row on desktop */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-7 items-stretch">
        {pillarsList.map((pillar) => {
          return (
            <div
              key={pillar.id}
              onClick={() => {
                if (pillar.id === 'education') {
                  router.push('/tasks');
                  return;
                }
                setSelectedVertical(pillar.id);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (pillar.id === 'education') {
                    router.push('/tasks');
                    return;
                  }
                  setSelectedVertical(pillar.id);
                }
              }}
              className="group text-left p-7 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141824] shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-lg hover:border-slate-400 dark:hover:border-slate-600 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-white"
            >
              <div>
                {/* Vertical Name */}
                <div className="flex items-center justify-between">
                  <h2 className="text-xl sm:text-[22px] font-bold tracking-tight text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    {pillar.name}
                  </h2>
                </div>

                {/* Short Description */}
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed min-h-[42px]">
                  {pillar.description}
                </p>

              </div>

              {/* Simple Text Link at the bottom */}
              <div className="mt-8 pt-4 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors flex items-center gap-1.5">
                  Open {pillar.name === 'AI IT SOLUTIONS' ? 'AI IT Solutions' : pillar.name.charAt(0) + pillar.name.slice(1).toLowerCase()}
                </span>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 group-hover:translate-x-1 transition-all" />
              </div>
            </div>
          );
        })}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Other Modules
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-7 items-stretch">
          {otherModules.map((module) => {
            const Icon = module.icon;
            return (
              <button
                key={module.href}
                type="button"
                onClick={() => router.push(module.href)}
                className="group text-left p-7 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141824] shadow-[0_1px_3px_rgba(0,0,0,0.04)] hover:shadow-lg hover:border-slate-400 dark:hover:border-slate-600 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-white"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-xl sm:text-[22px] font-bold tracking-tight text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      {module.name}
                    </h3>
                    <Icon className="w-5 h-5 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors" />
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed min-h-[42px]">
                    {module.description}
                  </p>
                </div>
                <div className="mt-8 pt-4 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    Open {module.openLabel}
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 group-hover:translate-x-1 transition-all" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-4" aria-labelledby="founder-analytics-heading">
        <div className="space-y-1">
          <h2 id="founder-analytics-heading" className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Founder Analytics
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Prototype charts based on the project’s sample data.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          {dashboardCharts.map((chart) => (
            <Card key={chart.title} className="border-slate-200 dark:border-slate-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{chart.title}</CardTitle>
                <CardDescription>{chart.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <ChartContainer config={chart.config} className="h-[240px] w-full">
                  <BarChart data={chart.data} accessibilityLayer margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis dataKey="name" tickLine={false} axisLine={false} tickMargin={8} interval={0} angle={-15} textAnchor="end" height={48} />
                    <YAxis tickLine={false} axisLine={false} width={42} domain={chart.max ? [0, chart.max] : undefined} tickFormatter={(value) => chart.suffix ? `${value}${chart.suffix}` : Number(value).toLocaleString('en-IN')} />
                    <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
                    <Bar dataKey="value" fill="var(--color-value)" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ChartContainer>
              </CardContent>
            </Card>
          ))}

          <Card className="border-slate-200 dark:border-slate-800">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Revenue and expenses</CardTitle>
              <CardDescription>Won opportunity value compared with submitted expense claims · sample data</CardDescription>
            </CardHeader>
            <CardContent>
              <ChartContainer config={financeChartConfig} className="h-[240px] w-full">
                <BarChart data={financeData} accessibilityLayer margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} tickMargin={8} />
                  <YAxis tickLine={false} axisLine={false} width={56} tickFormatter={(value) => `₹${Math.round(Number(value) / 1000)}k`} />
                  <ChartTooltip cursor={false} content={<ChartTooltipContent formatter={(value) => `₹${Number(value).toLocaleString('en-IN')}`} />} />
                  <Bar dataKey="amount" fill="var(--color-amount)" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
