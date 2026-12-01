import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire, Module} from 'node:module';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'test-entry.js'));require('reflect-metadata');
const source=new URL('../src/platform/project-allocation-policy.ts',import.meta.url);
let policy={};
if(existsSync(source)) {
  const filename=path.join(build,'platform/project-allocation-policy.js'),mod=new Module(filename);
  mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));
  mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);
  policy=mod.exports;
}
const date=day=>new Date(`2026-01-${String(day).padStart(2,'0')}T00:00:00Z`);
const project=(plannedFte,from=1,to=null)=>({plannedFte,validFrom:date(from),validTo:to===null?null:date(to),cancelledAt:null});
const primary=(workloadFte,from=1,to=null,kind='PRIMARY')=>({workloadFte,validFrom:date(from),validTo:to===null?null:date(to),cancelledAt:null,kind});
const violation=(projects,primaries,from=1,to=null)=>{assert.equal(typeof policy.projectAllocationViolation,'function');return policy.projectAllocationViolation(projects,primaries,date(from),to===null?null:date(to));};
function fixture(projects=[],primaries=[]) {
  const calls={projects:[],primaries:[]};
  const tx={virtualOrgMembership:{findMany:async q=>{calls.projects.push(q);return projects;}},employmentAssignment:{findMany:async q=>{calls.primaries.push(q);return primaries;}}};
  return {tx,calls};
}
const summary=async f=>{assert.equal(typeof policy.projectAllocationSummary,'function');return policy.projectAllocationSummary(f.tx,'tenant','employee',date(10));};
const check=async (f,from=1,to=null,override)=>{assert.equal(typeof policy.assertProjectAllocationCapacity,'function');return policy.assertProjectAllocationCapacity(f.tx,'tenant','employee',date(from),to===null?null:date(to),override);};
test('sweeps simultaneous project load rather than adding disjoint periods',()=>{
  assert.equal(violation([project(.6,1,10),project(.6,10,null)],[primary(.6)]),null);
  assert.ok(violation([project(.6,1,11),project(.6,10,null)],[primary(1)]));
});
test('checks future primary reductions and gaps including open-ended tails',()=>{
  assert.ok(violation([project(.5)],[primary(1,1,10),primary(.4,10)]));
  assert.ok(violation([project(.5)],[primary(1,1,10),primary(1,11)]));
  assert.ok(violation([project(.5)],[primary(1,1,10)]));
});
test('excludes the checked end boundary and ignores cancelled periods',()=>{
  assert.equal(violation([project(.5),project(1,10)],[primary(1)],1,10),null);
  assert.equal(violation([{...project(1),cancelledAt:date(2)},project(.5)],[primary(.5)]),null);
});
test('positive allocations need one primary; secondary and ambiguous primary do not add capacity',()=>{
  assert.ok(violation([project(.5)],[]));
  assert.ok(violation([project(.5)],[primary(1,1,null,'SECONDARY')]));
  assert.ok(violation([project(.5)],[primary(1),primary(1)]));
  assert.ok(violation([project(.7)],[primary(.5),primary(1,1,null,'SECONDARY')]));
  assert.equal(violation([project(0),project(null)],[]),null);
});
test('integer thousandths avoid floating point false positives with Decimal-like values',()=>{
  assert.equal(violation([project({toString:()=>'.1'}),project(.2)],[primary(.3)]),null);
  assert.ok(violation([project(.101),project(.2)],[primary(.3)]));
});
test('assertion queries tenant-scoped active project overlaps and primary overlaps',async()=>{
  const f=fixture([project(.5)],[primary(.5)]);await check(f,2,20);
  const periods={validFrom:{lt:date(20)},OR:[{validTo:null},{validTo:{gt:date(2)}}]};
  assert.deepEqual(f.calls.projects[0].where,{tenantId:'tenant',employeeId:'employee',cancelledAt:null,virtualOrg:{tenantId:'tenant',type:'PROJECT',active:true},...periods});
  assert.deepEqual(f.calls.primaries[0].where,{tenantId:'tenant',employeeId:'employee',cancelledAt:null,kind:'PRIMARY',...periods});
});
test('unknown and zero project allocations do not require a primary query',async()=>{
  const f=fixture([project(null),project(0)]);await check(f);assert.equal(f.calls.primaries.length,0);
});
test('assertion rejects overload with a conflict while allowing unknown projects',async()=>{
  await assert.rejects(check(fixture([project(.6),project(null)],[primary(.5)])),e=>e.getStatus()===409);
  await check(fixture([project(.5),project(null)],[primary(.5)]));
});
test('proposed primary capacity replaces existing primary during transfer preview',async()=>{
  const f=fixture([project(.6)],[primary(1)]);
  await assert.rejects(check(f,1,null,.5),e=>e.getStatus()===409);
  assert.equal(f.calls.primaries.length,0);
  await check(fixture([project(.6)],[primary(.3)]),1,null,.6);
});
test('summary keeps unknown distinct from explicit zero and hides incomplete availability',async()=>{
  assert.deepEqual(await summary(fixture([project(null),project(.2)],[primary(.8)])),{primaryFte:.8,knownProjectFte:.2,unknownProjectCount:1,availableFte:null,status:'UNKNOWN'});
  assert.deepEqual(await summary(fixture([project(0)],[primary(.8)])),{primaryFte:.8,knownProjectFte:0,unknownProjectCount:0,availableFte:.8,status:'AVAILABLE'});
});
test('summary reports full and available using integer thousandths',async()=>{
  assert.deepEqual(await summary(fixture([project(.1),project(.2)],[primary(.3)])),{primaryFte:.3,knownProjectFte:.3,unknownProjectCount:0,availableFte:0,status:'FULL'});
  assert.deepEqual(await summary(fixture([project(.1)],[primary(.3)])),{primaryFte:.3,knownProjectFte:.1,unknownProjectCount:0,availableFte:.2,status:'AVAILABLE'});
});
test('summary preserves overload evidence even when another project is unknown',async()=>{
  assert.deepEqual(await summary(fixture([project(.7),project(null)],[primary(.5)])),{primaryFte:.5,knownProjectFte:.7,unknownProjectCount:1,availableFte:null,status:'OVERALLOCATED'});
  assert.deepEqual(await summary(fixture([project(.7)],[primary(.5)])),{primaryFte:.5,knownProjectFte:.7,unknownProjectCount:0,availableFte:0,status:'OVERALLOCATED'});
});
test('summary missing or ambiguous primary remains unknown and secondary cannot increase it',async()=>{
  for(const primaries of [[],[primary(1),primary(1)],[primary(1,1,null,'SECONDARY')]]) {
    assert.deepEqual(await summary(fixture([project(.2)],primaries)),{primaryFte:null,knownProjectFte:.2,unknownProjectCount:0,availableFte:null,status:'UNKNOWN'});
  }
});
test('summary uses the same transaction and half-open current active project filters',async()=>{
  const f=fixture([project(.5,1,10),project(.2,10),project(null,11)],[primary(1,1,10),primary(.8,10)]);
  assert.deepEqual(await summary(f),{primaryFte:.8,knownProjectFte:.2,unknownProjectCount:0,availableFte:.6,status:'AVAILABLE'});
  const periods={validFrom:{lte:date(10)},OR:[{validTo:null},{validTo:{gt:date(10)}}]};
  assert.deepEqual(f.calls.projects[0].where,{tenantId:'tenant',employeeId:'employee',cancelledAt:null,virtualOrg:{tenantId:'tenant',type:'PROJECT',active:true},...periods});
  assert.deepEqual(f.calls.primaries[0].where,{tenantId:'tenant',employeeId:'employee',cancelledAt:null,kind:'PRIMARY',...periods});
});
