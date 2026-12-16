import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import type { ActorContext } from './authz-core';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { hasPermission } from '@/lib/authz-core';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody } from '@/lib/ops/core';
import { isFollowUpOverdue, normalizeIdentityEmail, normalizeIdentityPhone, validateAdmissionAction } from './counselor-batch2-domain';
import { performAdmissionConversion } from './counselor-admission-conversion';
import { indiaDayBounds } from './academic-authz';

const METHODS = ['PHONE', 'IN_PERSON', 'ONLINE', 'EMAIL', 'WHATSAPP', 'OTHER'] as const;
const SESSION_VIEW = 'counselor.sessions.view';
const SESSION_MANAGE = 'counselor.sessions.manage';
const FOLLOWUP_VIEW = 'counselor.followups.view';
const FOLLOWUP_MANAGE = 'counselor.followups.manage';
const ADMISSION_VIEW = 'counselor.admissions.view';
const ADMISSION_MANAGE = 'counselor.admissions.manage';
const ADMISSION_REVIEW = 'counselor.admissions.review';
const ADMISSION_CONVERT = 'counselor.admissions.convert';

type Scope = 'OWN' | 'ORG';
type Tx = Prisma.TransactionClient;

function json(value: unknown, status = 200) { return NextResponse.json(value, { status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } }); }
function fail(status: number, error: string) { return json({ error }, status); }
function scopeFor(ctx: ActorContext, permission: string): Scope | null {
  if (!ctx.eligible || !hasPermission(ctx, permission)) return null;
  const scopes = ctx.holdings.get(permission);
  if (scopes?.has('ORG')) return 'ORG';
  if (scopes?.has('OWN')) return 'OWN';
  return null;
}
function validDate(value: unknown): Date | null { if (typeof value !== 'string' || !value.trim()) return null; const date = new Date(value); return Number.isNaN(date.getTime()) ? null : date; }
function cleanText(value: unknown, max: number, required = false): string | null {
  if (value === undefined || value === null) return required ? null : '';
  if (typeof value !== 'string') return null;
  const result = value.trim();
  if (result.length > max || (required && !result)) return null;
  return result || null;
}
function method(value: unknown): string | null { return typeof value === 'string' && (METHODS as readonly string[]).includes(value) ? value : null; }
async function setActor(tx: Tx, actorId: string, reason = '') {
  await tx.$queryRaw`SELECT set_config('awfishub.counselor_actor_id', ${actorId}, true), set_config('awfishub.counselor_reason', ${reason}, true)`;
}
async function currentInquiry(tx: Tx, inquiryId: string, scope: Scope, actorId: string, lock = true) {
  if (lock) await tx.$queryRaw`SELECT "id" FROM public."StudentInquiry" WHERE "id"=${inquiryId}::uuid FOR UPDATE`;
  const inquiry = await tx.studentInquiry.findUnique({ where: { id: inquiryId }, select: { id: true, reference: true, prospectiveStudentName: true, email: true, mobileNumber: true, interestedCourse: true, assignedCounselorId: true, status: true, archivedAt: true } });
  if (!inquiry || inquiry.archivedAt || !inquiry.assignedCounselorId || (scope === 'OWN' && inquiry.assignedCounselorId !== actorId)) return null;
  return inquiry;
}
function isSameOrigin(request: Request) { return isSameOriginRequest(request); }
function serverError() { return fail(503, 'Counselor operations are temporarily unavailable.'); }

export async function listCounselingSessions(request: Request) {
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  const scope = scopeFor(auth.ctx, SESSION_VIEW); if (!scope) return fail(403, 'You do not have permission to view counseling sessions.');
  const inquiryId = new URL(request.url).searchParams.get('inquiryId');
  try {
    const [items,courses] = await Promise.all([prisma.counselingSession.findMany({
      where: { ...(inquiryId ? { inquiryId } : {}), ...(scope === 'OWN' ? { inquiry: { assignedCounselorId: auth.ctx.actorId } } : {}) },
      orderBy: [{ startsAt: 'desc' }, { id: 'desc' }], take: 200,
      include: { inquiry: { select: { id: true, reference: true, prospectiveStudentName: true, assignedCounselorId: true } }, recommendedCourse: { select: { id: true, code: true, title: true, version: true } }, history: { orderBy: { createdAt: 'desc' }, take: 20, select: { action: true, reason: true, createdAt: true, actor: { select: { name: true } } } } },
    }),prisma.course.findMany({where:{status:{in:['PUBLISHED','ACTIVE']}},orderBy:{title:'asc'},select:{id:true,code:true,title:true,version:true}})]);
    return json({ items,courses });
  } catch { return serverError(); }
}

export async function createCounselingSession(request: Request) {
  if (!isSameOrigin(request)) return fail(403, 'Invalid request origin.');
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  const scope = scopeFor(auth.ctx, SESSION_MANAGE); if (!scope) return fail(403, 'You do not have permission to schedule counseling sessions.');
  const parsed = await readBody(request, ['inquiryId','startsAt','endsAt','interactionMethod','studentRequirements','careerInterests','recommendedCourseId','notes','nextFollowUpAt']); if (!parsed.ok) return parsed.response;
  const b = parsed.body; const startsAt = validDate(b.startsAt); const endsAt = validDate(b.endsAt); const nextFollowUpAt = b.nextFollowUpAt == null || b.nextFollowUpAt === '' ? null : validDate(b.nextFollowUpAt); const interactionMethod = method(b.interactionMethod);
  if (typeof b.inquiryId !== 'string' || !startsAt || !endsAt || endsAt <= startsAt || !interactionMethod || (b.nextFollowUpAt && !nextFollowUpAt)) return fail(400, 'Inquiry, session time, and interaction method are required.');
  const studentRequirements = cleanText(b.studentRequirements, 3000); const careerInterests = cleanText(b.careerInterests, 3000); const notes = cleanText(b.notes, 5000);
  if (studentRequirements === null || careerInterests === null || notes === null) return fail(400, 'Counseling notes exceed the allowed length.');
  try {
    const item = await prisma.$transaction(async (tx) => {
      const inquiry = await currentInquiry(tx, b.inquiryId as string, scope, auth.ctx.actorId);
      if (!inquiry || ['CLOSED','NOT_INTERESTED','ADMITTED'].includes(inquiry.status)) throw new Error('NOT_FOUND');
      if (b.recommendedCourseId != null && typeof b.recommendedCourseId !== 'string') throw new Error('INVALID_COURSE');
      if (b.recommendedCourseId && !await tx.course.findFirst({ where: { id: b.recommendedCourseId, status: { in: ['PUBLISHED','ACTIVE'] } }, select: { id: true } })) throw new Error('INVALID_COURSE');
      await setActor(tx, auth.ctx.actorId);
      return tx.counselingSession.create({ data: { inquiryId: inquiry.id, responsibleCounselorId: inquiry.assignedCounselorId!, createdById: auth.ctx.actorId, startsAt, endsAt, interactionMethod, studentRequirements, careerInterests, recommendedCourseId: b.recommendedCourseId as string | undefined, notes, nextFollowUpAt }, include: { inquiry: { select: { reference: true, prospectiveStudentName: true } } } });
    }, { isolationLevel: 'Serializable' });
    return json({ item }, 201);
  } catch (error) { const code = error instanceof Error ? error.message : ''; return code === 'NOT_FOUND' ? fail(404, 'Inquiry not found.') : code === 'INVALID_COURSE' ? fail(422, 'Recommended course is unavailable.') : serverError(); }
}

export async function updateCounselingSession(request: Request, id: string) {
  if (!isSameOrigin(request)) return fail(403, 'Invalid request origin.');
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  const scope = scopeFor(auth.ctx, SESSION_MANAGE); if (!scope) return fail(403, 'You do not have permission to manage counseling sessions.');
  const parsed = await readBody(request, ['action','startsAt','endsAt','interactionMethod','studentRequirements','careerInterests','recommendedCourseId','notes','outcome','nextFollowUpAt','reason']); if (!parsed.ok) return parsed.response;
  const b = parsed.body; const action = b.action;
  if (!['reschedule','complete','cancel'].includes(String(action))) return fail(400, 'A valid session action is required.');
  try {
    const item = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM public."CounselingSession" WHERE "id"=${id}::uuid FOR UPDATE`;
      const current = await tx.counselingSession.findUnique({ where: { id } }); if (!current) throw new Error('NOT_FOUND');
      const inquiry = await currentInquiry(tx, current.inquiryId, scope, auth.ctx.actorId); if (!inquiry) throw new Error('NOT_FOUND');
      if (current.status !== 'SCHEDULED') throw new Error('CLOSED');
      await setActor(tx, auth.ctx.actorId, typeof b.reason === 'string' ? b.reason.trim() : '');
      if (action === 'cancel') {
        const reason = cleanText(b.reason, 1000, true); if (!reason || reason.length < 5) throw new Error('REASON');
        return tx.counselingSession.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancellationReason: reason } });
      }
      const data: Prisma.CounselingSessionUpdateInput = {};
      if(current.responsibleCounselorId!==inquiry.assignedCounselorId) data.responsibleCounselor={connect:{id:inquiry.assignedCounselorId!}};
      if (action === 'complete') {
        const outcome = cleanText(b.outcome, 3000, true); if (!outcome) throw new Error('OUTCOME');
        if (current.endsAt > new Date()) throw new Error('FUTURE');
        data.status = 'COMPLETED'; data.outcome = outcome;
      } else {
        const startsAt = validDate(b.startsAt); const endsAt = validDate(b.endsAt); if (!startsAt || !endsAt || endsAt <= startsAt) throw new Error('TIME');
        data.startsAt = startsAt; data.endsAt = endsAt;
        if (b.interactionMethod !== undefined) { const m = method(b.interactionMethod); if (!m) throw new Error('METHOD'); data.interactionMethod = m; }
      }
      if (b.studentRequirements !== undefined) { const value = cleanText(b.studentRequirements, 3000); if (value === null) throw new Error('TEXT'); data.studentRequirements = value; }
      if (b.careerInterests !== undefined) { const value = cleanText(b.careerInterests, 3000); if (value === null) throw new Error('TEXT'); data.careerInterests = value; }
      if (b.notes !== undefined) { const value = cleanText(b.notes, 5000); if (value === null) throw new Error('TEXT'); data.notes = value; }
      if (b.nextFollowUpAt !== undefined) { const value = b.nextFollowUpAt === null || b.nextFollowUpAt === '' ? null : validDate(b.nextFollowUpAt); if (b.nextFollowUpAt && !value) throw new Error('TIME'); data.nextFollowUpAt = value; }
      return tx.counselingSession.update({ where: { id }, data });
    }, { isolationLevel: 'Serializable' });
    return json({ item });
  } catch (error) { const code = error instanceof Error ? error.message : ''; return code === 'NOT_FOUND' ? fail(404, 'Session not found.') : code === 'CLOSED' ? fail(409, 'Completed or cancelled sessions are preserved as history.') : code === 'REASON' ? fail(400, 'A cancellation reason of at least five characters is required.') : code === 'OUTCOME' ? fail(400, 'A completion outcome is required.') : code === 'FUTURE' ? fail(409, 'A session cannot be completed before its end time.') : ['TIME','METHOD','TEXT'].includes(code) ? fail(400, 'Session details are invalid.') : serverError(); }
}

export async function listCounselorFollowUps(request: Request) {
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  const scope = scopeFor(auth.ctx, FOLLOWUP_VIEW); if (!scope) return fail(403, 'You do not have permission to view follow-ups.');
  const bucket = new URL(request.url).searchParams.get('bucket') ?? 'all'; const now = new Date(); const { start: startToday, end: endToday } = indiaDayBounds(now);
  if (!['all','today','upcoming','overdue','completed'].includes(bucket)) return fail(400, 'Follow-up bucket is invalid.');
  const where: Prisma.CounselorFollowUpWhereInput = { ...(scope === 'OWN' ? { inquiry: { assignedCounselorId: auth.ctx.actorId } } : {}) };
  if (bucket === 'completed') where.status = 'COMPLETED';
  else if (bucket === 'overdue') { where.status = 'PENDING'; where.dueAt = { lt: now }; }
  else if (bucket === 'today') { where.status = 'PENDING'; where.dueAt = { gte: startToday, lt: endToday }; }
  else if (bucket === 'upcoming') { where.status = 'PENDING'; where.dueAt = { gt: endToday }; }
  try {
    const records = await prisma.counselorFollowUp.findMany({ where, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }], take: 300, include: { inquiry: { select: { id: true, reference: true, prospectiveStudentName: true, assignedCounselorId: true } }, history: { orderBy: { createdAt: 'desc' }, take: 20, select: { action: true, reason: true, createdAt: true, actor: { select: { name: true } } } } } });
    return json({ items: records.map((row) => ({ ...row, overdue: isFollowUpOverdue(row.status, row.dueAt, now) })) });
  } catch { return serverError(); }
}

export async function createCounselorFollowUp(request: Request) {
  if (!isSameOrigin(request)) return fail(403, 'Invalid request origin.');
  const auth = await requireActor(); if (!auth.ok) return auth.response;
  const scope = scopeFor(auth.ctx, FOLLOWUP_MANAGE); if (!scope) return fail(403, 'You do not have permission to manage follow-ups.');
  const parsed = await readBody(request, ['inquiryId','dueAt','interactionMethod','purpose','priority','notes','nextFollowUpAt']); if (!parsed.ok) return parsed.response;
  const b = parsed.body; const dueAt = validDate(b.dueAt); const m = method(b.interactionMethod); const purpose = cleanText(b.purpose,500,true); const priority = b.priority ?? 'NORMAL'; const notes = cleanText(b.notes,3000); const nextFollowUpAt = b.nextFollowUpAt ? validDate(b.nextFollowUpAt) : null;
  if (typeof b.inquiryId !== 'string' || !dueAt || !m || !purpose || notes === null || !['LOW','NORMAL','HIGH','URGENT'].includes(String(priority)) || (b.nextFollowUpAt && !nextFollowUpAt)) return fail(400, 'Follow-up details are invalid.');
  try {
    const item = await prisma.$transaction(async (tx) => {
      const inquiry = await currentInquiry(tx,b.inquiryId as string,scope,auth.ctx.actorId);
      if (!inquiry || ['CLOSED','NOT_INTERESTED','ADMITTED'].includes(inquiry.status)) throw new Error('NOT_FOUND');
      await setActor(tx,auth.ctx.actorId);
      return tx.counselorFollowUp.create({ data: { inquiryId: inquiry.id, assignedCounselorId: inquiry.assignedCounselorId!, createdById: auth.ctx.actorId, dueAt, interactionMethod: m, purpose, priority: String(priority), notes, nextFollowUpAt }, include: { inquiry: { select: { reference: true, prospectiveStudentName: true } } } });
    }, { isolationLevel: 'Serializable' });
    return json({ item: { ...item, overdue: isFollowUpOverdue(item.status,item.dueAt) } },201);
  } catch (error) { return error instanceof Error && error.message==='NOT_FOUND' ? fail(404,'Inquiry not found.') : serverError(); }
}

export async function updateCounselorFollowUp(request: Request,id: string) {
  if (!isSameOrigin(request)) return fail(403,'Invalid request origin.');
  const auth=await requireActor(); if(!auth.ok)return auth.response;
  const scope=scopeFor(auth.ctx,FOLLOWUP_MANAGE); if(!scope)return fail(403,'You do not have permission to manage follow-ups.');
  const parsed=await readBody(request,['action','dueAt','interactionMethod','purpose','priority','notes','outcome','nextFollowUpAt','reason']); if(!parsed.ok)return parsed.response;
  const b=parsed.body; if(!['reschedule','complete','cancel'].includes(String(b.action)))return fail(400,'A valid follow-up action is required.');
  try {
    const item=await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT "id" FROM public."CounselorFollowUp" WHERE "id"=${id}::uuid FOR UPDATE`;
      const current=await tx.counselorFollowUp.findUnique({where:{id}}); if(!current)throw new Error('NOT_FOUND');
      const inquiry=await currentInquiry(tx,current.inquiryId,scope,auth.ctx.actorId);if(!inquiry)throw new Error('NOT_FOUND');
      if(current.status!=='PENDING')throw new Error('CLOSED');
      const reason=typeof b.reason==='string'?b.reason.trim():''; await setActor(tx,auth.ctx.actorId,reason);
      if(b.action==='cancel'){if(reason.length<5)throw new Error('REASON');return tx.counselorFollowUp.update({where:{id},data:{status:'CANCELLED',assignedCounselor:{connect:{id:inquiry.assignedCounselorId!}},cancelledAt:new Date(),cancellationReason:reason}});}
      if(b.action==='complete'){const outcome=cleanText(b.outcome,3000,true);if(!outcome)throw new Error('OUTCOME');const nextFollowUpAt=b.nextFollowUpAt?validDate(b.nextFollowUpAt):null;if(b.nextFollowUpAt&&!nextFollowUpAt)throw new Error('TIME');return tx.counselorFollowUp.update({where:{id},data:{status:'COMPLETED',assignedCounselor:{connect:{id:inquiry.assignedCounselorId!}},completedAt:new Date(),outcome,nextFollowUpAt}});}
      const dueAt=validDate(b.dueAt);if(!dueAt)throw new Error('TIME');if(reason.length<5)throw new Error('REASON');
      const data:Prisma.CounselorFollowUpUpdateInput={dueAt,assignedCounselor:{connect:{id:inquiry.assignedCounselorId!}}};
      if(b.interactionMethod!==undefined){const m=method(b.interactionMethod);if(!m)throw new Error('METHOD');data.interactionMethod=m;}
      if(b.purpose!==undefined){const p=cleanText(b.purpose,500,true);if(!p)throw new Error('TEXT');data.purpose=p;}
      if(b.priority!==undefined){if(!['LOW','NORMAL','HIGH','URGENT'].includes(String(b.priority)))throw new Error('TEXT');data.priority=String(b.priority);}
      if(b.notes!==undefined){const n=cleanText(b.notes,3000);if(n===null)throw new Error('TEXT');data.notes=n;}
      return tx.counselorFollowUp.update({where:{id},data});
    },{isolationLevel:'Serializable'});
    return json({item:{...item,overdue:isFollowUpOverdue(item.status,item.dueAt)}});
  }catch(error){const c=error instanceof Error?error.message:'';return c==='NOT_FOUND'?fail(404,'Follow-up not found.'):c==='CLOSED'?fail(409,'Completed or cancelled follow-ups are preserved as history.'):c==='REASON'?fail(400,'A reason of at least five characters is required.'):c==='OUTCOME'?fail(400,'Completion outcome is required.'):['TIME','METHOD','TEXT'].includes(c)?fail(400,'Follow-up details are invalid.'):serverError();}
}

const ADMISSION_SELECT = { id:true, admissionReference:true, inquiryId:true, studentName:true, email:true, phone:true, selectedCourseId:true, proposedBatchId:true, assignedCounselorId:true, createdById:true, status:true, submittedAt:true, reviewReason:true, reviewedById:true, decisionAt:true, cancellationReason:true, conversionStatus:true, convertedAt:true, studentId:true, enrollmentId:true, createdAt:true, updatedAt:true, inquiry:{select:{reference:true,prospectiveStudentName:true,assignedCounselorId:true,status:true}}, selectedCourse:{select:{id:true,code:true,title:true,version:true,status:true}}, proposedBatch:{select:{id:true,code:true,name:true,status:true,courseId:true}}, reviewedBy:{select:{name:true}}, history:{orderBy:{createdAt:'desc' as const},select:{action:true,fromStatus:true,toStatus:true,reason:true,details:true,createdAt:true,actor:{select:{name:true}}}} };

export async function listAdmissions(_request: Request) {
  void _request;
  const auth=await requireActor();if(!auth.ok)return auth.response;const scope=scopeFor(auth.ctx,ADMISSION_VIEW);if(!scope)return fail(403,'You do not have permission to view admissions.');
  try{
    const items=await prisma.admissionApplication.findMany({where:scope==='OWN'?{inquiry:{assignedCounselorId:auth.ctx.actorId}}:{},orderBy:[{updatedAt:'desc'},{id:'desc'}],take:300,select:ADMISSION_SELECT});
    const [courses,batches]=await Promise.all([
      prisma.course.findMany({where:{status:{in:['PUBLISHED','ACTIVE']}},orderBy:{title:'asc'},select:{id:true,code:true,title:true,version:true}}),
      prisma.trainingBatch.findMany({where:{status:{in:['PLANNED','ACTIVE']},course:{status:{in:['PUBLISHED','ACTIVE']}}},orderBy:{startsAt:'asc'},select:{id:true,code:true,name:true,status:true,courseId:true,course:{select:{title:true,code:true}}}}),
    ]);
    return json({items,courses,batches});
  }catch{return serverError();}
}

export async function createAdmission(request:Request){
  if(!isSameOrigin(request))return fail(403,'Invalid request origin.');const auth=await requireActor();if(!auth.ok)return auth.response;const scope=scopeFor(auth.ctx,ADMISSION_MANAGE);if(!scope)return fail(403,'You do not have permission to prepare admissions.');
  const parsed=await readBody(request,['inquiryId','selectedCourseId','proposedBatchId']);if(!parsed.ok)return parsed.response;const b=parsed.body;
  if(typeof b.inquiryId!=='string'||typeof b.selectedCourseId!=='string'||typeof b.proposedBatchId!=='string')return fail(400,'Inquiry, course, and proposed batch are required.');
  try{
    const item=await prisma.$transaction(async tx=>{
      const inquiry=await currentInquiry(tx,b.inquiryId as string,scope,auth.ctx.actorId);if(!inquiry||!['COUNSELED','INTERESTED','ADMISSION_PENDING'].includes(inquiry.status))throw new Error('INQUIRY');
      const batch=await tx.trainingBatch.findFirst({where:{id:b.proposedBatchId as string,courseId:b.selectedCourseId as string,status:{in:['PLANNED','ACTIVE']},course:{status:{in:['PUBLISHED','ACTIVE']}}},select:{id:true}});if(!batch)throw new Error('BATCH');
      await setActor(tx,auth.ctx.actorId);
      const ref=`ADM-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-${randomUUID().replace(/-/g,'').slice(0,12).toUpperCase()}`;
      return tx.admissionApplication.create({data:{admissionReference:ref,inquiryId:inquiry.id,studentName:inquiry.prospectiveStudentName,email:inquiry.email,phone:inquiry.mobileNumber,selectedCourseId:b.selectedCourseId as string,proposedBatchId:b.proposedBatchId as string,assignedCounselorId:inquiry.assignedCounselorId!,createdById:auth.ctx.actorId},select:ADMISSION_SELECT});
    },{isolationLevel:'Serializable'});
    return json({item},201);
  }catch(error){const c=error instanceof Error?error.message:'';return c==='INQUIRY'?fail(404,'Inquiry is unavailable for admission preparation.') : c==='BATCH'?fail(422,'Select a published course and a planned or active batch for that course.') : serverError();}
}

export async function updateAdmission(request:Request,id:string){
  if(!isSameOrigin(request))return fail(403,'Invalid request origin.');const auth=await requireActor();if(!auth.ok)return auth.response;
  const parsed=await readBody(request,['action','reason','selectedCourseId','proposedBatchId','studentName','email','phone']);if(!parsed.ok)return parsed.response;const b=parsed.body;const action=b.action;
  if(!['submit','start-review','approve','reject','cancel','resubmit','edit-draft'].includes(String(action)))return fail(400,'A valid admission action is required.');
  const permission=action==='approve'||action==='reject'||action==='start-review'?ADMISSION_REVIEW:ADMISSION_MANAGE;const scope=scopeFor(auth.ctx,permission);if(!scope)return fail(403,'You do not have permission to perform this admission action.');
  try{
    const item=await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT "id" FROM public."AdmissionApplication" WHERE "id"=${id}::uuid FOR UPDATE`;
      const current=await tx.admissionApplication.findUnique({where:{id}});if(!current)throw new Error('NOT_FOUND');
      const inquiry=await currentInquiry(tx,current.inquiryId,scope,auth.ctx.actorId);if(!inquiry)throw new Error('NOT_FOUND');
      const reason=typeof b.reason==='string'?b.reason.trim():'';
      await setActor(tx,auth.ctx.actorId,reason);
      if(current.assignedCounselorId!==inquiry.assignedCounselorId){
        if(!auth.ctx.isFounder&&!['DRAFT','REJECTED'].includes(current.status))throw new Error('ASSIGNMENT_CHANGED');
        await tx.admissionApplication.update({where:{id},data:{assignedCounselorId:inquiry.assignedCounselorId!}});
      }
      const transition=validateAdmissionAction({state:current.status as never,action:action as never,founder:auth.ctx.isFounder,actorId:auth.ctx.actorId,createdById:current.createdById,assignedCounselorId:current.assignedCounselorId,converted:current.conversionStatus==='COMPLETED',reason});
      if(!transition.ok)throw new Error(transition.error);
      const now=new Date();
      if(action==='edit-draft'){
        const studentName=cleanText(b.studentName,200,true);const email=cleanText(b.email,254,true);const phone=cleanText(b.phone,40,true);
        if(!studentName||!email||!phone||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||normalizeIdentityPhone(phone)!.length<8||normalizeIdentityPhone(phone)!.length>15)throw new Error('IDENTITY');
        const courseId=typeof b.selectedCourseId==='string'?b.selectedCourseId:current.selectedCourseId;const batchId=typeof b.proposedBatchId==='string'?b.proposedBatchId:current.proposedBatchId;
        const batch=await tx.trainingBatch.findFirst({where:{id:batchId,courseId,status:{in:['PLANNED','ACTIVE']},course:{status:{in:['PUBLISHED','ACTIVE']}}},select:{id:true}});if(!batch)throw new Error('BATCH');
        return tx.admissionApplication.update({where:{id},data:{studentName,email:normalizeIdentityEmail(email)!,phone,selectedCourseId:courseId,proposedBatchId:batchId},select:ADMISSION_SELECT});
      }
      if(action==='submit'||action==='resubmit'){
        if(action==='resubmit'){
          const courseId=typeof b.selectedCourseId==='string'?b.selectedCourseId:current.selectedCourseId;const batchId=typeof b.proposedBatchId==='string'?b.proposedBatchId:current.proposedBatchId;
          const batch=await tx.trainingBatch.findFirst({where:{id:batchId,courseId,status:{in:['PLANNED','ACTIVE']},course:{status:{in:['PUBLISHED','ACTIVE']}}},select:{id:true}});if(!batch)throw new Error('BATCH');
          await tx.admissionApplication.update({where:{id},data:{status:'SUBMITTED',submittedAt:now,selectedCourseId:courseId,proposedBatchId:batchId,assignedCounselorId:inquiry.assignedCounselorId!,reviewReason:null,reviewedById:null,decisionAt:null}});
          if(inquiry.status!=='ADMISSION_PENDING')await tx.studentInquiry.update({where:{id:inquiry.id},data:{status:'ADMISSION_PENDING'}});
          return tx.admissionApplication.findUniqueOrThrow({where:{id},select:ADMISSION_SELECT});
        }
        const updated=await tx.admissionApplication.update({where:{id},data:{status:'SUBMITTED',submittedAt:now}});
        if(inquiry.status!=='ADMISSION_PENDING')await tx.studentInquiry.update({where:{id:inquiry.id},data:{status:'ADMISSION_PENDING'}});
        return tx.admissionApplication.findUniqueOrThrow({where:{id:updated.id},select:ADMISSION_SELECT});
      }
      if(action==='start-review')return tx.admissionApplication.update({where:{id},data:{status:'UNDER_REVIEW'},select:ADMISSION_SELECT});
      if(action==='approve'||action==='reject')return tx.admissionApplication.update({where:{id},data:{status:transition.next,reviewReason:reason,reviewedById:auth.ctx.actorId,decisionAt:now},select:ADMISSION_SELECT});
      return tx.admissionApplication.update({where:{id},data:{status:'CANCELLED',cancelledAt:now,cancellationReason:reason,decisionAt:null,reviewedById:null},select:ADMISSION_SELECT});
    },{isolationLevel:'Serializable'});
    return json({item});
  }catch(error){const c=error instanceof Error?error.message:'';if(c==='NOT_FOUND')return fail(404,'Admission not found.');if(c==='ASSIGNMENT_CHANGED')return fail(409,'The inquiry assignment changed; Founder review is required before this admission can continue.');if(c==='INVALID_TRANSITION')return fail(409,'That admission transition is not allowed.');if(c==='FOUNDER_REQUIRED')return fail(403,'Founder review authority is required.');if(c==='SELF_REVIEW')return fail(403,'The admission creator and assigned Counselor cannot approve or reject it.');if(c==='REASON_REQUIRED')return fail(400,'A reason of at least five characters is required.');if(c==='ALREADY_CONVERTED')return fail(409,'A converted admission cannot be cancelled.');if(c==='IDENTITY')return fail(400,'Applicant name, email, and phone are invalid.');if(c==='BATCH')return fail(422,'Select a published course and a planned or active batch for that course.');return serverError();}
}

export async function convertAdmission(request:Request,id:string){
  if(!isSameOrigin(request))return fail(403,'Invalid request origin.');const auth=await requireActor();if(!auth.ok)return auth.response;
  if(!auth.ctx.isFounder||!scopeFor(auth.ctx,ADMISSION_CONVERT))return fail(403,'Founder enrollment-conversion authority is required.');
  for(let attempt=0;attempt<3;attempt++){
    try{
      const item=await prisma.$transaction(async tx=>{
        await performAdmissionConversion(tx,id,auth.ctx.actorId);
        return tx.admissionApplication.findUniqueOrThrow({where:{id},select:ADMISSION_SELECT});
      },{isolationLevel:'Serializable'});
      return json({item});
    }catch(error){const e=error as {code?:string};const c=error instanceof Error?error.message:'';if(e.code==='P2034'&&attempt<2)continue;if(c==='NOT_FOUND')return fail(404,'Admission not found.');if(c==='NOT_ASSIGNED')return fail(409,'The inquiry needs a current Counselor assignment before conversion.');if(c==='NOT_APPROVED')return fail(409,'Only an approved admission can be converted.');if(c==='INQUIRY_STATE')return fail(409,'The inquiry must be in Admission Pending before enrollment conversion.');if(c==='ACADEMIC')return fail(422,'The selected course and proposed batch are no longer eligible.');if(c==='IDENTITY')return fail(422,'Admission identity details are incomplete.');if(c==='AMBIGUOUS')return fail(409,'Student identity matches are ambiguous; resolve the existing record before conversion.');if(c==='INACTIVE_STUDENT')return fail(409,'The matched Student record is inactive.');if(c==='DUPLICATE_ENROLLMENT')return fail(409,'The Student is already enrolled in this batch.');if(e.code==='P2002')return fail(409,'A concurrent conversion or duplicate enrollment was detected; reload the admission.');return serverError();}
  }
  return fail(409,'Concurrent enrollment conversion could not be serialized; retry the approved admission.');
}

export async function founderCounselorOversight(_request:Request){
  void _request;
  const auth=await requireActor();if(!auth.ok)return auth.response;if(!auth.ctx.isFounder||!scopeFor(auth.ctx,'counselor.oversight.view'))return fail(403,'Founder Counselor oversight permission is required.');
  try{
    const [inquiries,sessions,sessionCount,followUps,followUpCount,admissions,counselors]=await Promise.all([
      prisma.studentInquiry.findMany({where:{archivedAt:null},orderBy:{updatedAt:'desc'},take:300,select:{id:true,reference:true,prospectiveStudentName:true,email:true,mobileNumber:true,status:true,assignedCounselorId:true,updatedAt:true,assignedCounselor:{select:{name:true,employeeId:true}}}}),
      prisma.counselingSession.findMany({where:{inquiry:{archivedAt:null}},orderBy:{startsAt:'desc'},take:100,select:{id:true,startsAt:true,status:true,inquiry:{select:{reference:true,prospectiveStudentName:true}},responsibleCounselor:{select:{name:true}}}}),
      prisma.counselingSession.count({where:{inquiry:{archivedAt:null}}}),
      prisma.counselorFollowUp.findMany({where:{inquiry:{archivedAt:null}},orderBy:{dueAt:'asc'},take:100,select:{id:true,dueAt:true,status:true,purpose:true,inquiry:{select:{reference:true,prospectiveStudentName:true}},assignedCounselor:{select:{name:true}}}}),
      prisma.counselorFollowUp.count({where:{status:'PENDING',inquiry:{archivedAt:null}}}),
      prisma.admissionApplication.findMany({orderBy:{updatedAt:'desc'},take:300,select:ADMISSION_SELECT}),
      prisma.employee.findMany({where:{status:'ACTIVE',isDemo:false,identityVerifiedAt:{not:null},roleAssignments:{some:{activeSlot:true,revokedAt:null,role:{code:'COUNSELOR',isActive:true}}}},orderBy:{name:'asc'},select:{id:true,employeeId:true,name:true}}),
    ]);
    return json({inquiries,sessions,sessionCount,followUps,followUpCount,admissions,counselors});
  }catch{return serverError();}
}
import { randomUUID } from 'node:crypto';
