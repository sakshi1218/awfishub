'use client';

import Link from 'next/link';
import { ArrowRight, BookOpen, Play } from 'lucide-react';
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

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-violet-600 dark:text-violet-300" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">My Learning</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {enrolledCourses.length} enrolled courses · {averageProgress}% average progress
          </p>
        </div>
        <Link
          href={compact ? '/my-learning' : '/learning/courses'}
          className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-violet-300"
        >
          {compact ? 'View all' : 'Browse courses'} <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="mt-4 space-y-3">
        {visibleCourses.map((course) => (
          <article key={course.id} className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{course.name}</h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{course.nextLesson}</p>
              </div>
              <span className="text-xs font-bold text-violet-700 dark:text-violet-300">{course.progressPct}%</span>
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
            <Link
              href="/learning/courses"
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900 dark:text-blue-300"
            >
              <Play className="h-3.5 w-3.5" /> Continue Learning
            </Link>
          </article>
        ))}
        {!visibleCourses.length && (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
            No enrolled courses are available.
          </p>
        )}
      </div>
      <p className="mt-3 text-[10px] text-slate-400">Progress is illustrative demo data.</p>
    </section>
  );
}
