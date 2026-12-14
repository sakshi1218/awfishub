import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assignedBatchIds, narrowAcademicBatchIds } from '@/lib/academic-authz';
import { calculateTopicProgress, countPendingMarks } from '@/lib/academic-outcomes';

const csvCell = (value: unknown) => { const raw = String(value ?? ''); const safe = /^[\t\r=+@-]/.test(raw) ? `'${raw}` : raw; return `"${safe.replace(/"/g, '""')}"`; };

export async function GET(request: Request) {
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  const scope = academicScope(auth.ctx, 'academic.reports.view');
  if (!scope) return NextResponse.json({ error: 'You cannot view academic reports.' }, { status: 403 });
  try {
    const url = new URL(request.url); const requested = url.searchParams.get('batchId');
    const fromText = url.searchParams.get('from'); const toText = url.searchParams.get('to');
    const from = fromText ? new Date(fromText) : null; const to = toText ? new Date(toText) : null;
    if ((fromText && Number.isNaN(from!.getTime())) || (toText && Number.isNaN(to!.getTime())) || (from && to && from > to)) return NextResponse.json({ error: 'Report date filters are invalid.' }, { status: 400 });
    const ids = scope === 'ORG' ? (await prisma.trainingBatch.findMany({ where: { status: { not: 'CANCELLED' } }, select: { id: true } })).map((row) => row.id) : await assignedBatchIds(prisma, auth.ctx.actorId);
    const allowedIds = narrowAcademicBatchIds(ids, requested);
    const sessionDate = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    const batches = await prisma.trainingBatch.findMany({
      where: { id: { in: allowedIds } },
      select: {
        id: true, code: true, name: true, status: true,
        course: { select: { title: true, modules: { where: { status: 'ACTIVE' }, orderBy: { sortOrder: 'asc' }, select: { id: true, title: true, topics: { where: { status: 'ACTIVE' }, select: { id: true } } } } } },
        enrollments: { where: { status: 'ENROLLED' }, select: { id: true, student: { select: { studentCode: true, fullName: true } }, progress: { select: { topicId: true, status: true, progressPercent: true } } } },
        sessions: { where: { status: { not: 'CANCELLED' }, ...(from || to ? { startsAt: sessionDate } : {}) }, select: { id: true, startsAt: true, attendance: { select: { status: true } } } },
        assessments: { select: { title: true, status: true, maxMarks: true, results: { where: { enrollment: { status: 'ENROLLED' } }, select: { status: true, marksObtained: true, releasedAt: true } } } },
      },
    });
    const items = batches.map((batch) => {
      const topics = batch.course.modules.flatMap((module) => module.topics);
      const students = batch.enrollments.map((enrollment) => {
        const progressRows = enrollment.progress;
        const progressPercent = calculateTopicProgress(topics, progressRows);
        const moduleCompletion = batch.course.modules.map((module) => ({ moduleId: module.id, title: module.title, percent: calculateTopicProgress(module.topics, progressRows) }));
        return { studentCode: enrollment.student.studentCode, name: enrollment.student.fullName, progressPercent, moduleCompletion };
      });
      const eligible = students.filter((student) => student.progressPercent !== null);
      const marks = batch.sessions.flatMap((session) => session.attendance);
      const enrolledCount = batch.enrollments.length;
      const assessments = batch.assessments.map((assessment) => {
        const released = assessment.results.filter((result) => result.releasedAt && result.marksObtained !== null);
        const graded = assessment.results.filter((result) => result.status === 'GRADED' && result.marksObtained !== null).length;
        return { title: assessment.title, status: assessment.status, maxMarks: assessment.maxMarks, graded, pending: countPendingMarks(enrolledCount, assessment.results), releasedAverage: released.length ? Math.round((released.reduce((sum, result) => sum + Number(result.marksObtained), 0) / released.length) * 100) / 100 : null, releasedCount: released.length };
      });
      return {
        batchId: batch.id, code: batch.code, name: batch.name, status: batch.status, course: batch.course.title,
        enrolled: enrolledCount, sessions: batch.sessions.length, courseTopics: topics.length, students,
        sessionStatistics: { scheduledInRange: batch.sessions.length, attendanceRecorded: marks.length },
        overallProgress: eligible.length ? Math.round(eligible.reduce((sum, student) => sum + (student.progressPercent ?? 0), 0) / eligible.length) : null,
        attendance: { recorded: marks.length, unmarked: Math.max(0, batch.sessions.length * enrolledCount - marks.length), present: marks.filter((row) => row.status === 'PRESENT').length, absent: marks.filter((row) => row.status === 'ABSENT').length, late: marks.filter((row) => row.status === 'LATE').length, excused: marks.filter((row) => row.status === 'EXCUSED').length },
        assessments, releasedAssessmentAverage: (() => { const count = assessments.reduce((sum, assessment) => sum + assessment.releasedCount, 0); return count ? Math.round(assessments.reduce((sum, assessment) => sum + (assessment.releasedAverage ?? 0) * assessment.releasedCount, 0) / count * 100) / 100 : null; })(),
        pendingGrading: assessments.reduce((sum, assessment) => sum + (assessment.status === 'PUBLISHED' || assessment.status === 'CLOSED' ? assessment.pending : 0), 0),
      };
    });
    if (url.searchParams.get('format') === 'csv') {
      const rows: unknown[][] = [['Record type', 'Batch', 'Course', 'Student code', 'Student', 'Student progress', 'Module', 'Module progress', 'Enrolled', 'Sessions in date range', 'Recorded attendance', 'Unmarked attendance', 'Present', 'Absent', 'Late', 'Excused', 'Assessment', 'Assessment status', 'Graded', 'Pending grading', 'Released average']];
      for (const item of items) {
        rows.push(['BATCH', item.code, item.course, '', '', item.overallProgress ?? '', '', '', item.enrolled, item.sessions, item.attendance.recorded, item.attendance.unmarked, item.attendance.present, item.attendance.absent, item.attendance.late, item.attendance.excused, '', '', '', item.pendingGrading, item.releasedAssessmentAverage ?? '']);
        for (const student of item.students) {
          if (student.moduleCompletion.length) for (const moduleRecord of student.moduleCompletion) rows.push(['STUDENT_MODULE', item.code, item.course, student.studentCode, student.name, student.progressPercent ?? '', moduleRecord.title, moduleRecord.percent ?? '', '', '', '', '', '', '', '', '', '', '', '', '', '']);
          else rows.push(['STUDENT', item.code, item.course, student.studentCode, student.name, student.progressPercent ?? '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']);
        }
        for (const assessment of item.assessments) rows.push(['ASSESSMENT', item.code, item.course, '', '', '', '', '', '', '', '', '', '', '', '', '', assessment.title, assessment.status, assessment.graded, assessment.pending, assessment.releasedAverage ?? '']);
      }
      return new NextResponse(rows.map((row) => row.map(csvCell).join(',')).join('\r\n'), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="academic-report.csv"', 'Cache-Control': 'private,no-store' } });
    }
    return NextResponse.json({ filters: { batchId: requested, from: fromText, to: toText }, items }, { headers: { 'Cache-Control': 'private,no-store', Vary: 'Cookie' } });
  } catch { return NextResponse.json({ error: 'Report data is temporarily unavailable.' }, { status: 503 }); }
}
