import { NextResponse } from 'next/server';
import type { PrismaClient } from '@prisma/client';
import prisma from './prisma';
import { requireActor } from './authz';
import { academicScope, assertAcademicBatch } from './academic-authz';
import { assertResultNotReleased } from './academic-outcomes';
import { isSameOriginRequest } from './request-security';
import { readBody } from './ops/core';

type GradeResultsDeps = { db: PrismaClient; requireActor: typeof requireActor };
type ResultsRouteParams = { params: { id: string } };

const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'private,no-store' } });

/** Shared route handler with injectable trusted dependencies for database-backed route tests. */
export async function postGradeResults(
  request: Request,
  { params }: ResultsRouteParams,
  deps: GradeResultsDeps = { db: prisma, requireActor },
) {
  const { db, requireActor: getActor } = deps;
  if (!isSameOriginRequest(request)) return fail(403, 'Invalid request origin.');
  const actor = await getActor();
  if (!actor.ok) return actor.response;
  if (!academicScope(actor.ctx, 'academic.results.grade')) return fail(403, 'You cannot grade results.');

  const parsed = await readBody(request, ['results']);
  if (!parsed.ok) return parsed.response;
  const rows = parsed.body.results;
  if (!Array.isArray(rows) || !rows.length || rows.some((row) => !row || typeof row.enrollmentId !== 'string' || !(row.marksObtained === null || Number.isFinite(Number(row.marksObtained)) && Number(row.marksObtained) >= 0) || typeof row.feedback !== 'undefined' && typeof row.feedback !== 'string')) return fail(400, 'Result submission is invalid.');
  if (new Set(rows.map((row) => row.enrollmentId)).size !== rows.length) return fail(400, 'Duplicate enrollment rows are not allowed.');

  try {
    const items = await db.$transaction(async (tx) => {
      const assessment = await tx.assessment.findUnique({ where: { id: params.id }, select: { id: true, batchId: true, maxMarks: true, status: true } });
      if (!assessment || assessment.status !== 'PUBLISHED' || !await assertAcademicBatch(tx, actor.ctx, 'academic.results.grade', assessment.batchId, true)) throw Error('DENIED');
      const output = [];
      for (const row of rows) {
        if (row.marksObtained !== null && Number(row.marksObtained) > Number(assessment.maxMarks)) throw Error('MAX');
        const enrollment = await tx.batchEnrollment.findFirst({ where: { id: row.enrollmentId, batchId: assessment.batchId, status: 'ENROLLED' }, select: { id: true } });
        if (!enrollment) throw Error('ENROLLMENT');
        const old = await tx.assessmentResult.findUnique({ where: { assessmentId_enrollmentId: { assessmentId: params.id, enrollmentId: row.enrollmentId } }, select: { id: true, releasedAt: true, marksObtained: true, feedback: true, status: true } });
        assertResultNotReleased(old?.releasedAt ?? null);
        const data = {
          marksObtained: row.marksObtained === null ? null : Number(row.marksObtained),
          feedback: typeof row.feedback === 'string' ? row.feedback : null,
          status: row.marksObtained === null ? 'PENDING_REVIEW' : 'GRADED',
          gradedById: row.marksObtained === null ? null : actor.ctx.actorId,
          gradedAt: row.marksObtained === null ? null : new Date(),
        };
        const result = await tx.assessmentResult.upsert({
          where: { assessmentId_enrollmentId: { assessmentId: params.id, enrollmentId: row.enrollmentId } },
          create: { assessmentId: params.id, enrollmentId: row.enrollmentId, ...data },
          update: data,
        });
        await tx.auditLog.create({ data: {
          userId: actor.ctx.actorId,
          action: 'ACADEMIC_RESULT_GRADE',
          entity: 'AssessmentResult',
          entityId: result.id,
          details: JSON.stringify({
            assessmentId: params.id,
            enrollmentId: row.enrollmentId,
            before: old ? { marksObtained: old.marksObtained, feedback: old.feedback, status: old.status } : null,
            after: { marksObtained: result.marksObtained, feedback: result.feedback, status: result.status },
          }),
        } });
        output.push(result);
      }
      return output;
    }, { isolationLevel: 'Serializable' });
    return NextResponse.json({ items }, { status: 200 });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    const status = code === 'DENIED' ? 404 : code === 'ENROLLMENT' ? 422 : code === 'MAX' ? 400 : 409;
    const message = code === 'DENIED' ? 'Not found or not open for grading.' : code === 'ENROLLMENT' ? 'Student is not enrolled in this assessment batch.' : code === 'MAX' ? 'Marks exceed the maximum.' : code === 'RELEASED' ? 'Released results require Founder correction.' : 'Results could not be saved; no partial changes were committed.';
    return fail(status, message);
  }
}
