import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { academicScope, assertAcademicBatch } from '@/lib/academic-authz';
import { postGradeResults } from '@/lib/academic-results-api';

const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'private,no-store' } });
export async function GET(_r:Request,{params}:{params:{id:string}}){const a=await requireActor();if(!a.ok)return a.response;if(!academicScope(a.ctx,'academic.results.view'))return fail(403,'You cannot view assessment results.');try{const assessment=await prisma.assessment.findUnique({where:{id:params.id},select:{id:true,batchId:true,status:true,results:{select:{id:true,enrollmentId:true,marksObtained:true,feedback:true,status:true,releasedAt:true,enrollment:{select:{id:true,student:{select:{studentCode:true,fullName:true}}}}}},batch:{select:{enrollments:{where:{status:'ENROLLED'},select:{id:true,student:{select:{studentCode:true,fullName:true}}}}}}}});if(!assessment||!await assertAcademicBatch(prisma,a.ctx,'academic.results.view',assessment.batchId))return fail(404,'Not found.');const byEnrollment=new Map(assessment.results.map(r=>[r.enrollmentId,r]));const items=assessment.batch.enrollments.map(enrollment=>{const result=byEnrollment.get(enrollment.id);return result?({...result,marksObtained:result.releasedAt||a.ctx.isFounder?result.marksObtained:null,feedback:result.releasedAt||a.ctx.isFounder?result.feedback:null}):({id:null,enrollmentId:enrollment.id,marksObtained:null,feedback:null,status:'PENDING_REVIEW',releasedAt:null,enrollment:{id:enrollment.id,student:enrollment.student}})});return NextResponse.json({items},{headers:{'Cache-Control':'private,no-store'}});}catch{return fail(503,'Result data is temporarily unavailable.');}}
export async function POST(request: Request, context: { params: { id: string } }) {
  return postGradeResults(request, context);
}