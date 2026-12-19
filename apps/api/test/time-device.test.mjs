import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'time-device-tests.js'));require('reflect-metadata');
const A=require(path.join(build,'attendance/afd.js'));
const {TimeDeviceService}=require(path.join(build,'attendance/time-device.service.js'));

const known='52998224725', stranger='11144477735', serial='00004003650005678';
const type3=(nsr,stamp,document)=>{const body=`${String(nsr).padStart(9,'0')}3${stamp}${document.padStart(12,'0')}`;return body+A.crc16Kermit(body);};
const header=(sn=serial,cnpj='12345678000195')=>('00000000011'+cnpj).padEnd(39,' ')+'Empresa'.padEnd(150,' ')+sn.padEnd(17,' ')+''.padEnd(96,' ');
const admin={tenantId:'tenant',userId:'hr',roles:[{dataScope:'TENANT',permissionCodes:['attendance.manage']}],permissionCodes:['attendance.manage']};
const device={id:'clock',tenantId:'tenant',code:'HUB-01',kind:'REP_C',serialNumber:serial,employerDocument:'12345678000195',timeZone:'America/Sao_Paulo',lastNsr:5,active:true};

function fixture({existing=[],clock=device}={}){
  const calls=[];
  const tx={
    timeMark:{createMany:async q=>{calls.push(['createMany',q]);return{count:q.data.length};}},
    $executeRaw:async(strings,...values)=>{calls.push(['clock',values]);return 1;},
    auditLog:{findFirst:async q=>{calls.push(['issuer',q]);return{actorUserId:'issuer'};},create:async q=>{calls.push(['audit',q]);return q.data;}},
  };
  const prisma={
    timeClock:{findFirst:async q=>{calls.push(['device',q]);return clock;}},
    timeMark:{findMany:async q=>{calls.push(['known',q]);return existing;}},
    employeeTimeProfile:{findMany:async q=>{calls.push(['profiles',q]);return[{employeeId:'emp',documentNumber:known,pisNumber:null}];}},
    attendancePeriod:{findMany:async()=>[]},
    $transaction:async fn=>fn(tx),
  };
  const time={refresh:async(tenantId,ids,instants)=>{calls.push(['refresh',{tenantId,ids,instants}]);return ids.length;}};
  return{calls,service:new TimeDeviceService(prisma,time)};
}

test('AFD import: header serial picks the device; re-sends are duplicates, changed records conflicts, unknown CPFs kept', async()=>{
  const resent=type3(10,'2026-12-01T08:00:00-0300',known), tampered=type3(11,'2026-12-01T12:00:00-0300',known);
  const content=[header(),resent,tampered,type3(12,'2026-12-01T13:00:00-0300',known),type3(13,'2026-12-01T17:00:00-0300',stranger)].join('\r\n');
  const hash=line=>createHash('sha256').update(line).digest('hex');
  const f=fixture({existing:[{nsr:10,hash:hash(resent),markedAt:new Date(),document:known},{nsr:11,hash:'other',markedAt:new Date('2026-12-01T15:30:00Z'),document:known}]});
  const result=await f.service.importAfd(admin,{content});
  assert.deepEqual(f.calls.find(c=>c[0]==='device')[1].where,{tenantId:'tenant',kind:'REP_C',serialNumber:serial});
  assert.deepEqual([result.records,result.marks,result.inserted,result.duplicates,result.conflicts,result.unmatchedDocuments],[4,4,2,1,[11],1]);
  const rows=f.calls.find(c=>c[0]==='createMany')[1].data;
  assert.deepEqual(rows.map(r=>[r.nsr,r.employeeId,r.document,r.warnings,r.source,r.online,r.idempotencyKey]),[[12,'emp',known,[],'DEVICE',false,'device:clock:12'],[13,null,stranger,['UNKNOWN_EMPLOYEE'],'DEVICE',false,'device:clock:13']]);
  assert.equal(f.calls.find(c=>c[0]==='createMany')[1].skipDuplicates,true);
  assert.deepEqual(result.warnings,[{code:'NSR_GAP',from:6,to:9}]);
  assert.deepEqual(f.calls.find(c=>c[0]==='clock')[1],[13,'clock']);
  assert.equal(f.calls.find(c=>c[0]==='audit')[1].data.actorUserId,'hr');
  const refresh=f.calls.find(c=>c[0]==='refresh')[1];assert.deepEqual(refresh.ids,['emp']);assert.equal(refresh.instants.length,1);
});

test('AFD import refuses a foreign device file, another employer, an unknown device and a non tenant-wide manager', async()=>{
  const line=type3(6,'2026-12-01T08:00:00-0300',known);
  await assert.rejects(fixture().service.importAfd(admin,{content:[header('OTHER-SERIAL'),line].join('\n'),timeClockId:'clock'}),e=>e.getStatus()===400);
  await assert.rejects(fixture().service.importAfd(admin,{content:[header(serial,'99888777000100'),line].join('\n')}),e=>e.getStatus()===400);
  await assert.rejects(fixture({clock:null}).service.importAfd(admin,{content:[header(),line].join('\n')}),e=>e.getStatus()===404);
  await assert.rejects(fixture().service.importAfd({...admin,roles:[{dataScope:'ORG_UNIT',permissionCodes:['attendance.manage']}]},{content:line}),e=>e.getStatus()===403);
});

test('device push: token authenticates, marks are online, future marks rejected, audit goes to the token issuer', async()=>{
  await assert.rejects(fixture().service.push(undefined,{records:[]}),e=>e.getStatus()===401);
  await assert.rejects(fixture().service.push('short',{records:[]}),e=>e.getStatus()===401);
  await assert.rejects(fixture({clock:null}).service.push('x'.repeat(43),{records:[]}),e=>e.getStatus()===401);
  await assert.rejects(fixture({clock:{...device,active:false}}).service.push('x'.repeat(43),{records:[]}),e=>e.getStatus()===401);
  const f=fixture(), token='t'.repeat(43);
  const result=await f.service.push(token,{records:[type3(6,'2026-12-01T08:00:00-0300',known),type3(7,'2099-01-01T08:00:00-0300',known)]});
  assert.equal(f.calls.find(c=>c[0]==='device')[1].where.pushTokenHash,createHash('sha256').update(token).digest('hex'));
  assert.deepEqual([result.inserted,result.rejected],[1,[{line:2,code:'BAD_DATE'}]]);
  assert.equal(f.calls.find(c=>c[0]==='createMany')[1].data[0].online,true);
  assert.equal(f.calls.find(c=>c[0]==='audit')[1].data.actorUserId,'issuer');
  assert.equal(f.calls.find(c=>c[0]==='audit')[1].data.action,'time.device.push');
});

test('a break in the file NSR sequence is a warning: its marks are kept, nothing is reported as rejected', async()=>{
  const f=fixture({clock:{...device,lastNsr:0}});
  const result=await f.service.importAfd(admin,{content:[header(),type3(1,'2026-12-01T08:00:00-0300',known),type3(3,'2026-12-01T12:00:00-0300',known)].join('\n')});
  assert.deepEqual([result.inserted,result.rejected,result.warnings],[2,[],[{code:'NSR_SEQUENCE',count:1}]]);
});
