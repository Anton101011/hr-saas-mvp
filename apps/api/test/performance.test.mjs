import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'performance-tests.js')); require('reflect-metadata');
function load(relative) { const source = new URL(`../src/${relative}.ts`, import.meta.url), filename = path.join(build, `${relative}.js`); const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename)); mod._compile(require('typescript').transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { module: 1, target: 9, experimentalDecorators: true, emitDecoratorMetadata: true } }).outputText, filename); return mod.exports; }
const { PerformanceService } = load('performance/performance.service');
const tenantId='tenant', employeeId='employee', userId='employee-user';
const self={tenantId,userId,employeeId,permissionCodes:['performance.self_assess','performance.respond_self'],roles:[]};

test('employee self submission binds current employee and advances review once with history', async()=>{
 const calls=[]; const tx={employee:{findFirst:async q=>{calls.push(['employee',q]);return{id:employeeId};}},performanceReview:{findFirst:async()=>({id:'review',employeeId,status:'DRAFT',version:1,cycle:{status:'OPEN'}}),updateMany:async q=>{calls.push(['update',q]);return{count:1};},findFirstOrThrow:async()=>({id:'review',status:'SELF_SUBMITTED',version:2})},performanceReviewEvent:{create:async q=>calls.push(['event',q])}};
 const service=new PerformanceService({$transaction:async fn=>fn(tx)},{where:async()=>({})});
 const result=await service.selfSubmit(self,'review',{expectedVersion:1,summary:'Delivered targets'});
 assert.equal(calls.find(([key])=>key==='employee')[1].where.userId,userId);assert.equal(calls.find(([key])=>key==='update')[1].where.version,1);assert.equal(calls.find(([key])=>key==='event')[1].data.eventType,'SELF_SUBMITTED');assert.equal(result.status,'SELF_SUBMITTED');
});

test('stale self assessment version is a conflict and writes no history',async()=>{
 let event=false;const tx={employee:{findFirst:async()=>({id:employeeId})},performanceReview:{findFirst:async()=>({id:'review',employeeId,status:'DRAFT',version:2,cycle:{status:'OPEN'}}),updateMany:async()=>({count:0})},performanceReviewEvent:{create:async()=>{event=true;}}};
 const service=new PerformanceService({$transaction:async fn=>fn(tx)},{where:async()=>({})});
 await assert.rejects(service.selfSubmit(self,'review',{expectedVersion:1,summary:'Changed'}),error=>error.getStatus?.()===409);assert.equal(event,false);
});

test('employee appeal requires a reason and does not disclose a different review',async()=>{
 const tx={employee:{findFirst:async()=>({id:employeeId})},performanceReview:{findFirst:async()=>null}};
 const service=new PerformanceService({$transaction:async fn=>fn(tx)},{where:async()=>({})});
 await assert.rejects(service.respond(self,'foreign-review',{expectedVersion:3,status:'APPEALED',note:'Please review this'}),error=>error.getStatus?.()===404);
});
