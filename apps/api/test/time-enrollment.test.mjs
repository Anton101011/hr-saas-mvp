import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'time-enrollment-tests.js'));require('reflect-metadata');
const {TimeEnrollmentService}=require(path.join(build,'attendance/time-enrollment.service.js'));
const {TimeTotvsService}=require(path.join(build,'attendance/time-totvs.service.js'));
const {totvsFile,totvsHours}=require(path.join(build,'attendance/totvs-export.js'));
const agent=await import(pathToFileURL(path.resolve(import.meta.dirname,'../../../scripts/controlid-agent.mjs')).href);

const token='t'.repeat(43);
const units=[{id:'br',parentId:null},{id:'sp',parentId:'br'},{id:'sp-a',parentId:'sp'},{id:'sp-b',parentId:'sp'},{id:'sp-a1',parentId:'sp-a'}];
const device={id:'clock',tenantId:'tenant',code:'SP-01',orgUnitId:'sp',timeZone:'America/Sao_Paulo',lastNsr:41,active:true};
const emp=(id,no,cpf,photo=null)=>({id,employeeNo:no,fullName:`Name ${no}`,timeProfile:cpf===undefined?null:{documentNumber:cpf,pisNumber:null},facePhoto:photo?{sha256:photo}:null});
const hr={tenantId:'tenant',userId:'hr',employeeId:'hr-emp',roles:[{dataScope:'TENANT',permissionCodes:['attendance.manage']}]};
const self={tenantId:'tenant',userId:'u1',employeeId:'e1',roles:[{dataScope:'SELF',permissionCodes:['attendance.punch']}]};

function fixture({clock=device,employees=[],photo=null}={}){
  const calls=[];
  const tx={employeeFacePhoto:{upsert:async q=>{calls.push(['upsert',q]);},deleteMany:async q=>{calls.push(['delete',q]);return{count:1};}},auditLog:{create:async q=>{calls.push(['audit',q]);}}};
  const prisma={
    timeClock:{findFirst:async q=>{calls.push(['device',q]);return clock;},findMany:async()=>[{orgUnitId:'sp'},{orgUnitId:'sp-b'}],update:async q=>{calls.push(['seen',q]);}},
    orgUnit:{findMany:async()=>units},
    employee:{findMany:async q=>{calls.push(['employees',q]);return employees;},findFirst:async()=>({id:'e1'})},
    employeeFacePhoto:{findFirst:async q=>{calls.push(['photo',q]);return photo;}},
    $transaction:async fn=>fn(tx),
  };
  return{calls,service:new TimeEnrollmentService(prisma)};
}

test('roster: the branch and its sub-units without own devices; bad or duplicate CPFs are listed, not enrolled', async()=>{
  const f=fixture({employees:[emp('e1','001','529.982.247-25','abc'),emp('e2','002','123'),emp('e3','003','52998224725'),emp('e4','004')]});
  const roster=await f.service.roster(token);
  assert.equal(f.calls.find(c=>c[0]==='device')[1].where.pushTokenHash,createHash('sha256').update(token).digest('hex'));
  const where=f.calls.find(c=>c[0]==='employees')[1].where;
  assert.deepEqual(new Set(where.orgUnitId.in),new Set(['sp','sp-a','sp-a1']));
  assert.deepEqual(where.OR[0],{status:{in:['ACTIVE','PENDING_EXIT']}});
  assert.equal(where.OR[1].status,'PRE_ONBOARDING');
  assert.deepEqual(roster.users,[{cpf:'52998224725',pis:null,name:'Name 001',registration:'001',photo:'abc'}]);
  assert.deepEqual(roster.missingCpf.map(m=>m.registration),['002','003','004']);
  assert.equal(roster.lastNsr,41);
  assert.ok(f.calls.some(c=>c[0]==='seen'));
});

test('roster: unbound device enrolls nobody; unknown, short or inactive tokens are refused', async()=>{
  assert.deepEqual((await fixture({clock:{...device,orgUnitId:null}}).service.roster(token)).users,[]);
  await assert.rejects(fixture().service.roster(undefined),e=>e.getStatus()===401);
  await assert.rejects(fixture().service.roster('short'),e=>e.getStatus()===401);
  await assert.rejects(fixture({clock:null}).service.roster(token),e=>e.getStatus()===401);
  await assert.rejects(fixture({clock:{...device,active:false}}).service.roster(token),e=>e.getStatus()===401);
});

test('device photo: only for a CPF enrolled on that device', async()=>{
  const employees=[emp('e1','001','52998224725','abc')];
  await assert.rejects(fixture({employees}).service.photo(token,'1234'),e=>e.getStatus()===400);
  await assert.rejects(fixture({employees,photo:{image:Buffer.from([1]),sha256:'abc'}}).service.photo(token,'11144477735'),e=>e.getStatus()===404);
  const f=fixture({employees,photo:{image:Buffer.from([1,2,3]),sha256:'abc'}});
  assert.deepEqual(await f.service.photo(token,'52998224725'),{cpf:'52998224725',sha256:'abc',jpeg:'AQID'});
  assert.equal(f.calls.find(c=>c[0]==='photo')[1].where.employeeId,'e1');
});

test('face photo: consent and JPEG required; self or tenant-wide HR only; audited', async()=>{
  const jpeg=Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.alloc(2000)]).toString('base64');
  await assert.rejects(fixture().service.savePhoto(self,'e1',{jpeg,consent:false}),e=>e.getStatus()===400);
  await assert.rejects(fixture().service.savePhoto(self,'e1',{jpeg:Buffer.alloc(2000).toString('base64'),consent:true}),e=>e.getStatus()===400);
  await assert.rejects(fixture().service.savePhoto(self,'e2',{jpeg,consent:true}),e=>e.getStatus()===403);
  const f=fixture();
  const saved=await f.service.savePhoto(self,'e1',{jpeg,consent:true});
  assert.equal(saved.bytes,2003);
  assert.equal(f.calls.find(c=>c[0]==='upsert')[1].create.uploadedByUserId,'u1');
  assert.equal(f.calls.find(c=>c[0]==='audit')[1].data.action,'time.face_photo.save');
  assert.ok(await fixture().service.savePhoto(hr,'e2',{jpeg,consent:true}));
  assert.deepEqual(await fixture().service.deletePhoto(hr,'e2'),{deleted:true});
});

const item={employeeNo:'000123',orgUnitCodes:['sp-a','sp','br'],payOvertimeMinutes:150,payOvertimeTier2Minutes:30,payRestDayMinutes:0,nightReducedMinutes:525,unpaidShortfallMinutes:45,absentDays:1,dsrLossWeeks:1,interjornadaDeficitMinutes:0,suppressedBreakMinutes:0};
const codes={OVERTIME_50:'105',OVERTIME_100:'106',NIGHT:'107',SHORTFALL:'410',ABSENT_DAYS:'411',DSR_LOSS:'412'};

test('TOTVS file: nearest mapped branch, centesimal or sexagesimal hours, days as counts, unmapped totals reported', ()=>{
  assert.equal(totvsHours(750,'DECIMAL'),'12,50');assert.equal(totvsHours(750,'SEXAGESIMAL'),'12:30');assert.equal(totvsHours(20,'DECIMAL'),'0,33');
  const file=totvsFile([item],{codes,branches:{sp:'0102',br:'0101'},defaultBranch:'01',hoursFormat:'DECIMAL'},'2026-11-30');
  assert.equal(file.content,['0102;000123;105;2,00;0,00;30/11/2026','0102;000123;106;0,50;0,00;30/11/2026','0102;000123;107;8,75;0,00;30/11/2026','0102;000123;410;0,75;0,00;30/11/2026','0102;000123;411;1;0,00;30/11/2026','0102;000123;412;1;0,00;30/11/2026',''].join('\r\n'));
  assert.deepEqual(file.unmapped,[]);
  const partial=totvsFile([{...item,orgUnitCodes:['x']}],{codes:{OVERTIME_50:'105'},branches:{},defaultBranch:'01',hoursFormat:'SEXAGESIMAL'},'2026-11-30');
  assert.ok(partial.content.startsWith('01;000123;105;2:00;'));
  assert.deepEqual(partial.unmapped,['OVERTIME_100','NIGHT','SHORTFALL','ABSENT_DAYS','DSR_LOSS']);
});

test('TOTVS export: closed periods only, every total mapped, then the period is marked exported', async()=>{
  const make=(status,layout={codes})=>{
    const calls=[];
    const prisma={timePayrollLayout:{findUnique:async()=>({system:'PROTHEUS',branches:{},defaultBranch:'01',hoursFormat:'DECIMAL',version:1,...layout})},employee:{findMany:async()=>[{id:'e1',orgUnitId:'sp-a'}]},orgUnit:{findMany:async()=>[{id:'sp-a',parentId:null,code:'SPA'}]}};
    const time={periodSummary:async(actor,id,mark)=>{calls.push(mark);return{period:{code:'2026-11',endDate:'2026-11-30',status},items:[{...item,employee:{id:'e1',employeeNo:'000123'}}]};}};
    return{calls,service:new TimeTotvsService(prisma,time)};
  };
  await assert.rejects(make('OPEN').service.export(hr,'p'),e=>e.getStatus()===409);
  await assert.rejects(make('CLOSED',{codes:{OVERTIME_50:'105'}}).service.export(hr,'p'),e=>e.getStatus()===400&&/NIGHT/.test(e.message));
  const ok=make('CLOSED');
  const file=await ok.service.export(hr,'p');
  assert.equal(file.filename,'totvs-protheus-2026-11.txt');assert.equal(file.lines,6);
  assert.deepEqual(ok.calls,[false,true]);
});

test('Control iD agent: diff by CPF, photo only when changed, AFD from the next NSR pushed in chunks', async()=>{
  const roster={clockCode:'SP-01',lastNsr:41,missingCpf:[],users:[{cpf:'52998224725',pis:null,name:'Ana',registration:'001',photo:'h1'},{cpf:'11144477735',pis:null,name:'Bia',registration:'002',photo:null}]};
  const deviceUsers=[{cpf:11144477735,name:'Bia Old',registration:'002',pis:0},{cpf:39053344705,name:'Gone',registration:'009',pis:0}];
  assert.deepEqual(agent.plan(roster,deviceUsers,{}),{add:[{cpf:52998224725,pis:0,name:'Ana',registration:'001'}],update:[{cpf:11144477735,pis:0,name:'Bia',registration:'002'}],remove:['39053344705'],photos:['52998224725']});
  assert.deepEqual(agent.plan(roster,deviceUsers,{'52998224725':'h1'}).photos,[]);
  const calls=[];
  const client={users:async()=>deviceUsers,add:async u=>calls.push(['add',u]),update:async u=>calls.push(['update',u]),remove:async c=>calls.push(['remove',c]),photo:async(cpf,jpeg)=>calls.push(['photo',cpf,jpeg]),afd:async nsr=>{calls.push(['afd',nsr]);return'000000042line\r\n000000043line\r\n';}};
  const http=async(url,init={})=>{calls.push(['http',url.replace('https://hr/api/v1',''),init.headers?.['x-device-token']]);const body=url.endsWith('/roster')?roster:url.includes('/photos/')?{sha256:'h1',jpeg:'QQ=='}:{inserted:JSON.parse(init.body).records.length};return{ok:true,json:async()=>body};};
  const state={};
  const result=await agent.syncDevice('https://hr/api/v1',{token:'tok'},state,http,client);
  assert.deepEqual(result,{clockCode:'SP-01',added:1,updated:1,removed:1,photos:1,missingCpf:0,inserted:2});
  assert.deepEqual(calls.find(c=>c[0]==='afd'),['afd',42]);
  assert.deepEqual(calls.find(c=>c[0]==='photo'),['photo','52998224725','QQ==']);
  assert.ok(calls.filter(c=>c[0]==='http').every(c=>c[2]==='tok'));
  assert.deepEqual(state,{'SP-01':{'52998224725':'h1'}});
});

test('Control iD client: logs in once, sends the session, logs in again after a 401', async()=>{
  const seen=[];let expired=true;
  const http=async(url,init)=>{seen.push(url);
    if(url.endsWith('/login.fcgi'))return{ok:true,status:200,json:async()=>({session:`s${seen.length}`})};
    if(url.includes('load_users')&&expired){expired=false;return{ok:false,status:401};}
    return{ok:true,status:200,json:async()=>({users:[]}),text:async()=>'AFD'};};
  const client=agent.controlId({host:'http://10.0.0.20',login:'admin',password:'p'},http);
  assert.deepEqual(await client.users(),[]);
  assert.equal(await client.afd(1),'AFD');
  assert.deepEqual(seen,['http://10.0.0.20/login.fcgi','http://10.0.0.20/load_users.fcgi?session=s1','http://10.0.0.20/login.fcgi','http://10.0.0.20/load_users.fcgi?session=s3','http://10.0.0.20/get_afd.fcgi?session=s3']);
});
