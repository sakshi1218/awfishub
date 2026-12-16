// Opt-in local PostgreSQL coverage for SAL-001–SAL-004. Exercises the real Sales runtime role,
// RLS grants, scoped query shapes, stage history, account/College bridges and read-after-write.
// Run alone against the exact sales-batch1 baseline; fixture employees are retired in after().
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { assertFixturesClean, connectPgTest, requirePgBaseline, ownerAssignRole, PgFixtureLedger, pgTestSkip, pgTestTargets } from '../pg-test-harness';
import { loadActorData } from '../authz-data';
import { loadActorContext, type ActorContext } from '../authz-core';
import { type OpsDb } from './core';
import { createLead, updateLead, createCollege, handleListLeads } from './sales';
import { handleCreateSalesAccount, handleCreateSalesContact, handleGetSalesAccount, handleListSalesAccounts } from './sales-accounts';

const skip=pgTestSkip(process.env,['owner','app']);const targets=skip?{}:pgTestTargets();
let owner:PrismaClient;let app:PrismaClient;let founder='';let director='';let employee='';
const ledger=new PgFixtureLedger('sales-b1');const PREFIX='RBT-SAL-';
const fixtureAccounts:string[]=[];const fixtureLeads:string[]=[];const fixtureColleges:string[]=[];
async function mkEmployee(){const id=randomUUID();const code=ledger.code(PREFIX);ledger.trackEmployee(id);await owner.$executeRawUnsafe(
  `INSERT INTO public."Employee" ("id","employeeId","name","email","designation","role","status","isDemo","identityVerifiedAt","updatedAt") VALUES ($1::uuid,$2,$3,$4,'Test','EMPLOYEE','ACTIVE',false,now(),now())`,
  id,code,`Sales Batch1 ${code}`,`${code.toLowerCase()}@example.test`);return id;}
async function context(id:string):Promise<ActorContext>{const result=loadActorContext(id,await loadActorData(app,id));assert.ok(result.ok);return result.ctx;}
const db=()=>app as unknown as OpsDb;const deps=(ctx:ActorContext)=>({authorize:async()=>({ok:true as const,ctx}),db:db()});
const request=(method:string,url:string,body?:unknown)=>new Request(`http://localhost${url}`,{method,headers:method==='GET'?{}:{origin:'http://localhost','sec-fetch-site':'same-origin','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});

before(async()=>{if(skip)return;owner=await connectPgTest('owner',targets.owner!);await requirePgBaseline(owner,'sales-batch1',['sales-batch1']);app=await connectPgTest('app',targets.app!);founder=await mkEmployee();await owner.$executeRawUnsafe(
 `INSERT INTO public."EmployeeRole" ("id","employeeId","roleId","assignedById","reason","validFrom") SELECT $1::uuid,$2::uuid,r."id",NULL,'Sales Batch1 test Founder (owner bootstrap)',now()-interval '1 second' FROM public."Role" r WHERE r."code"='FOUNDER'`,randomUUID(),founder);director=await mkEmployee();employee=await mkEmployee();await ownerAssignRole(owner,director,'SALES_DIRECTOR',founder,'Sales Batch1 test');await ownerAssignRole(owner,employee,'SALES_EMPLOYEE',founder,'Sales Batch1 test');});
after(async()=>{if(skip||!owner)return;const failures:string[]=[];try{
 for(const id of fixtureLeads)try{await owner.salesLead.deleteMany({where:{id}});}catch{failures.push('lead deletion');}
 for(const id of fixtureAccounts)try{await owner.salesAccount.deleteMany({where:{id}});}catch{failures.push('account deletion');}
 for(const id of fixtureColleges)try{await owner.college.deleteMany({where:{id}});}catch{failures.push('College deletion');}
 try{assert.equal(await owner.salesLead.count({where:{id:{in:fixtureLeads}}}),0,'all synthetic lead fixtures must be removed');}catch{failures.push('lead cleanup verification');}
 try{assert.equal(await owner.salesAccount.count({where:{id:{in:fixtureAccounts}}}),0,'all synthetic account fixtures must be removed');}catch{failures.push('account cleanup verification');}
 try{assert.equal(await owner.college.count({where:{id:{in:fixtureColleges}}}),0,'all synthetic College fixtures must be removed');}catch{failures.push('College cleanup verification');}
 try{assertFixturesClean(await ledger.cleanup(owner));}catch{failures.push('employee/RBAC fixture cleanup');}
 if(failures.length)throw new Error(`Sales PostgreSQL fixture cleanup failed: ${failures.join(', ')}`);
 console.log('PASS: all synthetic fixture rows removed');
}finally{await app?.$disconnect();await owner.$disconnect();}});

test('SAL Batch 1: runtime can create/retrieve accounts and leads; scope filters and history persist after commit',{skip},async()=>{
 const founderContext=await context(founder);const directorContext=await context(director);const employeeContext=await context(employee);
 const accountResponse=await handleCreateSalesAccount(request('POST','/api/sales/accounts',{name:`Sales Runtime ${randomUUID().slice(0,8)}`,pillars:['INNOVATION','AI_IT_SOLUTIONS'],domain:`${randomUUID().slice(0,8)}.example.test`}),deps(employeeContext));
 assert.equal(accountResponse.status,201);const account=await accountResponse.json() as {id:string;status:string};fixtureAccounts.push(account.id);assert.equal(account.status,'DUPLICATE_REVIEW');
 const accountRead=await handleGetSalesAccount(request('GET',`/api/sales/accounts/${account.id}`),account.id,deps(employeeContext));assert.equal(accountRead.status,200,'read-after-write account retrieval must succeed through restricted runtime');
 const contactResponse=await handleCreateSalesContact(request('POST',`/api/sales/accounts/${account.id}/contacts`,{name:'Sales Runtime Contact',email:`${randomUUID()}@example.test`,isPrimary:true}),account.id,deps(employeeContext));assert.equal(contactResponse.status,201,'restricted runtime must create an account contact');
 const contactCreated=await contactResponse.json() as {id:string;accountId:string};assert.equal(contactCreated.accountId,account.id);
 const accountWithContact=await handleGetSalesAccount(request('GET',`/api/sales/accounts/${account.id}`),account.id,deps(employeeContext));assert.equal(accountWithContact.status,200);const accountReadBody=await accountWithContact.json() as {contacts:{id:string;isPrimary:boolean}[]};assert.ok(accountReadBody.contacts.some((item)=>item.id===contactCreated.id&&item.isPrimary),'contact read-after-write must succeed');
 const ownAccounts=await handleListSalesAccounts(request('GET','/api/sales/accounts?page=1&pageSize=100'),deps(employeeContext));assert.equal(ownAccounts.status,200);
 const lead=await createLead(db(),employeeContext,{clientName:'Sales direct lead',contactPerson:'Contact',phone:'+91 90000 12345',email:`${randomUUID()}@example.test`,interestedService:'SOFTWARE_LICENSING',pillar:'INNOVATION',salesAccountId:account.id,estimatedDealAmount:'123.4500',currency:'INR'},null);
 fixtureLeads.push(lead.id);
 const readBack=await app.salesLead.findUnique({where:{id:lead.id},select:{id:true,assignedToId:true,pillar:true,estimatedDealAmount:true,currency:true,stageHistory:{select:{fromStage:true,toStage:true,actorId:true}}}});
 assert.equal(readBack?.assignedToId,employee);assert.equal(readBack?.pillar,'INNOVATION');assert.equal(readBack?.estimatedDealAmount?.equals('123.4500'),true);assert.equal(readBack?.currency,'INR');assert.equal(readBack?.stageHistory.length,1);
 await updateLead(db(),employeeContext,lead.id,{currentStage:'CONTACTED'},null);
 const updated=await app.salesLead.findUnique({where:{id:lead.id},select:{currentStage:true,stageHistory:{select:{fromStage:true,toStage:true,actorId:true},orderBy:{createdAt:'asc'}}}});
 assert.deepEqual(updated?.stageHistory.map((x)=>[x.fromStage,x.toStage,x.actorId]),[[null,'NEW_LEAD',employee],['NEW_LEAD','CONTACTED',employee]]);
 assert.equal(updated?.currentStage,'CONTACTED');
 await assert.rejects(()=>updateLead(db(),employeeContext,lead.id,{currentStage:'CONVERTED'},null),'proposal-dependent closure must remain unavailable in Batch 1');
 const outside=await createLead(db(),directorContext,{clientName:'Director only',contactPerson:'Contact',phone:'+91 90000 12346',email:`${randomUUID()}@example.test`,interestedService:'FDP',pillar:'EDUCATION'},null);
 fixtureLeads.push(outside.id);
 const scoped=await handleListLeads(request('GET','/api/sales/leads?page=1&pageSize=100'),deps(employeeContext));assert.equal(scoped.status,200);const scopedBody=await scoped.json() as {leads:{id:string;assignedTo:{id:string}}[]};assert.ok(scopedBody.leads.every((item)=>item.assignedTo?.id===employee));assert.ok(!scopedBody.leads.some((item)=>item.id===outside.id));
 await assert.rejects(()=>updateLead(db(),employeeContext,outside.id,{notes:'cross-owner mutation'},null),'Sales Employee must not update another owner\'s opportunity');
 const founderLeads=await handleListLeads(request('GET','/api/sales/leads?page=1&pageSize=100'),deps(founderContext));assert.equal(founderLeads.status,200);const founderBody=await founderLeads.json() as {leads:{id:string}[]};assert.ok(founderBody.leads.some((item)=>item.id===lead.id));assert.ok(founderBody.leads.some((item)=>item.id===outside.id),'Founder must see organization-wide leads');
});

test('SAL Batch 1: College writes retain the legacy row and create a linked Education account',{skip},async()=>{
 const name=`Sales College ${randomUUID().slice(0,8)}`;const college=await createCollege(db(),await context(director),{name,state:'Maharashtra',city:'Pune'},null);
 fixtureColleges.push(college.id);
 const row=await app.college.findUnique({where:{id:college.id},select:{id:true,name:true,salesAccountId:true,salesAccount:{select:{id:true,pillars:{select:{pillar:true}}}}}});
 assert.equal(row?.id,college.id);assert.ok(row?.salesAccountId);assert.equal(row?.salesAccount?.id,row?.salesAccountId);assert.deepEqual(row?.salesAccount?.pillars.map((x)=>x.pillar),['EDUCATION']);
});
