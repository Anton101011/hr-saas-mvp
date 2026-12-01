import test from 'node:test';
import assert from 'node:assert/strict';
import { atTime, assertOrganizationTimeline, staffingMetrics, historicalOrganizationRows } from '../src/platform/organization-temporal-policy.ts';
const t=value=>new Date(value+'T00:00:00Z');
test('effective periods use inclusive start and exclusive end',()=>{
 assert.equal(atTime({validFrom:t('2026-01-01'),validTo:t('2026-02-01')},t('2026-01-01')),true);
 assert.equal(atTime({validFrom:t('2026-01-01'),validTo:t('2026-02-01')},t('2026-02-01')),false);
});
test('timeline detects cycles existing only at a future boundary and inactive parents',()=>{
 const versions=[{orgUnitId:'a',parentOrgUnitId:null,active:true,validFrom:t('2026-01-01'),validTo:t('2026-03-01')},{orgUnitId:'a',parentOrgUnitId:'b',active:true,validFrom:t('2026-03-01'),validTo:null},{orgUnitId:'b',parentOrgUnitId:'a',active:true,validFrom:t('2026-01-01'),validTo:null}];
 assert.throws(()=>assertOrganizationTimeline(versions),/cycle/);
 assert.throws(()=>assertOrganizationTimeline([{...versions[0],active:false,validTo:null},versions[2]]),/parent/);
});
test('historical primary assignments and dated status count staff without secondary duplicates',()=>{
 const positions=[{positionId:'p',orgUnitId:'old',validFrom:t('2026-01-01'),validTo:t('2026-02-01')},{positionId:'p',orgUnitId:'new',validFrom:t('2026-02-01'),validTo:null}];
 const assignments=[{employeeId:'e',positionId:'p',kind:'PRIMARY',validFrom:t('2026-01-01'),validTo:null},{employeeId:'e',positionId:'p',kind:'SECONDARY',validFrom:t('2026-01-01'),validTo:null}];
 const statuses=[{employeeId:'e',status:'SUSPENDED',validFrom:t('2026-01-01'),validTo:t('2026-02-01')},{employeeId:'e',status:'SEPARATED',validFrom:t('2026-02-01'),validTo:null}];
 assert.deepEqual(historicalOrganizationRows(positions,assignments,statuses,t('2026-01-20')),[{id:'e',orgUnitId:'old',status:'SUSPENDED'}]);
 assert.deepEqual(historicalOrganizationRows(positions,assignments,statuses,t('2026-02-01')),[]);
});
test('vacancy differs from requestable headcount; overstaffing remains visible',()=>{
 assert.deepEqual(staffingMetrics(5,5,3,3,3,1,1),{approvedHc:5,approvedFte:5,actualCount:3,occupancyHc:3,occupancyFte:3,reservedHc:1,pendingHc:1,availableHc:0,vacancyHc:2,overHc:0,overPeople:0,budgetOverHc:0,staffingStatus:'UNDER'});
 assert.equal(staffingMetrics(2,2,3,3,3,0,0).staffingStatus,'OVER');
});
