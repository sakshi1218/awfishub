import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assignedBatchIds, indiaDayBounds } from '@/lib/academic-authz';
import { calculateTopicProgress, countPendingMarks } from '@/lib/academic-outcomes';

const unavailable = (status = 503) => NextResponse.json({ error: 'Academic data is temporarily unavailable.' }, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET() {
  const auth = await requireActor();
  if (!auth.ok) return auth.response;
  const scope = academicScope(auth.ctx, 'academic.batches.view');
  if (!scope) return unavailable(403);
  try {
    const batchIds = scope === 'ORG'
      ? (await prisma.trainingBatch.findMany({ where: { status: { not: 'CANCELLED' } }, select: { id: true } })).map((b) => b.id)
      : await assignedBatchIds(prisma, auth.ctx.actorId);
    const { start, end } = indiaDayBounds();
    const now = new Date();
    const [batches, students, todaySessions, upcomingSessions, attendance, todaySessionRows, progressBatches, activeAssessments, recentSessions] = await Promise.all([
      prisma.trainingBatch.count({ where: { id: { in: batchIds }, status: { not: 'CANCELLED' } } }),
      prisma.batchEnrollment.count({ where: { batchId: { in: batchIds }, status: 'ENROLLED' } }),
      prisma.trainingSession.count({ where: { batchId: { in: batchIds }, status: { not: 'CANCELLED' }, startsAt: { gte: start, lt: end } } }),
      prisma.trainingSession.findMany({
        where: { batchId: { in: batchIds }, status: 'SCHEDULED', startsAt: { gte: now } },
        select: { id: true, title: true, startsAt: true, endsAt: true, deliveryMode: true, locationOrLink: true, batch: { select: { id: true, code: true, name: true, course: { select: { title: true, code: true, version: true } } } }, topic: { select: { title: true } } },
        orderBy: { startsAt: 'asc' }, take: 6,
      }),
      prisma.studentAttendance.groupBy({ by: ['status'], where: { session: { batchId: { in: batchIds } } }, _count: { _all: true } }),
      prisma.trainingSession.findMany({ where: { batchId: { in: batchIds }, status: { not: 'CANCELLED' }, startsAt: { gte: start, lt: end } }, select: { id: true, batchId: true } }),
      academicScope(auth.ctx, 'academic.progress.view') ? prisma.trainingBatch.findMany({ where: { id: { in: batchIds }, status: { not: 'CANCELLED' } }, select: { enrollments: { where: { status: 'ENROLLED' }, select: { progress: { select: { topicId: true, progressPercent: true } } } }, course: { select: { modules: { where: { status: 'ACTIVE' }, select: { topics: { where: { status: 'ACTIVE' }, select: { id: true } } } } } } } }) : Promise.resolve([]),
      academicScope(auth.ctx, 'academic.results.view') ? prisma.assessment.findMany({ where: { batchId: { in: batchIds }, status: { in: ['PUBLISHED', 'CLOSED'] } }, select: { batchId: true, results: { where: { enrollment: { status: 'ENROLLED' } }, select: { status: true, marksObtained: true } } } }) : Promise.resolve([]),
      prisma.trainingSession.findMany({ where: { batchId: { in: batchIds } }, orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, title: true, createdAt: true, batch: { select: { code: true } } } }),
    ]);
    const [enrollmentCounts, attendanceCounts] = await Promise.all([
      prisma.batchEnrollment.groupBy({ by: ['batchId'], where: { batchId: { in: batchIds }, status: 'ENROLLED' }, _count: { _all: true } }),
      prisma.studentAttendance.groupBy({ by: ['sessionId'], where: { sessionId: { in: todaySessionRows.map((s) => s.id) } }, _count: { _all: true } }),
    ]);
    const enrolledByBatch = new Map(enrollmentCounts.map((r) => [r.batchId, r._count._all]));
    const markedBySession = new Map(attendanceCounts.map((r) => [r.sessionId, r._count._all]));
    const pendingUnmarked = todaySessionRows.reduce((n, session) => n + Math.max(0, (enrolledByBatch.get(session.batchId) ?? 0) - (markedBySession.get(session.id) ?? 0)), 0);
    const attendanceSummary = Object.fromEntries(attendance.map((r) => [r.status.toLowerCase(), r._count._all]));
    const eligibleProgress = progressBatches.flatMap((batch) => {
      const topics = batch.course.modules.flatMap((module) => module.topics);
      if (!topics.length) return [];
      return batch.enrollments.map((enrollment) => calculateTopicProgress(topics, enrollment.progress) ?? 0);
    });
    const enrollmentByBatch = new Map(enrollmentCounts.map((row) => [row.batchId, row._count._all]));
    const pendingGrading = activeAssessments.reduce((total, assessment) => total + countPendingMarks(enrollmentByBatch.get(assessment.batchId) ?? 0, assessment.results), 0);
    const [recentProgress, recentResults, recentAssessments] = await Promise.all([
      academicScope(auth.ctx, 'academic.progress.view') ? prisma.courseProgress.findMany({ where: { enrollment: { batchId: { in: batchIds } } }, orderBy: { updatedAt: 'desc' }, take: 5, select: { id: true, updatedAt: true, enrollment: { select: { batch: { select: { code: true } }, student: { select: { studentCode: true } } } } } }) : Promise.resolve([]),
      academicScope(auth.ctx, 'academic.results.view') ? prisma.assessmentResult.findMany({ where: { assessment: { batchId: { in: batchIds } } }, orderBy: { updatedAt: 'desc' }, take: 5, select: { id: true, updatedAt: true, assessment: { select: { title: true, batch: { select: { code: true } } } } } }) : Promise.resolve([]),
      academicScope(auth.ctx, 'academic.assessments.view') ? prisma.assessment.findMany({ where: { batchId: { in: batchIds } }, orderBy: { updatedAt: 'desc' }, take: 5, select: { id: true, title: true, status: true, updatedAt: true, batch: { select: { code: true } } } }) : Promise.resolve([]),
    ]);
    const recentActivity = [
      ...recentSessions.map((row) => ({ id: `session-${row.id}`, kind: 'SESSION', label: `${row.title} · ${row.batch.code}`, at: row.createdAt })),
      ...recentProgress.map((row) => ({ id: `progress-${row.id}`, kind: 'PROGRESS', label: `Progress updated · ${row.enrollment.student.studentCode} · ${row.enrollment.batch.code}`, at: row.updatedAt })),
      ...recentResults.map((row) => ({ id: `result-${row.id}`, kind: 'RESULT', label: `Result updated · ${row.assessment.title} · ${row.assessment.batch.code}`, at: row.updatedAt })),
      ...recentAssessments.map((row) => ({ id: `assessment-${row.id}`, kind: 'ASSESSMENT', label: `${row.title} ${row.status.toLowerCase()} · ${row.batch.code}`, at: row.updatedAt })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 8).map((row) => ({ ...row, at: row.at.toISOString() }));
    return NextResponse.json({
      identity: { id: auth.ctx.actorId, roles: Array.from(auth.ctx.roles) },
      assignedBatches: batches, assignedStudents: students, todaySessions, upcomingSessions,
      attendance: { recorded: Object.values(attendanceSummary).reduce((a, b) => a + b, 0), byStatus: attendanceSummary, pendingUnmarkedToday: pendingUnmarked },
      courseProgress: { available: academicScope(auth.ctx, 'academic.progress.view') !== null, averagePercent: eligibleProgress.length ? Math.round(eligibleProgress.reduce((sum, value) => sum + value, 0) / eligibleProgress.length) : null },
      assessments: { available: academicScope(auth.ctx, 'academic.results.view') !== null, pendingGrading }, recentActivity,
      schedulePermission: academicScope(auth.ctx, 'academic.sessions.schedule') !== null,
    }, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
  } catch {
    return unavailable();
  }
}
