import type { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import type { ActorContext } from '../authz-core';
import { holdsAtOrg } from '../authz-core';
import { audit, canSee, clientIp, fail, failure, gate, invalid, isUuid, json, lockRow, OpsError, readBody, text, timestamp, type Errors, type OpsDb, type OpsTx } from './core';
import type { SalesDeps } from './sales';

const VIEW='sales.view', MANAGE='sales.manage', CLOSE=MANAGE, QUOTE=MANAGE, APPROVE=MANAGE, HANDOVER=MANAGE;
const CURRENCIES=['INR','USD','EUR','GBP','AED','SGD'] as const;
const MAX='999999999999999.9999';

async function leadScope(db:OpsDb|OpsTx,ctx:ActorContext,id:string,permission=VIEW) {
  const lead=await db.salesLead.findUnique({where:{id},select:{id:true,assignedToId:true,currentStage:true,currency:true,salesAccountId:true,salesContactId:true,clientName:true,contactPerson:true,email:true,phone:true,pillar:true}});
  if(!lead || (lead.assignedToId ? !canSee(ctx,permission,[lead.assignedToId]) : !holdsAtOrg(ctx,permission))) throw new OpsError(404,'Not found.');
  return lead;
}
function manager(ctx:ActorContext,permission:string) { if(!holdsAtOrg(ctx,permission)) throw new OpsError(403,'This action requires organization-wide Sales authority.'); }
function decimal(errors:Errors,body:Record<string,unknown>,key:string,required=false) {
  const v=body[key]; if(v===undefined){if(required)errors[key]='Required.';return undefined;}
  if(typeof v!=='string'||! /^(0|[1-9]\d{0,14})(\.\d{1,4})?$/.test(v)){errors[key]='Use a non-negative decimal with up to four fractional digits.';return undefined;}
  try { if(new Prisma.Decimal(v).greaterThan(MAX)) throw new Error(); return new Prisma.Decimal(v); } catch { errors[key]='Amount exceeds supported precision.';return undefined; }
}
function currency(body:Record<string,unknown>,errors:Errors,key='currency',required=true) {
  const v=body[key]; if(v===undefined&&!required)return undefined;
  if(typeof v!=='string'||!(CURRENCIES as readonly string[]).includes(v)){errors[key]='Choose an explicit supported currency.';return undefined;} return v;
}
export type SalesQuoteLineInput={position:number;description:string;quantity:Prisma.Decimal;unitPrice:Prisma.Decimal;discountAmount:Prisma.Decimal;taxAmount:Prisma.Decimal;lineTotal:Prisma.Decimal};
export function quoteLines(raw:unknown,errors:Errors):SalesQuoteLineInput[] {
  if(!Array.isArray(raw)||raw.length<1||raw.length>100){errors.lines='Provide 1–100 quotation lines.';return [];}
  const rows:SalesQuoteLineInput[]=[];
  raw.forEach((entry,i)=>{
    if(!entry||typeof entry!=='object'||Array.isArray(entry)){errors[`lines.${i}`]='Invalid line.';return;}
    const b=entry as Record<string,unknown>, e:Errors={};
    const description=text(e,b,'description',{max:500,required:true,min:1});
    const quantity=decimal(e,b,'quantity',true),unitPrice=decimal(e,b,'unitPrice',true),discountAmount=decimal(e,b,'discountAmount')??new Prisma.Decimal(0),taxAmount=decimal(e,b,'taxAmount')??new Prisma.Decimal(0);
    if(quantity?.isZero())e.quantity='Quantity must be greater than zero.';
    if(quantity&&unitPrice&&discountAmount.greaterThan(quantity.mul(unitPrice)))e.discountAmount='Discount cannot exceed the line subtotal.';
    if(Object.keys(e).length){errors[`lines.${i}`]=Object.values(e).join(' ');return;}
    const extended=quantity!.mul(unitPrice!).toDecimalPlaces(4);const lineTotal=extended.minus(discountAmount).plus(taxAmount).toDecimalPlaces(4);
    if(extended.greaterThan(MAX)||lineTotal.greaterThan(MAX)){errors[`lines.${i}`]='Extended line amount exceeds supported currency precision.';return;}
    rows.push({position:i+1,description:description!,quantity:quantity!,unitPrice:unitPrice!,discountAmount,taxAmount,lineTotal});
  }); return rows;
}
export function calculateQuoteTotals(lines:SalesQuoteLineInput[]) { return lines.reduce((a,l)=>({subtotal:a.subtotal.add(l.quantity.mul(l.unitPrice).toDecimalPlaces(4)),discount:a.discount.add(l.discountAmount),tax:a.tax.add(l.taxAmount),total:a.total.add(l.lineTotal)}),{subtotal:new Prisma.Decimal(0),discount:new Prisma.Decimal(0),tax:new Prisma.Decimal(0),total:new Prisma.Decimal(0)}); }
async function scopedActivity(db:OpsDb|OpsTx,ctx:ActorContext,id:string) {
  const f=await db.salesFollowup.findUnique({where:{id},select:{id:true,leadId:true,conductedById:true,status:true,lead:{select:{assignedToId:true}}}});
  if(!f||!(f.lead.assignedToId?canSee(ctx,MANAGE,[f.lead.assignedToId]):holdsAtOrg(ctx,MANAGE))) throw new OpsError(404,'Not found.'); return f;
}
async function refreshLeadActivitySummary(tx:OpsTx,leadId:string,fallback:Date|null,lastInteraction?:Date){
  const upcoming=await tx.salesFollowup.findFirst({where:{leadId,status:'SCHEDULED',scheduledAt:{not:null}},select:{scheduledAt:true},orderBy:{scheduledAt:'asc'}});
  await tx.salesLead.update({where:{id:leadId},data:{nextFollowupDate:upcoming?.scheduledAt??fallback,...(lastInteraction?{lastInteractionDate:lastInteraction}:{})}});
}

export async function handleSalesActivities(request:Request,deps:SalesDeps):Promise<NextResponse>{
  const url=new URL(request.url);
  if(request.method==='GET'){
    const auth=await gate(request,deps,VIEW,false); if(!auth.ok)return auth.response;
    const due=url.searchParams.get('due'); if(due&& !['all','due','overdue','upcoming'].includes(due))return invalid({due:'Invalid due filter.'});
    const where:Prisma.SalesFollowupWhereInput={lead:{is:holdsAtOrg(auth.ctx,VIEW)?{}:{assignedToId:auth.ctx.actorId}}};
    if(due&&due!=='all'){where.status='SCHEDULED';where.scheduledAt=due==='overdue'?{lt:new Date()} : due==='due'?{lte:new Date()}:{gte:new Date()};}
    try{const rows=await deps.db.salesFollowup.findMany({where,include:{lead:{select:{id:true,clientName:true,assignedToId:true,salesAccount:{select:{name:true}}}},conductedBy:{select:{id:true,name:true}},events:{orderBy:{createdAt:'asc'}}},orderBy:[{scheduledAt:'asc'},{followupDate:'desc'}],take:100});return json({activities:rows});}catch(e){return failure(e);}
  }
  const auth=await gate(request,deps,MANAGE,true);if(!auth.ok)return auth.response;
  const parsed=await readBody(request,['leadId','interactionType','summary','outcome','scheduledAt','followupDate','nextFollowupDate','outcomeDetails']);if(!parsed.ok)return parsed.response;
  const b=parsed.body,e:Errors={}; const leadId=typeof b.leadId==='string'&&isUuid(b.leadId)?b.leadId:undefined;if(!leadId)e.leadId='A lead UUID is required.';
  const type=typeof b.interactionType==='string'&&['CALL','EMAIL','IN_PERSON','ONLINE_MEETING'].includes(b.interactionType)?b.interactionType:undefined;if(!type)e.interactionType='Choose call, email, in-person, or online meeting.';
  const summary=text(e,b,'summary',{max:5000,required:true,min:1});const scheduled=timestamp(e,b,'scheduledAt');
  const outcome=b.outcome===undefined?'SCHEDULED':b.outcome;if(typeof outcome!=='string'||!['SCHEDULED','POSITIVE','NEUTRAL','RESCHEDULED','CONVERTED','DROPPED'].includes(outcome))e.outcome='Invalid outcome.';
  const when=timestamp(e,b,'followupDate');const next=timestamp(e,b,'nextFollowupDate');const details=text(e,b,'outcomeDetails',{max:5000});
  if(type==='ONLINE_MEETING'&&!scheduled)e.scheduledAt='Scheduled meeting requires a start time.';
  if(Object.keys(e).length)return invalid(e);
  try{const row=await deps.db.$transaction(async(tx)=>{const lead=await leadScope(tx,auth.ctx,leadId!,MANAGE);if(['CONVERTED','LOST'].includes(lead.currentStage))throw new OpsError(409,'Closed leads cannot receive activities.');
    const status=scheduled?'SCHEDULED':'COMPLETED';const f=await tx.salesFollowup.create({data:{leadId:leadId!,conductedById:auth.ctx.actorId,interactionType:type!,summary:summary!,outcome:outcome as string,followupDate:when??new Date(),scheduledAt:scheduled??null,nextFollowupDate:next??null,outcomeDetails:details??null,status,completedAt:status==='COMPLETED'?when??new Date():null},include:{lead:{select:{id:true,clientName:true}},events:true}});
    await tx.salesFollowupEvent.create({data:{followupId:f.id,actorId:auth.ctx.actorId,eventType:status,details:{scheduledAt:scheduled?.toISOString()??null}}});await refreshLeadActivitySummary(tx,leadId!,next??scheduled??null,status==='COMPLETED'?when??new Date():undefined);
    await audit(tx,auth.ctx.actorId,'SALES_ACTIVITY_CREATE','SalesLead',leadId!,{activityId:f.id,status,interactionType:type},clientIp(request));return f;});return json(row,201);}catch(err){return failure(err);}
}
export async function handleUpdateSalesActivity(request:Request,id:string,deps:SalesDeps){
  const auth=await gate(request,deps,MANAGE,true);if(!auth.ok)return auth.response;if(!isUuid(id))return fail(404,'Not found.');
  const parsed=await readBody(request,['action','scheduledAt','summary','outcome','outcomeDetails','nextFollowupDate']);if(!parsed.ok)return parsed.response;
  const b=parsed.body,e:Errors={};const action=b.action;if(typeof action!=='string'||!['complete','cancel','reschedule','update'].includes(action))e.action='Choose complete, cancel, reschedule, or update.';
  const at=timestamp(e,b,'scheduledAt');const summary=text(e,b,'summary',{max:5000});const outcome=text(e,b,'outcome',{max:40});const details=text(e,b,'outcomeDetails',{max:5000});const next=timestamp(e,b,'nextFollowupDate');if(b.summary===null)e.summary='Summary cannot be null.';if(b.outcome===null)e.outcome='Outcome cannot be null.';
  if(outcome!==undefined&&outcome!==null&&!['POSITIVE','NEUTRAL','RESCHEDULED','CONVERTED','DROPPED'].includes(outcome))e.outcome='Choose a supported meeting outcome.';if(action==='reschedule'&&!at)e.scheduledAt='A new meeting time is required.';if(Object.keys(e).length)return invalid(e);
  try{const row=await deps.db.$transaction(async(tx)=>{const f=await scopedActivity(tx,auth.ctx,id);if(f.status!=='SCHEDULED')throw new OpsError(409,'Only scheduled activities can be changed.');const data:Prisma.SalesFollowupUpdateInput={};const eventType=action==='complete'?'COMPLETED':action==='cancel'?'CANCELLED':action==='reschedule'?'RESCHEDULED':'UPDATED';if(action==='complete'){data.status='COMPLETED';data.completedAt=new Date();if(outcome)data.outcome=outcome;if(details!==undefined)data.outcomeDetails=details;}if(action==='cancel'){data.status='CANCELLED';data.cancelledAt=new Date();}if(action==='reschedule'){data.scheduledAt=at;data.outcome='RESCHEDULED';}if(summary!==undefined&&summary!==null)data.summary=summary;if(next!==undefined)data.nextFollowupDate=next;
    const updated=await tx.salesFollowup.update({where:{id},data});await tx.salesFollowupEvent.create({data:{followupId:id,actorId:auth.ctx.actorId,eventType,details:{beforeStatus:f.status,scheduledAt:at?.toISOString()??null}}});await refreshLeadActivitySummary(tx,f.leadId,next??null,action==='complete'?new Date():undefined);await audit(tx,auth.ctx.actorId,`SALES_ACTIVITY_${eventType}`,'SalesLead',f.leadId,{activityId:id},clientIp(request));return updated;});return json(row);}catch(err){return failure(err);}
}

export async function handleSalesProposal(request:Request,leadId:string,deps:SalesDeps){
  if(!isUuid(leadId))return fail(404,'Not found.');const auth=await gate(request,deps,request.method==='GET'?VIEW:QUOTE,request.method!=='GET');if(!auth.ok)return auth.response;
  if(request.method==='GET'){try{await leadScope(deps.db,auth.ctx,leadId);const proposal=await deps.db.salesProposal.findUnique({where:{leadId},include:{versions:{orderBy:{version:'desc'},include:{lines:{orderBy:{position:'asc'}}}}}});return json({proposal});}catch(e){return failure(e);}}
  const body=await readBody(request,['action','currency','validUntil','terms','lines','pricingException','reason','versionId']);if(!body.ok)return body.response;const b=body.body,e:Errors={};const action=b.action??'create';if(typeof action!=='string'||!['create','revise','submit_review','authorize','send','accept','reject','expire'].includes(action))e.action='Invalid quotation action.';
  const currencyValue=currency(b,e,'currency',action==='create'||action==='revise');const validUntil=b.validUntil===undefined?undefined:(typeof b.validUntil==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(b.validUntil)&&!Number.isNaN(Date.parse(`${b.validUntil}T00:00:00Z`))?new Date(`${b.validUntil}T00:00:00Z`):undefined);if(b.validUntil!==undefined&&!validUntil)e.validUntil='Use a calendar date.';
  const terms=text(e,b,'terms',{max:5000});const lines=['create','revise'].includes(String(action))?quoteLines(b.lines,e):[];const pricingException=b.pricingException===undefined?false:b.pricingException;if(typeof pricingException!=='boolean')e.pricingException='Must be true or false.';const reason=text(e,b,'reason',{max:1000});
  if(['authorize','reject','expire'].includes(String(action))&&!reason)e.reason='A reason is required.';if(Object.keys(e).length)return invalid(e);
  try{const result=await deps.db.$transaction(async(tx)=>{const lead=await leadScope(tx,auth.ctx,leadId,QUOTE);
    if(['CONVERTED','LOST'].includes(lead.currentStage))throw new OpsError(409,'Closed opportunities must be reopened by a Sales Director or Founder before quotation changes.');
    let proposal=await tx.salesProposal.findUnique({where:{leadId}});
    if(action==='create'){if(proposal)throw new OpsError(409,'A proposal already exists; create a revision.');proposal=await tx.salesProposal.create({data:{leadId,createdById:auth.ctx.actorId}});}
    if(!proposal)throw new OpsError(404,'Proposal not found.');
    if(action==='create'||action==='revise'){
      if(action==='revise'&&!proposal)throw new OpsError(404,'Proposal not found.');
      if(action==='revise'){const latest=await tx.salesQuoteVersion.findFirst({where:{proposalId:proposal.id},orderBy:{version:'desc'}});if(latest&&['DRAFT','IN_REVIEW'].includes(latest.status))throw new OpsError(409,'Finish or withdraw the current draft before revising.');}
      const sum=calculateQuoteTotals(lines);if([sum.subtotal,sum.discount,sum.tax,sum.total].some((amount)=>amount.greaterThan(MAX)))throw new OpsError(422,'Quotation totals exceed supported currency precision.');const version=action==='create'?1:proposal.currentVersion+1;
      const quote=await tx.salesQuoteVersion.create({data:{proposalId:proposal.id,version,currency:currencyValue!,requiresPricingAuthorization:pricingException as boolean,validUntil:validUntil??null,terms:terms??null,subtotal:sum.subtotal,discountAmount:sum.discount,taxAmount:sum.tax,total:sum.total,preparedById:auth.ctx.actorId,lines:{create:lines}}});
      await tx.salesProposal.update({where:{id:proposal.id},data:{currentVersion:version}});await audit(tx,auth.ctx.actorId,`SALES_QUOTE_${String(action).toUpperCase()}`,'SalesLead',leadId,{proposalId:proposal.id,version,total:sum.total.toString(),currency:currencyValue},clientIp(request));return quote;
    }
    const versionId=typeof b.versionId==='string'&&isUuid(b.versionId)?b.versionId:undefined;if(!versionId)throw new OpsError(400,'Quotation version is required.');const q=await tx.salesQuoteVersion.findFirst({where:{id:versionId,proposalId:proposal.id},include:{lines:true}});if(!q)throw new OpsError(404,'Quotation version not found.');let status=q.status;
    if(action==='submit_review'){if(status!=='DRAFT')throw new OpsError(409,'Only drafts can be submitted for review.');status='IN_REVIEW';}
    if(action==='authorize'){manager(auth.ctx,APPROVE);if(status!=='IN_REVIEW')throw new OpsError(409,'Only quotations under review can be authorized.');status='APPROVED';}
    if(action==='send'){if(status!=='DRAFT'&&status!=='APPROVED')throw new OpsError(409,'Only draft or approved quotations can be sent.');if(q.requiresPricingAuthorization&&status!=='APPROVED')throw new OpsError(409,'Pricing exception requires Director or Founder authorization.');if(q.validUntil&&q.validUntil<new Date(new Date().toISOString().slice(0,10)))throw new OpsError(409,'Quotation validity date has passed.');status='SENT';}
    if(['accept','reject','expire'].includes(String(action))){if(status!=='SENT')throw new OpsError(409,'Only sent quotations can be decided.');status=action==='accept'?'ACCEPTED':action==='reject'?'REJECTED':'EXPIRED';}
    const updated=await tx.salesQuoteVersion.update({where:{id:q.id},data:{status,...(status==='APPROVED'?{authorizedById:auth.ctx.actorId,authorizationReason:reason}:{}),...(status==='SENT'?{sentAt:new Date()}:{}),...(['ACCEPTED','REJECTED','EXPIRED'].includes(status)?{decidedAt:new Date(),decisionReason:reason??null}:{})}});
    if(status==='SENT'&&!['PROPOSAL_SENT','NEGOTIATION'].includes(lead.currentStage)){await tx.salesLead.update({where:{id:leadId},data:{currentStage:'PROPOSAL_SENT'}});await tx.salesLeadStageHistory.create({data:{leadId,fromStage:lead.currentStage,toStage:'PROPOSAL_SENT',actorId:auth.ctx.actorId,reason:`Quotation version ${q.version} sent.`}});}
    await audit(tx,auth.ctx.actorId,`SALES_QUOTE_${status}`,'SalesLead',leadId,{quoteVersionId:q.id,version:q.version,reason:reason??null},clientIp(request));return updated;
  });return json(result,action==='create'||action==='revise'?201:200);}catch(err){return failure(err);}
}

export async function handleCloseSalesDeal(request:Request,leadId:string,deps:SalesDeps){
  const auth=await gate(request,deps,CLOSE,true);if(!auth.ok)return auth.response;if(!isUuid(leadId))return fail(404,'Not found.');const body=await readBody(request,['action','quoteVersionId','closedDealValue','currency','reason']);if(!body.ok)return body.response;const b=body.body,e:Errors={};const action=b.action;if(!['won','lost','reopen'].includes(String(action)))e.action='Choose won, lost, or reopen.';const amount=decimal(e,b,'closedDealValue',action==='won');const curr=currency(b,e,'currency',action==='won');const reason=text(e,b,'reason',{max:1000});if(['lost','reopen'].includes(String(action))&&!reason)e.reason='A reason is required.';const quoteId=typeof b.quoteVersionId==='string'&&isUuid(b.quoteVersionId)?b.quoteVersionId:undefined;if(action==='won'&&!quoteId)e.quoteVersionId='Accepted quotation version is required.';if(Object.keys(e).length)return invalid(e);
  try{const closure=await deps.db.$transaction(async(tx)=>{manager(auth.ctx,CLOSE);await lockRow(tx,'SalesLead',leadId);const lead=await tx.salesLead.findUnique({where:{id:leadId},select:{id:true,currentStage:true,lostReason:true,currency:true}});if(!lead)throw new OpsError(404,'Not found.');
    if(action==='won'){if(!['PROPOSAL_SENT','NEGOTIATION'].includes(lead.currentStage))throw new OpsError(409,'Opportunity is not ready to close won.');const q=await tx.salesQuoteVersion.findFirst({where:{id:quoteId,proposal:{leadId},status:'ACCEPTED'}});if(!q)throw new OpsError(409,'An accepted quotation for this opportunity is required.');if(q.currency!==curr)throw new OpsError(422,'Closed value currency must match the accepted quotation.');const row=await tx.salesDealClosure.create({data:{leadId,quoteVersionId:quoteId!,closedDealValue:amount!,currency:curr!,closedById:auth.ctx.actorId}});await tx.salesLead.update({where:{id:leadId},data:{currentStage:'CONVERTED',lostReason:null}});await tx.salesLeadStageHistory.create({data:{leadId,fromStage:lead.currentStage,toStage:'CONVERTED',actorId:auth.ctx.actorId,reason:`Closed won; quotation ${q.version}.`}});await audit(tx,auth.ctx.actorId,'SALES_DEAL_WON','SalesLead',leadId,{closureId:row.id,quoteVersionId:q.id,closedDealValue:amount!.toString(),currency:curr},clientIp(request));return row;}
    if(action==='lost'){if(['CONVERTED','LOST'].includes(lead.currentStage))throw new OpsError(409,'Opportunity is already closed.');await tx.salesLead.update({where:{id:leadId},data:{currentStage:'LOST',lostReason:reason}});await tx.salesLeadStageHistory.create({data:{leadId,fromStage:lead.currentStage,toStage:'LOST',actorId:auth.ctx.actorId,reason}});await audit(tx,auth.ctx.actorId,'SALES_DEAL_LOST','SalesLead',leadId,{reason},clientIp(request));return {leadId,status:'LOST'};}
    if(lead.currentStage!=='LOST'&&lead.currentStage!=='CONVERTED')throw new OpsError(409,'Only a closed opportunity can be reopened.');await tx.salesLead.update({where:{id:leadId},data:{currentStage:'NEGOTIATION',lostReason:null}});await tx.salesLeadStageHistory.create({data:{leadId,fromStage:lead.currentStage,toStage:'NEGOTIATION',actorId:auth.ctx.actorId,reason}});await audit(tx,auth.ctx.actorId,'SALES_DEAL_REOPEN','SalesLead',leadId,{reason},clientIp(request));return {leadId,status:'NEGOTIATION'};
  });return json(closure);}catch(err){return failure(err);}
}

export async function handleSalesHandover(request:Request,leadId:string,deps:SalesDeps){
  const auth=await gate(request,deps,request.method==='GET'?VIEW:HANDOVER,request.method!=='GET');if(!auth.ok)return auth.response;if(!isUuid(leadId))return fail(404,'Not found.');
  if(request.method==='GET'){try{await leadScope(deps.db,auth.ctx,leadId);const packages=await deps.db.salesHandoverPackage.findMany({where:{leadId},orderBy:{version:'desc'}});return json({packages});}catch(err){return failure(err);}}
  const body=await readBody(request,['idempotencyKey','scope','deliverables','exclusions','milestones','deliveryContact','dependencies','commitments']);if(!body.ok)return body.response;const b=body.body,e:Errors={};const key=text(e,b,'idempotencyKey',{max:200,required:true,min:8});const scope=text(e,b,'scope',{max:5000,required:true,min:1});const deliverables=text(e,b,'deliverables',{max:5000,required:true,min:1});for(const k of ['exclusions','milestones','deliveryContact','dependencies','commitments'])if(b[k]!==undefined&&typeof b[k]!=='string')e[k]='Must be text.';if(Object.keys(e).length)return invalid(e);
  try{const result=await deps.db.$transaction(async(tx)=>{const lead=await leadScope(tx,auth.ctx,leadId,HANDOVER);if(lead.currentStage!=='CONVERTED')throw new OpsError(409,'Handover is available only for closed-won opportunities.');const existing=await tx.salesHandoverPackage.findUnique({where:{idempotencyKey:key!}});if(existing){if(existing.leadId!==leadId)throw new OpsError(409,'Idempotency key was already used for another opportunity.');const savedPayload=existing.payload as Record<string,unknown>;for(const field of ['scope','deliverables','exclusions','milestones','deliveryContact','dependencies','commitments'])if((typeof b[field]==='string'?b[field]:undefined)!==savedPayload[field])throw new OpsError(409,'Idempotency key was reused with a different handover payload.');return existing;}
    const prior=await tx.salesHandoverPackage.findFirst({where:{leadId},orderBy:{version:'desc'}});const version=(prior?.version??0)+1;const closure=await tx.salesDealClosure.findFirst({where:{leadId},orderBy:{closedAt:'desc'},select:{closedDealValue:true,currency:true,quoteVersion:{select:{id:true,version:true,currency:true,validUntil:true,terms:true,subtotal:true,discountAmount:true,taxAmount:true,total:true,lines:{orderBy:{position:'asc'},select:{position:true,description:true,quantity:true,unitPrice:true,discountAmount:true,taxAmount:true,lineTotal:true}}}}}});const payload={opportunityId:lead.id,accountId:lead.salesAccountId,contactId:lead.salesContactId,acceptedQuote:closure?.quoteVersion??null,closedDealValue:closure?{value:closure.closedDealValue,currency:closure.currency}:null,scope,deliverables,...Object.fromEntries(['exclusions','milestones','deliveryContact','dependencies','commitments'].filter(k=>typeof b[k]==='string').map(k=>[k,b[k]]))};const canonical=JSON.stringify(payload);const checksum=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical)).then(x=>Array.from(new Uint8Array(x),b=>b.toString(16).padStart(2,'0')).join(''));const row=await tx.salesHandoverPackage.create({data:{leadId,version,idempotencyKey:key!,payload,checksum,status:'SUBMITTED',submittedAt:new Date(),submittedById:auth.ctx.actorId}});await audit(tx,auth.ctx.actorId,'SALES_HANDOVER_SUBMIT','SalesLead',leadId,{handoverId:row.id,version,checksum},clientIp(request));return row;});return json(result);}catch(err){return failure(err);}
}
