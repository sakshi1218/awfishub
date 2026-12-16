import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateQuoteTotals, quoteLines } from './sales-commercial';
import { handleCloseSalesDeal } from './sales-commercial';
import type { ActorContext,Scope } from '../authz-core';

test('Sales quotation arithmetic uses four-place Decimal totals and keeps discount/tax explicit',()=>{
  const errors:Record<string,string>={};
  const lines=quoteLines([
    {description:'Service A',quantity:'3',unitPrice:'100.1250',discountAmount:'10.0000',taxAmount:'15.0000'},
    {description:'Service B',quantity:'0.3333',unitPrice:'0.3333',discountAmount:'0',taxAmount:'0.0100'},
  ],errors);
  assert.deepEqual(errors,{});
  const sum=calculateQuoteTotals(lines);
  assert.equal(sum.subtotal.toFixed(4),'300.4861');
  assert.equal(sum.discount.toFixed(4),'10.0000');
  assert.equal(sum.tax.toFixed(4),'15.0100');
  assert.equal(sum.total.toFixed(4),'305.4961');
  assert.equal(lines[1].lineTotal.toFixed(4),'0.1211');
});

test('Sales quotation line validation rejects excess precision, zero quantity and excess discount',()=>{
  const errors:Record<string,string>={};
  const lines=quoteLines([
    {description:'bad precision',quantity:'1',unitPrice:'1.00001'},
    {description:'zero',quantity:'0',unitPrice:'10'},
    {description:'discount',quantity:'1',unitPrice:'10',discountAmount:'11'},
  ],errors);
  assert.equal(lines.length,0);
  assert.match(errors['lines.0'],/fractional digits/);
  assert.match(errors['lines.1'],/greater than zero/);
  assert.match(errors['lines.2'],/Discount cannot exceed/);
});

test('Sales Employee is denied organization-authority deal closure before database access',async()=>{
  const actorId='11111111-1111-4111-8111-111111111111';
  const ctx:ActorContext={actorId,eligible:true,roles:new Set(['SALES_EMPLOYEE']),bundles:new Set(),isFounder:false,hasElevatedDirector:false,
    holdings:new Map([['sales.manage',new Set<Scope>(['OWN'])]]),departmentGrants:new Map(),directReportIds:new Set(),reportingTreeIds:new Set()};
  const deps={authorize:async()=>({ok:true as const,ctx}),db:{$transaction:async<T>(fn:(tx:object)=>Promise<T>)=>fn({})} as never};
  const request=new Request('http://localhost/api/sales/leads/22222222-2222-4222-8222-222222222222/closure',{method:'POST',headers:{origin:'http://localhost','sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify({action:'lost',reason:'Not a decision owner'})});
  const response=await handleCloseSalesDeal(request,'22222222-2222-4222-8222-222222222222',deps);
  assert.equal(response.status,403);
});
