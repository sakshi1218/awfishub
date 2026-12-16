import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isFollowUpOverdue, normalizeIdentityEmail, normalizeIdentityName, normalizeIdentityPhone, validateAdmissionAction } from './counselor-batch2-domain';

const base={state:'UNDER_REVIEW' as const,founder:true,actorId:'founder',createdById:'counselor',assignedCounselorId:'counselor',converted:false};

test('admission review requires independent Founder authority and a reason',()=>{
 assert.deepEqual(validateAdmissionAction({...base,action:'approve',reason:'Verified'}),{ok:true,next:'APPROVED'});
 assert.deepEqual(validateAdmissionAction({...base,founder:false,action:'approve',reason:'Verified'}),{ok:false,error:'FOUNDER_REQUIRED'});
 assert.deepEqual(validateAdmissionAction({...base,actorId:'counselor',action:'approve',reason:'Verified'}),{ok:false,error:'SELF_REVIEW'});
 assert.deepEqual(validateAdmissionAction({...base,action:'reject',reason:'  ' }),{ok:false,error:'REASON_REQUIRED'});
});

test('admission transitions reject invalid moves and protect completed conversions',()=>{
 assert.deepEqual(validateAdmissionAction({...base,state:'DRAFT',action:'approve',reason:'Approved'}),{ok:false,error:'INVALID_TRANSITION'});
 assert.deepEqual(validateAdmissionAction({...base,state:'APPROVED',action:'cancel',converted:true,reason:'Cancel'}),{ok:false,error:'ALREADY_CONVERTED'});
 assert.deepEqual(validateAdmissionAction({...base,state:'REJECTED',action:'resubmit'}),{ok:true,next:'SUBMITTED'});
});

test('overdue is derived only for pending follow-ups',()=>{
 const past=new Date('2020-01-01T00:00:00Z');
 assert.equal(isFollowUpOverdue('PENDING',past,new Date('2020-01-02T00:00:00Z')),true);
 assert.equal(isFollowUpOverdue('COMPLETED',past,new Date('2020-01-02T00:00:00Z')),false);
});

test('identity resolution normalization is conservative and deterministic',()=>{
 assert.equal(normalizeIdentityEmail('  New@Example.test '),'new@example.test');
 assert.equal(normalizeIdentityPhone('+1 (234) 567-8900'),'12345678900');
 assert.equal(normalizeIdentityName('  Ada   Lovelace '),'ada lovelace');
});
