import Link from 'next/link';
import { ArrowUpRight, BookOpen } from 'lucide-react';
import type { allCourses } from '@/lib/course-catalogue';

type CatalogueCourse = (typeof allCourses)[number];

export default function CourseCatalogueCard({ course, onOpen }: { course: CatalogueCourse; onOpen?: () => void }) {
  const isMindLyft = course.provider === 'MindLyftAI';
  const providerLabel = isMindLyft ? 'MindLyft AI Programme' : `${course.provider} Programme`;

  return (
    <Link
      href={`/learning/courses/${course.slug}`}
      onClick={(event) => {
        if (!onOpen) return;
        event.preventDefault();
        onOpen();
      }}
      className="group relative flex min-h-[220px] flex-col overflow-hidden rounded-2xl border border-border bg-card p-4 pl-5 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-lg sm:p-5 sm:pl-6"
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 w-1 ${isMindLyft ? 'bg-primary' : 'bg-accent-blue'}`}
      />

      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
            <BookOpen className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[10px] font-bold uppercase tracking-[0.12em] text-primary">
              {providerLabel}
            </span>
            <span className="mt-1 block truncate text-[10px] font-medium text-slate-500 dark:text-slate-400">
              {course.programme}
            </span>
          </span>
        </div>
        <span className="shrink-0 text-right">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
            Course
          </span>
          <span className="mt-0.5 block text-[9px] font-medium uppercase tracking-wide text-slate-400">
            Catalogue
          </span>
        </span>
      </div>

      <h2 className="mt-4 text-base font-bold leading-5 text-slate-950 dark:text-white sm:text-lg">
        {course.course}
      </h2>
      <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-300">
        Listed under the <span className="font-semibold text-slate-800 dark:text-slate-100">{course.programme}</span> programme.
      </p>

      <div className="mt-4 flex flex-wrap gap-1.5">
        {[course.provider, course.programme].map((tag) => (
          <span
            key={tag}
            className="rounded-full border border-border bg-muted px-2.5 py-1 text-[10px] font-medium text-muted-foreground"
          >
            {tag}
          </span>
        ))}
      </div>

      <div className="mt-5">
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary group-hover:text-primary/80">
          View course details <ArrowUpRight className="h-3.5 w-3.5" />
        </span>
      </div>
    </Link>
  );
}
