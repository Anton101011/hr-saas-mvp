import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'time-timesheet-tests.js'));require('reflect-metadata');
const {TimeTimesheetService,timesheetHash}=require(path.join(build,'attendance/time-timesheet.service.js'));

const period={id:'p1',code:'2026-11',startDate:new Date('2026-11-01T00:00:00Z'),endDate:new Date('2026-11-30T00:00:00Z'),status:'CLOSED'};
const row=(employeeId,day,status='NORMAL',worked=480)=>({employeeId,workDate:new Date(`2026-11-${day}T00:00:00Z`),status,workedMinutes:worked});
const publicDay=r=>({workDate:r.workDate.toISOString().slice(0,10),status:r.status,firstMarkAt:null,lastMarkAt:null,markCount:2,workedMinutes:r.workedMinutes,overtimeMinutes:0,nightReducedMinutes:0,restDayWorkMinutes:0,absenceMinutes:r.status==='ABSENT'?480:0,lateMinutes:0,earlyLeaveMinutes:0,interjornadaDeficitMinutes:0,suppressedBreakMinutes:0,nightMinutes:0});
const me={tenantId:'t',userId:'u1',employeeId:'e1',roles:[]};

function fixture({periods=[period],days=[row('e1','03'),row('e1','04','ABSENT')],acks=[],recentReminder=null}={}){
  const calls=[];
  const tx={timesheetAck:{upsert:async q=>{calls.push(['upsert',q]);}},auditLog:{create:async q=>{calls.push(['audit',q]);},findFirst:async q=>{calls.push(['recent',q]);return recentReminder;}},user:{findMany:async q=>{calls.push(['users',q]);return [{id:'u2',uiLocale:'ZH_CN'}];}},notification:{create:async q=>{calls.push(['notify',q]);},createMany:async q=>{calls.push(['notifyMany',q]);}}};
  const prisma={
    attendancePeriod:{findMany:async()=>periods,findFirst:async q=>periods.find(p=>p.id===q.where.id)??null},
    attendanceDay:{findMany:async q=>days.filter(d=>!q.where.employeeId||d.employeeId===q.where.employeeId)},
    timesheetAck:{findMany:async()=>acks},
    employee:{findMany:async()=>[{id:'e1',employeeNo:'001',fullName:'Ana'},{id:'e2',employeeNo:'002',fullName:'Bia'},{id:'e3',employeeNo:'003',fullName:'Caio'}]},
    $transaction:async fn=>fn(tx),
  };
  const scopes={where:async()=>({})};
  return{calls,service:new TimeTimesheetService(prisma,{publicDay},scopes)};
}
const hashOf=days=>timesheetHash('2026-11',days.map(publicDay));

test('timesheet: the employee sees closed periods with totals, a content hash and a stale flag after changes', async()=>{
  const days=[row('e1','03'),row('e1','04','ABSENT')];
  const fresh=await fixture({acks:[{periodId:'p1',agreed:true,comment:null,ackedAt:new Date(),contentHash:hashOf(days)}]}).service.mine(me);
  assert.equal(fresh.items.length,1);
  assert.equal(fresh.items[0].summary.absentDays,1);
  assert.equal(fresh.items[0].contentHash,hashOf(days));
  assert.equal(fresh.items[0].ack.stale,false);
  const changed=await fixture({acks:[{periodId:'p1',agreed:true,comment:null,ackedAt:new Date(),contentHash:'old'}]}).service.mine(me);
  assert.equal(changed.items[0].ack.stale,true);
  assert.deepEqual(await fixture().service.mine({...me,employeeId:null}),{linked:false,items:[]});
  assert.equal((await fixture({days:[]}).service.mine(me)).items.length,0);
});

test('timesheet ack: closed periods only, dispute needs a reason, the shown hash must match; audited', async()=>{
  const hash=hashOf([row('e1','03'),row('e1','04','ABSENT')]);
  await assert.rejects(fixture().service.acknowledge(me,'p1',{agreed:false,comment:'no',contentHash:hash}),e=>e.getStatus()===400);
  await assert.rejects(fixture({periods:[{...period,status:'OPEN'}]}).service.acknowledge(me,'p1',{agreed:true,contentHash:hash}),e=>e.getStatus()===409);
  await assert.rejects(fixture().service.acknowledge(me,'p1',{agreed:true,contentHash:'f'.repeat(64)}),e=>e.getStatus()===409);
  await assert.rejects(fixture().service.acknowledge(me,'missing',{agreed:true,contentHash:hash}),e=>e.getStatus()===404);
  await assert.rejects(fixture().service.acknowledge({...me,employeeId:null},'p1',{agreed:true,contentHash:hash}),e=>e.getStatus()===403);
  const f=fixture();
  const result=await f.service.acknowledge(me,'p1',{agreed:false,comment:'  Dia 04 eu trabalhei  ',contentHash:hash},'Mozilla');
  assert.deepEqual([result.agreed,result.comment,result.stale],[false,'Dia 04 eu trabalhei',false]);
  const upsert=f.calls.find(c=>c[0]==='upsert')[1];
  assert.deepEqual(upsert.where,{tenantId_periodId_employeeId:{tenantId:'t',periodId:'p1',employeeId:'e1'}});
  assert.equal(upsert.create.contentHash,hash);assert.equal(upsert.create.userAgent,'Mozilla');
  assert.equal(f.calls.find(c=>c[0]==='audit')[1].data.action,'time.timesheet.dispute');
});

test('timesheet status for HR: disputes first, stale and pending counted, agreed last', async()=>{
  const days=[row('e1','03'),row('e2','03'),row('e3','03')];
  const acks=[{employeeId:'e1',agreed:true,comment:null,ackedAt:new Date('2026-12-02T10:00:00Z'),contentHash:hashOf([row('e1','03')])},{employeeId:'e2',agreed:false,comment:'Faltou hora extra',ackedAt:new Date('2026-12-02T11:00:00Z'),contentHash:hashOf([row('e2','03')])}];
  const status=await fixture({days,acks}).service.status({...me,roles:[{dataScope:'TENANT',permissionCodes:['attendance.read']}]},'p1');
  assert.deepEqual(status.counts,{employees:3,agreed:1,disputed:1,stale:0,pending:1});
  assert.deepEqual(status.items.map(i=>[i.employee.employeeNo,i.state]),[['002','DISPUTED'],['003','PENDING'],['001','AGREED']]);
  assert.equal(status.items[0].comment,'Faltou hora extra');
  const stale=await fixture({days,acks:[{...acks[0],contentHash:'x'}]}).service.status(me,'p1');
  assert.equal(stale.counts.stale,1);
  // A large period: counts stay complete while the list can be narrowed to one state.
  const agreedOnly=await fixture({days,acks}).service.status(me,'p1','AGREED');
  assert.deepEqual(agreedOnly.items.map(i=>i.employee.employeeNo),['001']);assert.equal(agreedOnly.counts.employees,3);
  await assert.rejects(fixture({days,acks}).service.status(me,'p1','BOGUS'),e=>e.getStatus()===400);
});

test('timesheet: reminders go only to pending or stale employees, never to disputes or agreements', async()=>{
  const days=[row('e1','03'),row('e2','03'),row('e3','03')];
  const {service,calls}=fixture({days,acks:[{periodId:'p1',employeeId:'e2',agreed:false,comment:'errado',ackedAt:new Date(),contentHash:timesheetHash('2026-11',[row('e2','03')].map(publicDay))},{periodId:'p1',employeeId:'e3',agreed:true,comment:null,ackedAt:new Date(),contentHash:'old'}]});
  const result=await service.remind(me,'p1');
  assert.equal(result.notified,1);
  const query=calls.find(c=>c[0]==='users')[1];
  assert.deepEqual(query.where.employee.id.in.sort(),['e1','e3'],'e1 pending, e3 stale; e2 disputed is left to HR');
  const sent=calls.find(c=>c[0]==='notify')[1].data;
  assert.equal(sent.eventType,'TIMESHEET_READY');assert.equal(sent.title,'提醒：请确认考勤月报');
  assert.ok(calls.some(c=>c[0]==='audit'&&c[1].data.action==='time.timesheet.remind'));
  await assert.rejects(fixture({periods:[{...period,status:'OPEN'}]}).service.remind(me,'p1'),/closed/);
  await assert.rejects(fixture({days,recentReminder:{createdAt:new Date()}}).service.remind(me,'p1'),/already sent/,'at most one reminder every 12 hours');
});