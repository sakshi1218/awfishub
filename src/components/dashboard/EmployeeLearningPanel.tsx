'use client';

import Link from 'next/link';
import { ArrowRight, BookOpen, CheckCircle2, Clock3, Compass, GraduationCap, Play, Sparkles } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { MOCK_EMPLOYEE_COURSE_PROGRESS } from '@/data/mock/employeeWorkspace';

export default function EmployeeLearningPanel({ compact = false }: { compact?: boolean }) {
  const { courses } = useApp();
  const enrolledCourses = MOCK_EMPLOYEE_COURSE_PROGRESS.flatMap((enrollment) => {
    const course = courses.find((item) => item.id === enrollment.courseId);
    return course ? [{ ...course, ...enrollment }] : [];
  });
  const visibleCourses = compact ? enrolledCourses.slice(0, 2) : enrolledCourses;
  const averageProgress = enrolledCourses.length
    ? Math.round(enrolledCourses.reduce((total, course) => total + course.progressPct, 0) / enrolledCourses.length)
    : 0;
  const completedCourses = enrolledCourses.filter((course) => Number(course.progressPct) === 100).length;
  const inProgressCourses = enrolledCourses.filter((course) => Number(course.progressPct) > 0 && Number(course.progressPct) < 100).length;
  const enrolledCourseIds = new Set(enrolledCourses.map((course) => course.id));
  const availableCourses = courses.filter((course) => course.status === 'Active' && !enrolledCourseIds.has(course.id));
  const learningStats = [
    { label: 'Enrolled courses', value: enrolledCourses.length, detail: 'In your learning plan', icon: BookOpen, color: 'violet' },
    { label: 'In progress', value: inProgressCourses, detail: 'Ready to continue', icon: Play, color: 'blue' },
    { label: 'Completed', value: completedCourses, detail: 'Courses finished', icon: CheckCircle2, color: 'emerald' },
    { label: 'Average progress', value: `${averageProgress}%`, detail: 'Across enrolled courses', icon: GraduationCap, color: 'amber' },
  ];

  return (
    <div className={compact ? '' : 'space-y-5'}>
      {!compact && (
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {learningStats.map((stat) => {
            const Icon = stat.icon;
            const tone = {
              violet: 'bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
              blue: 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
              emerald: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
              amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
            }[stat.color];
            return (
              <article key={stat.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${tone}`}><Icon className="h-4 w-4" /></span>
                <p className="mt-4 text-xs font-medium text-slate-500 dark:text-slate-400">{stat.label}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{stat.value}</p>
                <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{stat.detail}</p>
              </article>
            );
          })}
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-violet-600 dark:text-violet-300" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">{compact ? 'My Learning' : 'Continue learning'}</h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {enrolledCourses.length} enrolled courses · {averageProgress}% average progress
            </p>
          </div>
          <Link
            href={compact ? '/my-learning' : '/learning/courses'}
            className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300"
          >
            {compact ? 'View all' : 'Browse course catalogue'} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className={`mt-4 ${compact ? 'space-y-3' : 'grid gap-3 md:grid-cols-2'}`}>
          {visibleCourses.map((course) => (
            <article key={course.id} className="rounded-xl border border-slate-100 p-4 dark:border-slate-800">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="inline-flex rounded-full bg-violet-50 px-2 py-1 text-[10px] font-semibold text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">{course.category}</span>
                  <h3 className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">{course.name}</h3>
                  {!compact && <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500 dark:text-slate-400">{course.description}</p>}
                </div>
                <span className="shrink-0 text-sm font-bold text-violet-700 dark:text-violet-300">{course.progressPct}%</span>
              </div>
              <div
                className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                role="progressbar"
                aria-label={`${course.name} progress`}
                aria-valuenow={course.progressPct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full rounded-full bg-gradient-to-r from-violet-600 to-blue-500" style={{ width: `${course.progressPct}%` }} />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <Play className="h-3.5 w-3.5 text-violet-500" /> Next: {course.nextLesson}
                </p>
                {!compact && <span className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400"><Clock3 className="h-3 w-3" /> {course.duration}</span>}
              </div>
              <Link
                href="/learning/courses"
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900 dark:text-blue-300"
              >
                <Play className="h-3.5 w-3.5" /> Continue learning
              </Link>
            </article>
          ))}
          {!visibleCourses.length && (
            <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              No enrolled courses are available.
            </p>
          )}
        </div>
        <p className="mt-3 text-[10px] text-slate-400">Course progress is illustrative demo data.</p>
      </section>

      {!compact && (
        <>
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Compass className="h-4 w-4 text-blue-600 dark:text-blue-300" />
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Explore available courses</h2>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Discover more learning opportunities from the company catalogue.</p>
              </div>
              <Link href="/learning/courses" className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300">
                View catalogue <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            {availableCourses.length ? (
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {availableCourses.map((course) => (
                  <article key={course.id} className="rounded-xl border border-slate-100 p-4 dark:border-slate-800">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="inline-flex rounded-full bg-blue-50 px-2 py-1 text-[10px] font-semibold text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">{course.category}</span>
                        <h3 className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">{course.name}</h3>
                      </div>
                      <Sparkles className="h-4 w-4 shrink-0 text-amber-500" />
                    </div>
                    <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">{course.description}</p>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[10px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <span>{course.duration}</span>
                      <span>Instructor: {course.assignedFaculty}</span>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                You are enrolled in all currently available courses.
              </p>
            )}
          </section>

          <aside className="flex items-start gap-3 rounded-2xl border border-violet-100 bg-gradient-to-r from-violet-50 to-blue-50 p-4 dark:border-violet-900/50 dark:from-violet-950/30 dark:to-blue-950/20">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-violet-600 shadow-sm dark:bg-slate-900 dark:text-violet-300"><GraduationCap className="h-4 w-4" /></span>
            <div>
              <h2 className="text-xs font-bold text-slate-800 dark:text-slate-100">Make learning part of your week</h2>
              <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">Pick up where you left off, complete one lesson at a time, and discuss relevant learning goals with your manager.</p>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
