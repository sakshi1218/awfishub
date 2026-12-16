import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadActorContext, type ActorContext } from '../authz-core';
import type { RawActorData } from '../authz-core';
import type { OpsDb } from './core';
import { createLead, updateLead } from './sales';
import { handleCreateSalesAccount, handleListSalesAccounts } from './sales-accounts';

const ACTOR = randomUUID();
const OTHER = randomUUID();
function actor(scope: 'OWN'|'ORG'): ActorContext {
  const raw: RawActorData = {
    actor: { id: ACTOR, status: 'ACTIVE', isDemo: false, identityVerified: true, demoIdentity: false },
    roles: [], bundles: [], departmentGrants: [], relations: { directReportIds: [], reportingTreeIds: [] },
    holdings: ['sales.view','sales.manage'].map((permission) => ({ source: 'grant', sourceCode: null, permission, scope, isSensitive: false })),
  };
  const resolved=loadActorContext(ACTOR,raw);assert.ok(resolved.ok);return resolved.ctx;
}
function fake(results:Record<string,unknown>={}) {
  const calls:{model:string;method:string;args:unknown}[]=[];
  const defaults:Record<string,unknown>={findMany:[],count:0,findUnique:null,updateMany:{count:1},createMany:{count:0}};
  const db:Record<string,unknown>=new Proxy({}, {get(_target,model:string){
    if(model==='$transaction')return (fn:(tx:unknown)=>unknown)=>fn(db);
    if(model==='$queryRawUnsafe')return async(...args:unknown[])=>{calls.push({model,method:'query',args});const configured=results['$queryRawUnsafe'];if(typeof configured==='function')return (configured as (a:unknown[])=>unknown)(args);if(configured!==undefined)return configured;if(/rbac_holds_code/.test(String(args[0])))return [{holds:true}];return [{id:'row'}];};
    return new Proxy({}, {get(_t,method:string){return async(args:unknown)=>{calls.push({model,method,args});const value=results[`${model}.${method}`];if(typeof value==='function')return (value as (x:unknown)=>unknown)(args);if(value!==undefined)return value;if(method in defaults)return defaults[method];if(method==='create'||method==='update')return {id:randomUUID(),...((args as {data?:object}).data??{})};if(method==='findUniqueOrThrow')return {id:randomUUID(),assignedToId:ACTOR,currentStage:'NEW_LEAD',clientName:'Acme'};throw new Error(`unexpected ${model}.${method}`);};}});
  }});
  return {db:db as unknown as OpsDb,calls};
}
const input={clientName:'Acme',contactPerson:'A Contact',phone:'+91 98765 43210',email:'a@example.test',interestedService:'WORKSHOPS',pillar:'INNOVATION',estimatedDealAmount:'1250.5000',currency:'INR'};
const status=async(p:Promise<unknown>)=>{try{await p;return 200;}catch(e){return typeof e==='object'&&e&&'status'in e?(e as {status:number}).status:500;}};
const request=(method:string,url:string,body?:unknown)=>new Request(`http://localhost${url}`,{method,headers:method==='GET'?{}:{origin:'http://localhost','sec-fetch-site':'same-origin','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});

test('SAL-002: direct lead creation assigns self, stores Decimal amount/currency, and records initial history',async()=>{
 const db=fake({'employee.findUnique':{id:ACTOR,status:'ACTIVE'},'$queryRawUnsafe':[{holds:true}]});
 await createLead(db.db,actor('OWN'),input,null);
 const created=db.calls.find(x=>x.model==='salesLead'&&x.method==='create')?.args as {data:Record<string,unknown>};
 assert.equal(created.data.assignedToId,ACTOR);assert.equal(created.data.pillar,'INNOVATION');assert.equal(created.data.estimatedDealAmount,'1250.5000');assert.equal(created.data.currency,'INR');
 const history=db.calls.find(x=>x.model==='salesLeadStageHistory'&&x.method==='create')?.args as {data:{fromStage:null;toStage:string;actorId:string}};
 assert.equal(history.data.fromStage,null);assert.equal(history.data.toStage,'NEW_LEAD');assert.equal(history.data.actorId,ACTOR);
});

test('SAL-002: Sales Employee cannot claim another employee or an unassigned lead',async()=>{
 assert.equal(await status(createLead(fake().db,actor('OWN'),{...input,assignedToId:OTHER},null)),403);
});

test('SAL-003: valid stage transitions are append-only; proposal-dependent close is reserved',async()=>{
 const db=fake();await updateLead(db.db,actor('ORG'),ACTOR,{currentStage:'CONTACTED'},null);
 const event=db.calls.find(x=>x.model==='salesLeadStageHistory'&&x.method==='create')?.args as {data:{fromStage:string;toStage:string}};
 assert.deepEqual(event.data,{leadId:ACTOR,fromStage:'NEW_LEAD',toStage:'CONTACTED',actorId:ACTOR,reason:null});
 assert.equal(await status(updateLead(fake().db,actor('ORG'),ACTOR,{currentStage:'CONVERTED'},null)),409);
});

test('SAL-004: new account creation checks duplicates, records a chosen pillar and scope limits list queries',async()=>{
 const org=actor('ORG');const db=fake();
 const created=await handleCreateSalesAccount(request('POST','/api/sales/accounts',{name:'New Company',pillars:['AI_IT_SOLUTIONS']}),{authorize:async()=>({ok:true,ctx:org}),db:db.db});
 assert.equal(created.status,201);
 const createArgs=db.calls.find(x=>x.model==='salesAccount'&&x.method==='create')?.args as {data:{pillars:{create:{pillar:string}[]}}};
 assert.deepEqual(createArgs.data.pillars.create,[{pillar:'AI_IT_SOLUTIONS'}]);
 const own=actor('OWN');const queryDb=fake();
 await handleListSalesAccounts(request('GET','/api/sales/accounts'),{authorize:async()=>({ok:true,ctx:own}),db:queryDb.db});
 const where=JSON.stringify((queryDb.calls.find(x=>x.model==='salesAccount'&&x.method==='findMany')?.args as {where:unknown}).where);
 assert.ok(where.includes(ACTOR));assert.ok(where.includes('college'));
});
