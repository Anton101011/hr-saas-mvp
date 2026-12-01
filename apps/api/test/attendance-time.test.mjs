import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,Module} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'time-tests.js'));
const source=new URL('../src/attendance/attendance-time.ts',import.meta.url);
let time={};
if(existsSync(source)){const filename=path.join(build,'attendance/attendance-time.js'),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9}}).outputText,filename);time=mod.exports;}
const call=(name,...args)=>{assert.equal(typeof time[name],'function');return time[name](...args);};
const range=(from,to,zone,now)=>{const result=call('dateRange',from,to,zone,now);return {from:result.from.toISOString(),to:result.to.toISOString()};};
test('validates canonical IANA zones without process timezone fallback',()=>{
 assert.equal(call('validateBusinessTimeZone','Asia/Shanghai'),'Asia/Shanghai');
 assert.equal(call('validateBusinessTimeZone','UTC'),'UTC');
 for(const zone of ['', 'Invalid/Zone', '+08:00'])assert.throws(()=>call('validateBusinessTimeZone',zone),e=>e.getStatus()===400);
});
test('business dates follow tenant timezone across UTC day boundaries',()=>{
 assert.equal(call('businessDate',new Date('2026-01-01T18:00:00Z'),'Asia/Shanghai'),'2026-01-02');
 assert.equal(call('businessDate',new Date('2026-01-01T01:00:00Z'),'America/Sao_Paulo'),'2025-12-31');
});
test('inclusive date ranges become half-open UTC company date intervals',()=>{
 assert.deepEqual(range('2026-01-01','2026-01-02','Asia/Shanghai'),{from:'2025-12-31T16:00:00.000Z',to:'2026-01-02T16:00:00.000Z'});
 assert.deepEqual(range('2026-01-01','2026-01-01','America/Sao_Paulo'),{from:'2026-01-01T03:00:00.000Z',to:'2026-01-02T03:00:00.000Z'});
});
test('DST days use actual first instants including missing midnight',()=>{
 assert.deepEqual(range('2026-03-08','2026-03-08','America/New_York'),{from:'2026-03-08T05:00:00.000Z',to:'2026-03-09T04:00:00.000Z'});
 assert.deepEqual(range('2026-11-01','2026-11-01','America/New_York'),{from:'2026-11-01T04:00:00.000Z',to:'2026-11-02T05:00:00.000Z'});
 assert.deepEqual(range('2018-11-04','2018-11-04','America/Sao_Paulo'),{from:'2018-11-04T03:00:00.000Z',to:'2018-11-05T02:00:00.000Z'});
});
test('defaults to latest thirty company dates and caps inclusive ranges at 366 days',()=>{
 assert.deepEqual(range(undefined,undefined,'Asia/Shanghai',new Date('2026-03-01T18:00:00Z')),{from:'2026-01-31T16:00:00.000Z',to:'2026-03-02T16:00:00.000Z'});
 assert.deepEqual(range('2024-01-01','2024-12-31','UTC'),{from:'2024-01-01T00:00:00.000Z',to:'2025-01-01T00:00:00.000Z'});
 for(const dates of [['2024-01-01','2025-01-01'],['2026-02-30','2026-03-01'],['2026-2-01','2026-03-01'],['2026-03-02','2026-03-01']])assert.throws(()=>range(...dates,'UTC'),e=>e.getStatus()===400);
});
test('timestamps require valid calendar dates and explicit timezone',()=>{
 assert.equal(call('parseTimestamp','2026-02-01T10:20:30+08:00').toISOString(),'2026-02-01T02:20:30.000Z');
 for(const value of ['2026-02-30T10:00:00Z','2026-01-01','2026-01-01T00:00:00','2026-01-01T24:00:00Z','garbage'])assert.throws(()=>call('parseTimestamp',value),e=>e.getStatus()===400);
});
test('corrections require matching saved company date and nonfuture requested time',()=>{
 const now=new Date('2026-01-02T02:00:00Z');
 call('validateRequestedCorrection','2026-01-02',new Date('2026-01-01T18:00:00Z'),'Asia/Shanghai',now);
 for(const [day,at] of [['2026-01-01','2026-01-01T18:00:00Z'],['2026-01-02','2026-01-02T03:00:00Z'],['2026-02-30','2026-01-01T18:00:00Z']])assert.throws(()=>call('validateRequestedCorrection',day,new Date(at),'Asia/Shanghai',now),e=>e.getStatus()===400);
});
