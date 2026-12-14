import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assignedBatchIds, assertAcademicBatch } from '@/lib/academic-authz';
import { isSameOriginRequest } from '@/lib/request-security';
import { readBody } from '@/lib/ops/core';

const fail=(status:number,error:string)=>NextResponse.json({error},{status,headers:{'Cache-Control':'private,no-store'}});
export async function GET(request:Request){
 const auth=await requireActor(); if(!auth.ok)return auth.response;
 const scope=academicScope(auth.ctx,'academic.progress.view'); if(!scope)return fail(403,'You cannot view course progress.');
 const requested=new URL(request.url).searchParams.get('batchId');
 try { const ids=scope==='ORG'?(requested?[requested]:(await prisma.trainingBatch.findMany({where:{status:{not:'CANCELLED'}},select:{id:true}})).map(x=>x.id)):await assignedBatchIds(prisma,auth.ctx.actorId);
 const batches=await prisma.trainingBatch.findMany({where:{id:{in:ids},...(requested?{id:requested}:{})},select:{id:true,code:true,name:true,status:true,course:{select:{id:true,title:true,modules:{where:{status:'ACTIVE'},orderBy:{sortOrder:'asc'},select:{id:true,code:true,title:true,topics:{where:{status:'ACTIVE'},orderBy:{sortOrder:'asc'},select:{id:true,code:true,title:true}}}}}},enrollments:{where:{status:'ENROLLED'},select:{id:true,student:{select:{studentCode:true,fullName:true}},progress:{select:{id:true,topicId:true,status:true,progressPercent:true,remarks:true,updatedAt:true,updatedBy:{select:{name:true}}}}}}}});
 return NextResponse.json({items:batches},{headers:{'Cache-Control':'private,no-store',Vary:'Cookie'}});
 }catch{return fail(503,'Progress data is temporarily unavailable.');}
}
export async function POST(request:Request){
 if(!isSameOriginRequest(request))return fail(403,'Invalid request origin.'); const auth=await requireActor(); if(!auth.ok)return auth.response;if(auth.ctx.isFounder)return fail(403,'Founder progress changes must use the reasoned correction workflow.');
 if(!academicScope(auth.ctx,'academic.progress.update'))return fail(403,'You cannot update course progress.');
 const parsed=await readBody(request,['enrollmentId','topicId','status','progressPercent','remarks']);if(!parsed.ok)return parsed.response;
 const {enrollmentId,topicId,status,progressPercent,remarks}=parsed.body;
 if(typeof enrollmentId!=='string'||typeof topicId!=='string'||!['NOT_STARTED','IN_PROGRESS','COMPLETED'].includes(String(status))||!Number.isInteger(progressPercent)||Number(progressPercent)<0||Number(progressPercent)>100||typeof remarks!=='undefined'&&typeof remarks!=='string')return fail(400,'Progress update is invalid.');
 if((status==='NOT_STARTED'&&progressPercent!==0)||(status==='IN_PROGRESS'&&(Number(progressPercent)<1||Number(progressPercent)>99))||(status==='COMPLETED'&&progressPercent!==100))return fail(400,'Progress status and percentage do not match.');
 try {const item=await prisma.$transaction(async tx=>{const enrollment=await tx.batchEnrollment.findUnique({where:{id:enrollmentId},select:{id:true,batchId:true,status:true,batch:{select:{courseId:true}}}});if(!enrollment||enrollment.status!=='ENROLLED'||!await assertAcademicBatch(tx,auth.ctx,'academic.progress.update',enrollment.batchId,true))throw new Error('DENIED');const topic=await tx.courseTopic.findFirst({where:{id:topicId,module:{courseId:enrollment.batch.courseId,status:'ACTIVE'},status:'ACTIVE'},select:{id:true}});if(!topic)throw new Error('TOPIC');const before=await tx.courseProgress.findUnique({where:{enrollmentId_topicId:{enrollmentId,topicId}},select:{id:true,status:true,progressPercent:true,remarks:true}});const row=await tx.courseProgress.upsert({where:{enrollmentId_topicId:{enrollmentId,topicId}},create:{enrollmentId,topicId,status:String(status),progressPercent:Number(progressPercent),remarks:typeof remarks==='string'?remarks:null,updatedById:auth.ctx.actorId},update:{status:String(status),progressPercent:Number(progressPercent),remarks:typeof remarks==='string'?remarks:null,updatedById:auth.ctx.actorId}});await tx.auditLog.create({data:{userId:auth.ctx.actorId,action:'ACADEMIC_PROGRESS_UPDATE',entity:'CourseProgress',entityId:row.id,details:JSON.stringify({enrollmentId,topicId,before,after:{status:row.status,progressPercent:row.progressPercent,remarks:row.remarks}})}});return row;},{isolationLevel:'Serializable'});return NextResponse.json({item},{status:200,headers:{'Cache-Control':'private,no-store'}});}catch(e){const code=e instanceof Error?e.message:'';return fail(code==='DENIED'?404:code==='TOPIC'?422:409,code==='DENIED'?'Not found.':code==='TOPIC'?'Topic does not belong to this enrollment course.':'Progress update could not be saved.');}
}
