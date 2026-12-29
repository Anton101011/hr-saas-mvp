import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'time-exceptions-tests.js'));require('reflect-metadata');
const {TimeExceptionsService,suggestMark}=require(path.join(build,'attendance/time-exceptions.service.js'));
const {BadRequestException,ConflictException}=require('@nestjs/common');

const at=s=>new Date(s);
const shift={start:at('2026-12-10T11:00:00Z'),end:at('2026-12-10T20:00:00Z')};
const now=at('2026-12-20T00:00:00Z');

test('exceptions: the suggested mark is the scheduled end for a lone entry and the start for a lone exit', ()=>{
  assert.equal(suggestMark(shift,[at('2026-12-10T11:05:00Z')],now).toISOString(),'2026-12-10T20:00:00.000Z');
  assert.equal(suggestMark(shift,[at('2026-12-10T19:58:00Z')],now).toISOString(),'2026-12-10T11:00:00.000Z');
  // entry, lunch out, lunch in: the exit is missing
  assert.equal(suggestMark(shift,[at('2026-12-10T11:00:00Z'),at('2026-12-10T15:00:00Z'),at('2026-12-10T16:00:00Z')],now).toISOString(),'2026-12-10T20:00:00.000Z');
  assert.equal(suggestMark(shift,[at('2026-12-10T11:00:00Z'),at('2026-12-10T20:00:00Z')],now),null,'even days need no mark');
  assert.equal(suggestMark(null,[at('2026-12-10T11:00:00Z')],now),null,'no shift, no guess');
  assert.equal(suggestMark(shift,[at('2026-12-10T11:00:00Z')],at('2026-12-10T15:00:00Z')),null,'never suggests the future');
});

function fixture({days=[],marks=[],groups=[]}={}){
  const seen={};
  const prisma={
    tenant:{findUnique:async()=>({businessTimeZone:'America/Sao_Paulo'})},
    attendanceDay:{findMany:async q=>{seen.where=q.where;seen.orderBy=q.orderBy;return days;},count:async()=>days.length,groupBy:async()=>groups},
    timeMark:{findMany:async q=>{seen.markQuery=q;return marks;}},
    shiftDefinition:{findMany:async()=>[{id:'s1',startTime:'08:00',endTime:'17:00',breakMinutes:60}]},
  };
  const time={tenantZone:async()=>'America/Sao_Paulo',publicDay:r=>({workDate:r.workDate.toISOString().slice(0,10),status:r.status,markCount:r.markCount}),adjustMark:async(actor,input)=>{if(input.employeeId==='closed')throw new ConflictException('The mark falls in a closed period');if(input.employeeId==='boom')throw new Error('db down');return{id:'m'};}};
  return{seen,service:new TimeExceptionsService(prisma,time,{where:async()=>({})})};
}
const actor={tenantId:'t',userId:'u',roles:[]};
const day=(id,status,marks)=>({employeeId:id,workDate:new Date('2026-12-10T00:00:00Z'),dayType:'WORK',shiftId:'s1',status,markCount:marks.length,firstMarkAt:marks[0]??null,lastMarkAt:marks.at(-1)??null,employee:{id,employeeNo:id,fullName:`N ${id}`,timeProfile:null}});

test('exceptions: the inbox lists exception days with their marks, a suggestion and counts per status', async()=>{
  const entry=at('2026-12-10T11:02:00Z');
  const {service,seen}=fixture({days:[day('e1','MISSING_MARK',[entry]),day('e2','ABSENT',[])],marks:[{id:'k1',employeeId:'e1',markedAt:entry,source:'DEVICE',nsr:7},{id:'k2',employeeId:'e3',markedAt:entry,source:'DEVICE',nsr:8}],groups:[{status:'MISSING_MARK',_count:{_all:1}},{status:'ABSENT',_count:{_all:1}}]});
  const result=await service.inbox(actor,{from:'2026-12-01',to:'2026-12-15'});
  assert.deepEqual(seen.where.status,{in:['MISSING_MARK','ABSENT','IRREGULAR']});
  assert.deepEqual(seen.orderBy[0],{status:'desc'});
  assert.deepEqual(result.counts,{MISSING_MARK:1,ABSENT:1,IRREGULAR:0});
  assert.deepEqual(result.items[0].marks.map(m=>m.id),['k1'],'only the employee\'s own marks of that day');
  assert.equal(result.items[0].suggestedMarkAt,'2026-12-10T20:00:00.000Z','08:00-17:00 in São Paulo, exit missing');
  assert.deepEqual(result.items[0].shift,{startTime:'08:00',endTime:'17:00'});
  assert.equal(result.items[1].suggestedMarkAt,null,'absences are justified, not invented');
  await assert.rejects(service.inbox(actor,{status:'NORMAL'}),BadRequestException);
});

test('exceptions: bulk resolve applies each mark and reports per-item failures without stopping', async()=>{
  const {service}=fixture();
  const result=await service.resolve(actor,{reason:' esqueceu de bater ',items:[{employeeId:'e1',markedAt:'2026-12-10T17:00:00-03:00'},{employeeId:'closed',markedAt:'2026-12-10T17:00:00-03:00'}]});
  assert.equal(result.applied,1);assert.equal(result.failed,1);
  assert.equal(result.results[1].error,'The mark falls in a closed period');
  await assert.rejects(service.resolve(actor,{reason:'x',items:[{employeeId:'boom',markedAt:'2026-12-10T17:00:00-03:00'}]}),/db down/,'unexpected errors still surface');
});
