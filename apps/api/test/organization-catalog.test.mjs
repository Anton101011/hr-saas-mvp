import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(path.join(process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist'), 'test-loader.cjs'));
const { OrganizationCatalogService } = require('./people/organization-catalog.service.js');
const actor = { tenantId: 'tenant', userId: 'user', roles: [{ permissionCodes: ['organization.read','organization.create','organization.update'], dataScope: 'TENANT' }] };
test('catalog rejects cross-permission borrowing of tenant scope', async () => {
  const service = new OrganizationCatalogService({}, {});
  await assert.rejects(service.catalog({ ...actor, roles: [{ permissionCodes: ['organization.read'], dataScope: 'SELF' }, { permissionCodes: ['payroll.read'], dataScope: 'TENANT' }] }), /Tenant-wide organization.read/);
});
test('acting leader requires expiry before database writes', async () => {
  const service = new OrganizationCatalogService({}, {});
  await assert.rejects(service.bindLeader(actor, 'org', { positionId: 'position', kind: 'ACTING', selection: 'ANY_ONE', validFrom: '2027-01-01T00:00:00Z', reason: 'temporary' }), /expiry/);
});
test('catalog rejects unknown kinds before database writes', async () => {
  const service = new OrganizationCatalogService({}, {});
  await assert.rejects(service.create(actor, 'users', { code:'x',name:'X' }), /Unknown catalog/);
});
test('catalog does not accept inverted salary ranges', async () => {
  const service = new OrganizationCatalogService({}, {});
  await assert.rejects(service.create(actor, 'salary-bands', { gradeId:'g',currency:'CNY',minAmount:20,maxAmount:10,validFrom:'2027-01-01T00:00:00Z',reason:'range' }), /Salary maximum/);
});
const { PositionReportingService } = require('./people/position-reporting.service.js');
test('historical reporting holders use status at the snapshot rather than current employee status', async () => {
  const at = new Date('2026-01-01T00:00:00Z');
  const tx = {
    positionReportingRelation: { findMany: async () => [{ type:'SOLID', targetPositionId:'manager' }] },
    assignmentReportingOverride: { findMany: async () => [] },
    employmentAssignment: { findMany: async () => [{ employeeId:'past-active', employee:{id:'past-active',fullName:'Past Active',status:'SEPARATED'} }, { employeeId:'past-prehire', employee:{id:'past-prehire',fullName:'Past Prehire',status:'ACTIVE'} }] },
    employeeStatusPeriod: { findMany: async args => { assert.equal(args.where.validFrom.lte, at); return [{ employeeId:'past-active',status:'ACTIVE' }, { employeeId:'past-prehire',status:'PRE_ONBOARDING' }]; } },
  };
  const result = await new PositionReportingService({}, { snapshot: async () => ({id:'manager',title:'Manager'}) }).forAssignment(tx, 'tenant','assignment','position',at);
  assert.deepEqual(result[0].holders.map(h => h.id), ['past-active']);
  assert.equal(result[0].holders[0].status, 'ACTIVE');
});
const transaction = tx => ({ $transaction: fn => fn(tx) });
const noop = async () => ({});
test('leader binding accepts continuous active organization versions across its full period', async () => {
  const from = new Date('2027-01-01T00:00:00Z'), split = new Date('2027-02-01T00:00:00Z');
  const tx = {
    orgUnitVersion: { findMany: async () => [{active:true,validFrom:from,validTo:split},{active:true,validFrom:split,validTo:null}], findFirst: async () => ({active:true,validFrom:from,validTo:split}) },
    orgLeadershipBinding: { count: async () => 0, create: async ({data}) => ({id:'binding',...data}) }, auditLog: {create:noop},
  };
  const result = await new OrganizationCatalogService(transaction(tx), {assertDefinitionRange:noop}).bindLeader(actor,'org',{positionId:'p',kind:'PRIMARY',selection:'PRIMARY_HOLDER',validFrom:from.toISOString(),reason:'appointed'});
  assert.equal(result.positionId,'p');
});
test('catalog creation ignores payload fields that could grant privileges or change tenancy', async () => {
  let written;
  const tx={jobFamily:{create:async ({data}) => {written=data;return {id:'family',...data};}},auditLog:{create:noop}};
  const service = new OrganizationCatalogService({...transaction(tx),jobFamily:{}},{});
  await service.create(actor,'families',{code:' ENG ',name:' Engineering ',tenantId:'other',active:false,roleId:'admin'});
  assert.deepEqual(written,{tenantId:'tenant',code:'ENG',name:'Engineering'});
});
test('referenced grades cannot be disabled',async()=>{
  const tx={grade:{findFirst:async()=>({id:'g',active:true})},positionVersion:{count:async()=>1},salaryBand:{count:async()=>0}};
  await assert.rejects(new OrganizationCatalogService({...transaction(tx),grade:{}},{}).update(actor,'grades','g',{active:false}),/Referenced catalog/);
});
test('salary bands reject overlapping grade and currency periods',async()=>{
  const tx={grade:{findFirst:async()=>({id:'g',active:true})},salaryBand:{count:async()=>1}};
  await assert.rejects(new OrganizationCatalogService({...transaction(tx),salaryBand:{}},{}).create(actor,'salary-bands',{gradeId:'g',currency:'CNY',minAmount:10,maxAmount:20,validFrom:'2027-01-01T00:00:00Z',reason:'annual'}),/overlap/);
});
test('legacy direct JD publication is rejected so it cannot bypass independent review',async()=>{
  let writes=0;const tx={jDVersion:{create:async()=>{writes++;}}};
  await assert.rejects(new OrganizationCatalogService(transaction(tx),{}).publishJD(actor,'jd',{content:'Responsibilities'}),e=>e.getStatus()===400);assert.equal(writes,0);
});
test('future membership end cancels the record instead of making an inverted range',async()=>{
  let change;
  const member={id:'m',tenantId:'tenant',virtualOrgId:'project',employeeId:'employee',seriesId:null,plannedFte:null,version:1,validFrom:new Date('2099-01-01T00:00:00Z'),validTo:null,cancelledAt:null};
  let stored={...member};
  const tx={virtualOrgMembership:{
    findFirst:async()=>({...stored}),
    findMany:async()=>[{...stored}],
    updateMany:async({where,data})=>{
      const matches=where.id.in.includes(stored.id)&&(!where.validFrom.gte||stored.validFrom>=where.validFrom.gte)&&(!where.validFrom.lt||stored.validFrom<where.validFrom.lt);
      if(!matches)return {count:0};
      change=data;stored={...stored,...data,version:stored.version+data.version.increment};return {count:1};
    },
    findUniqueOrThrow:async()=>({...stored}),
  },auditLog:{create:noop}};
  await new OrganizationCatalogService(transaction(tx),{}).end(actor,'member','m');
  assert.ok(change.cancelledAt instanceof Date);assert.equal(change.validTo,undefined);
});
const { PositionDefinitionService } = require('./people/position-definition.service.js');
const { validate } = require('class-validator');
const { plainToInstance } = require('class-transformer');
const { CatalogCreateDto } = require('./people/organization-catalog.dto.js');
test('salary effective dates require timezone-qualified timestamps', async()=>{
  const invalid=plainToInstance(CatalogCreateDto,{validFrom:'not-a-date',validTo:'2027-01-01T00:00:00'});
  const errors=await validate(invalid);
  assert.ok(errors.some(error=>error.property==='validFrom'));
  assert.ok(errors.some(error=>error.property==='validTo'));
});
test('job re-publication preserves dictionary links and rejects inconsistent family/category',async()=>{
  let published;
  const current={id:'v',jobId:'j',validFrom:new Date('2026-01-01T00:00:00Z'),familyId:'f',categoryId:'c',sequenceId:'s',description:'description',active:true};
  const tx={jobVersion:{findFirst:async()=>current,update:noop,create:async({data})=>{published=data;return data;}},jobFamily:{findFirst:async()=>({id:'f'})},jobCategory:{findFirst:async()=>({id:'c',familyId:'f'})},careerSequence:{findFirst:async()=>({id:'s'})},auditLog:{create:noop}};
  const service=new PositionDefinitionService(transaction(tx),{});
  await service.publishJob(actor,'j',{title:'New job',reason:'updated',effectiveAt:'2099-01-01T00:00:00Z'});
  assert.equal(published.familyId,'f');assert.equal(published.categoryId,'c');assert.equal(published.sequenceId,'s');
  await assert.rejects(service.publishJob(actor,'j',{title:'New job',familyId:'other',reason:'updated',effectiveAt:'2099-01-01T00:00:00Z'}),/category must belong/);
});
test('position publication preserves dictionary extensions and rejects later organization gaps',async()=>{
  const at=new Date('2099-01-01T00:00:00Z');let gap=false,published;
  const current={id:'v',positionId:'p',validFrom:new Date('2026-01-01T00:00:00Z'),jobId:'j',orgUnitId:'org',gradeId:'g',costCenterId:'cc',title:'Position',active:true,allowMultipleHolders:true};
  const tx={positionVersion:{findFirst:async()=>current,update:noop,create:async({data})=>{published=data;return data;}},orgUnitVersion:{findMany:async()=>[{active:true,validFrom:new Date('2026-01-01T00:00:00Z'),validTo:gap?new Date('2099-02-01T00:00:00Z'):null}]},jobVersion:{findMany:async()=>[{active:true,validFrom:new Date('2026-01-01T00:00:00Z'),validTo:null}]},grade:{findFirst:async()=>({id:'g'})},costCenter:{findFirst:async()=>({id:'cc'})},auditLog:{create:noop}};
  const service=new PositionDefinitionService({}, {assertAvailable:noop});
  await service.publishPositionInTransaction(tx,actor,'p',{title:'New position',reason:'updated'},at);
  assert.equal(published.gradeId,'g');assert.equal(published.costCenterId,'cc');assert.equal(published.jobId,'j');assert.equal(published.allowMultipleHolders,true);
  gap=true;
  await assert.rejects(service.publishPositionInTransaction(tx,actor,'p',{reason:'updated'},at),/complete position period/);
});
test('closing a position cannot strand future leadership bindings',async()=>{
  const at=new Date('2099-01-01T00:00:00Z');
  const tx={positionVersion:{findFirst:async()=>({id:'v',validFrom:new Date('2026-01-01T00:00:00Z'),orgUnitId:'org',jobId:null,active:true}),update:async()=>{throw Error('must reject before closing');}},orgUnitVersion:{findMany:async()=>[{active:true,validFrom:new Date('2026-01-01T00:00:00Z'),validTo:null}]},hCRequest:{count:async()=>0},positionReportingRelation:{count:async()=>0},assignmentReportingOverride:{count:async()=>0},orgLeadershipBinding:{count:async()=>1},positionJDAssignment:{count:async()=>0}};
  await assert.rejects(new PositionDefinitionService({},{}).publishPositionInTransaction(tx,actor,'p',{active:false,reason:'closed'},at),/Leadership and JD/);
});
test('JD versions expose retired source state without changing historical published content', async () => {
  const original = [{id:'old',versionNo:1,content:{duties:['legacy']},publishedAt:new Date()}, {id:'new',versionNo:2,content:'current',publishedAt:new Date()}];
  let sourceFilter;
  const prisma = {jDVersion:{findMany:async()=>original},jDDraft:{findMany:async query=>{sourceFilter=query.where;return [{publishedVersionId:'old'}];}}};
  prisma.$transaction = async work => work(prisma);
  const result=await new OrganizationCatalogService(prisma,{}).jdVersions(actor,'jd');
  assert.equal(result[0].state,'RETIRED');assert.equal(result[1].state,'PUBLISHED');
  assert.deepEqual(result[0].content,{duties:['legacy']});assert.ok(!('state' in original[0]));
  assert.equal(sourceFilter.tenantId,actor.tenantId);assert.equal(sourceFilter.state,'RETIRED');
});
