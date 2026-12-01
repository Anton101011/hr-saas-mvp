import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'tests.js'));require('reflect-metadata');
const {PositionLedgerService}=require(path.join(build,'platform/position-ledger.service.js'));
const {OrganizationCapacityService}=require(path.join(build,'platform/organization-capacity.service.js'));
const from=new Date('2026-10-29T00:00:00Z'),start=new Date('2020-01-01Z');
test('transfer capacity preview excludes only the specified existing assignment in target position loads',async()=>{
 const records=[{id:'replaced',validFrom:start,validTo:null,hcUnits:1,workloadFte:1},{id:'other',validFrom:start,validTo:null,hcUnits:1,workloadFte:1}];
 const tx={employmentAssignment:{findMany:async({where})=>{assert.equal(where.tenantId,'tenant');return records.filter(a=>!where.id?.notIn.includes(a.id));}},positionReservation:{findMany:async()=>[]},employee:{count:async()=>0}};
 const loads=await new PositionLedgerService({}).loads(tx,'tenant','target',from,null,{excludeAssignmentIds:['replaced']});
 assert.equal(loads.length,1);assert.equal(loads[0].hc,1);
});
test('moving within a full organization previews released source HC without double counting',async()=>{
 const source={id:'old',employeeId:'employee',positionId:'source',validFrom:start,validTo:null,hcUnits:1,workloadFte:1};
 const snapshot={units:[{id:'org',code:'ORG',parentId:null,capacity:{subtree:null,direct:{scope:'DIRECT',approvedHc:2,approvedFte:2,occupancyHc:2,occupancyFte:2,reservedHc:0,reservedFte:0,pendingHc:0}}}],positions:[{id:'source',orgUnitId:'org'},{id:'target',orgUnitId:'org'}],pendingRequestHc:{}};
 const tx={orgCapacity:{findMany:async()=>[{validFrom:start,validTo:null}]},orgUnitVersion:{findMany:async()=>[]},positionVersion:{findMany:async()=>[]},employmentAssignment:{findMany:async()=>[source]},positionReservation:{findMany:async()=>[]},employeeStatusPeriod:{findMany:async()=>[{employeeId:'employee',status:'ACTIVE',validFrom:start,validTo:null}]},organizationEvent:{findMany:async()=>[]}};
 const service=new OrganizationCapacityService({read:async()=>snapshot});
 const demand={positionId:'target',validFrom:from,validTo:null,hc:1,fteUnits:1000,holders:1};
 await assert.rejects(service.assertTimeline(tx,'tenant',from,null,demand),e=>e.getStatus()===409);
 await service.assertTimeline(tx,'tenant',from,null,demand,{excludeAssignmentIds:['old']});
});
