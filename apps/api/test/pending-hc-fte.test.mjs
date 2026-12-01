import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(path.join(process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist'),'test-loader.cjs'));
const {PositionLedgerService}=require('./platform/position-ledger.service.js');
const {HeadcountService}=require('./headcount/headcount.service.js');
const {PositionDefinitionService}=require('./people/position-definition.service.js');
const year=new Date().getUTCFullYear(),from=new Date(),to=new Date(Date.UTC(year+1,0,1));
const budget={id:'b',tenantId:'t',positionId:'p',orgUnitId:'o',fiscalYear:year,plannedCount:2};
const baseline=new Date('2000-01-01T00:00:00Z');
function txFixture() {return {employmentAssignment:{findMany:async()=>[]},positionReservation:{findMany:async()=>[]},employee:{count:async()=>0},hCRequest:{findMany:async()=>[{id:'r',requestedCount:1,offers:[],createdAt:baseline,budget:{fiscalYear:year},workflow:{submittedAt:baseline}}]},hCBudget:{findMany:async()=>[budget]},positionCapacity:{findMany:async()=>[{validFrom:baseline,validTo:null,approvedHc:2,approvedFte:1}]},positionVersion:{findMany:async()=>[{validFrom:baseline,validTo:null,active:true,allowMultipleHolders:true,orgUnitId:'o'}]}};}
test('pending HC reserves one FTE and accepted part-time offer consumes its request slot',async()=>{
 const service=new PositionLedgerService({});const tx=txFixture();
 assert.equal(await service.budgetFteUsage(tx,budget,from,to),1);
 assert.equal(await service.budgetFteUsage(tx,budget,from,to,{consumedRequestId:'r'},{validFrom:from,validTo:to,hc:1,fteUnits:500,holders:1}),.5);
});
test('HC request cannot reserve an empty position with one HC but zero FTE',async()=>{
 const tx=txFixture();tx.positionCapacity.findMany=async()=>[{validFrom:baseline,validTo:null,approvedHc:1,approvedFte:0}];
 const ledger={snapshot:async()=>({orgUnitId:'o',active:true,orgUnit:{active:true},approvedHc:1,approvedFte:0}),budgetUsage:async()=>0,budgetFteUsage:async()=>0,assertPositionAvailable:async()=>({})};
 const service=new HeadcountService({}, {}, ledger, {},{assertTimeline:async()=>{}});
 await assert.rejects(service.assertRequestFits(tx,budget,1,new Date(Date.UTC(year,11,28))),/FTE/);
});
test('HC reservation timeline starts immediately even when neededBy is later',async()=>{
 const tx=txFixture();let checked;
 const ledger={snapshot:async()=>({orgUnitId:'o',active:true,orgUnit:{active:true},approvedHc:2,approvedFte:2}),budgetUsage:async()=>0,budgetFteUsage:async()=>0,assertPositionAvailable:async()=>({})};
 const service=new HeadcountService({}, {},ledger,{}, {assertTimeline:async(_tx,_tenant,start,end,demand)=>{checked={start,end,demand};}});
 const before=Date.now();await service.assertRequestFits(tx,budget,1,new Date(Date.UTC(year,11,28)));
 assert.ok(checked.start.getTime()>=before&&checked.start.getTime()<=Date.now());
 assert.equal(checked.demand.validFrom,checked.start);assert.equal(checked.demand.fteUnits,1000);
});
test('zero-HC part-time secondary work cannot consume FTE already reserved by pending HC',async()=>{
 const service=new PositionLedgerService({assertTimeline:async()=>{}});
 await assert.rejects(service.assertAvailable(txFixture(),'t','p',{validFrom:from,validTo:to,hc:0,fteUnits:500,holders:1},from,to),/FTE/);
});
test('capacity publication rejects a reduction below pending recruiting FTE',async()=>{
 const actor={tenantId:'t',userId:'admin',roles:[{permissionCodes:['organization.update'],dataScope:'TENANT'}]};
 const tx={positionCapacity:{findFirst:async()=>({id:'old',validFrom:baseline}),update:async()=>{},create:async({data})=>({id:'new',...data})},hCBudget:{findMany:async()=>[budget]},auditLog:{create:async()=>{}}};
 const ledger={assertAvailable:async()=>{},budgetUsage:async()=>1,budgetFteUsage:async()=>1};
 await assert.rejects(new PositionDefinitionService({},ledger).publishCapacityInTransaction(tx,actor,'p',{approvedHc:2,approvedFte:.5,reason:'FTE缩减'},new Date(Date.now()+60000)),/FTE/);
});

test('pending requests from different budget years share the same position capacity immediately',async()=>{
 const service=new PositionLedgerService({assertTimeline:async()=>{}}),tx=txFixture();
 const request={id:'next-year',tenantId:'t',positionId:'p',requestedCount:1,offers:[],createdAt:baseline,budget:{fiscalYear:year+1},workflow:{submittedAt:baseline}};
 tx.hCRequest.findMany=async query=>query.where.budgetId===budget.id?[]:[request];
 tx.positionCapacity.findMany=async()=>[{validFrom:baseline,validTo:null,approvedHc:1,approvedFte:1}];
 await assert.rejects(service.assertAvailable(tx,'t','p',{validFrom:from,validTo:to,hc:1,fteUnits:1000,holders:1},from,to),error=>error.getStatus?.()===409);
});
