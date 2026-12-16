import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { normalizeIdentityEmail, normalizeIdentityName, normalizeIdentityPhone } from './counselor-batch2-domain';

export type AdmissionConversionResult = { admissionId:string; admissionReference:string; inquiryId:string; studentId:string; enrollmentId:string; alreadyConverted:boolean };

/** Runs only inside a caller-owned SERIALIZABLE transaction after Founder authorization. */
export async function performAdmissionConversion(tx:Prisma.TransactionClient,id:string,actorId:string):Promise<AdmissionConversionResult>{
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id},0))::text`;
  await tx.$queryRaw`SELECT "id" FROM public."AdmissionApplication" WHERE "id"=${id}::uuid FOR UPDATE`;
  const admission=await tx.admissionApplication.findUnique({where:{id},include:{inquiry:true,proposedBatch:{include:{course:true}}}});
  if(!admission||admission.inquiry.archivedAt)throw new Error('NOT_FOUND');
  if(admission.conversionStatus==='COMPLETED'&&admission.studentId&&admission.enrollmentId)return{admissionId:id,admissionReference:admission.admissionReference,inquiryId:admission.inquiryId,studentId:admission.studentId,enrollmentId:admission.enrollmentId,alreadyConverted:true};
  if(!admission.inquiry.assignedCounselorId)throw new Error('NOT_ASSIGNED');
  if(admission.status!=='APPROVED'||!admission.reviewedById)throw new Error('NOT_APPROVED');
  if(admission.inquiry.status!=='ADMISSION_PENDING')throw new Error('INQUIRY_STATE');
  if(admission.proposedBatch.courseId!==admission.selectedCourseId||!['PLANNED','ACTIVE'].includes(admission.proposedBatch.status)||!['PUBLISHED','ACTIVE'].includes(admission.proposedBatch.course.status))throw new Error('ACADEMIC');
  if(admission.assignedCounselorId!==admission.inquiry.assignedCounselorId){
    await tx.$queryRaw`SELECT set_config('awfishub.counselor_actor_id',${actorId},true),set_config('awfishub.counselor_reason','Updated to the current inquiry assignment before academic conversion.',true)`;
    await tx.admissionApplication.update({where:{id},data:{assignedCounselorId:admission.inquiry.assignedCounselorId}});
  }
  const email=normalizeIdentityEmail(admission.email);const phone=normalizeIdentityPhone(admission.phone);if(!email||!phone)throw new Error('IDENTITY');
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${email}|${phone}`},0))::text`;
  const candidates=await tx.$queryRaw<{id:string;fullName:string;email:string|null;phone:string|null;status:string}[]>`
    SELECT "id"::text AS id,"fullName",email,phone,status FROM public."Student"
    WHERE lower(coalesce(email,''))=${email} OR regexp_replace(coalesce(phone,''),'[^0-9]','','g')=${phone}
    FOR UPDATE`;
  if(candidates.length>1)throw new Error('AMBIGUOUS');
  let studentId:string;
  if(candidates.length===1){
    const candidate=candidates[0];
    if(normalizeIdentityName(candidate.fullName)!==normalizeIdentityName(admission.studentName)||normalizeIdentityEmail(candidate.email)!==email||normalizeIdentityPhone(candidate.phone)!==phone)throw new Error('AMBIGUOUS');
    if(candidate.status!=='ACTIVE')throw new Error('INACTIVE_STUDENT');
    studentId=candidate.id;
  }else{
    const student=await tx.student.create({data:{studentCode:`STU-${randomUUID().replace(/-/g,'').slice(0,16).toUpperCase()}`,fullName:admission.studentName,email,phone,status:'ACTIVE'},select:{id:true}});studentId=student.id;
  }
  const existingEnrollment=await tx.batchEnrollment.findUnique({where:{batchId_studentId:{batchId:admission.proposedBatchId,studentId}},select:{id:true}});
  if(existingEnrollment)throw new Error('DUPLICATE_ENROLLMENT');
  await tx.$queryRaw`SELECT set_config('awfishub.counselor_actor_id', ${actorId}, true), set_config('awfishub.counselor_reason', 'Approved Counselor admission converted to academic enrollment.', true)`;
  const enrollment=await tx.batchEnrollment.create({data:{batchId:admission.proposedBatchId,studentId,createdById:actorId},select:{id:true}});
  await tx.$queryRaw`SELECT set_config('awfishub.counselor_admission_conversion_id', ${id}, true)`;
  await tx.admissionApplication.update({where:{id},data:{conversionStatus:'COMPLETED',studentId,enrollmentId:enrollment.id,convertedAt:new Date()}});
  await tx.studentInquiry.update({where:{id:admission.inquiryId},data:{status:'ADMITTED'}});
  await tx.auditLog.create({data:{userId:actorId,action:'COUNSELOR_ADMISSION_ENROLLMENT_CONVERSION',entity:'AdmissionApplication',entityId:id,details:JSON.stringify({admissionReference:admission.admissionReference,studentId,enrollmentId:enrollment.id,batchId:admission.proposedBatchId})}});
  return{admissionId:id,admissionReference:admission.admissionReference,inquiryId:admission.inquiryId,studentId,enrollmentId:enrollment.id,alreadyConverted:false};
}
