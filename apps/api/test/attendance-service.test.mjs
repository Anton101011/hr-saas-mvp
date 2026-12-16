import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'test-loader.js'));require('reflect-metadata');
function sourceModule(relative,overrides={}){
 const filename=path.join(build,relative.replace(/\.ts$/,'.js')),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));
 const original=mod.require.bind(mod);mod.require=id=>overrides[id]??original(id);
 const source=new URL(`../src/${relative}`,import.meta.url);if(!existsSync(source))return{};
 mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);return mod.exports;
}
const times=sourceModule('attendance/attendance-time.ts');
const exports=sourceModule('attendance/attendance.service.ts',{'./attendance-time':times});
const id='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const actor={tenantId:'tenant',userId:'self',employeeId:id,roles:[{dataScope:'TENANT',permissionCodes:['organization.update','leave.read','leave.create','attendance.read','attendance.correct','attendance.punch']}],permissionCodes:['organization.update','leave.read','leave.create','attendance.read','attendance.correct','attendance.punch']};
const employee={id,employeeNo:'E1',fullName:'Employee',orgUnitId:'org',positionId:'position',phone:'PRIVATE_PHONE'};
const now=new Date(), requestedAt=new Date(now.getTime()-3600000),day=requestedAt.toISOString().slice(0,10);
const punch={id:other,type:'IN',source:'SELF_SERVICE',idempotencyKey:other,occurredAt:now,recordedAt:now,workDate:new Date(`${now.toISOString().slice(0,10)}T00:00:00Z`),businessTimeZone:'UTC',employee};
const leave={id:other,employeeId:id,leaveTypeId:other,leaveTypeNameSnapshot:'Frozen leave',leaveType:{id:other,name:'Renamed leave'},startAt:new Date('2090-01-01Z'),endAt:new Date('2090-01-02Z'),reason:'Leave reason',status:'PENDING',workflowId:'workflow',createdAt:now,employee};
const correction={id:other,employeeId:id,workDate:new Date(`${day}T00:00:00Z`),punchType:'IN',requestedAt,businessTimeZone:'UTC',reason:'Missing punch',status:'PENDING',workflowId:'workflow',createdAt:now,employee};
function fixture(){
 assert.equal(typeof exports.AttendanceService,'function');
 const calls=[],writes=[];let settings={businessTimeZone:'UTC',attendanceSettingsVersion:1};
 const save=(kind,base)=>async q=>{writes.push([kind,q]);return{...base,...q.data};};
 const tx={
  tenant:{findUnique:async()=>settings,updateMany:async q=>{writes.push(['settings',q]);return{count:1};}},
  employee:{findFirst:async q=>{calls.push(['selfEmployee',q]);return employee;}},
  leaveType:{findMany:async q=>{calls.push(['types',q]);return[{id:other,code:'ANNUAL',name:'Annual',active:true,version:1}];},findFirst:async q=>{calls.push(['type',q]);return{id:other,code:'ANNUAL',name:'Annual',active:true,version:1};},findFirstOrThrow:async()=>({id:other,code:'ANNUAL',name:'Annual',active:true,version:2}),create:save('typeCreate',{id:other,active:true,version:1}),updateMany:async q=>{writes.push(['typeUpdate',q]);return{count:1};}},
  leavePolicyVersion:{findMany:async()=>[{id:'policy',scopeType:'TENANT',scopeId:null,status:'PUBLISHED',effectiveFrom:new Date('2020-01-01Z'),effectiveTo:null,unit:'WORKDAY',minimumNoticeMinutes:0,maximumConsecutiveUnits:null,allowOverlap:false,requireSufficientBalance:false,calendarVersion:{id:'calendar',effectiveFrom:new Date('2020-01-01Z'),effectiveTo:null,timeZone:'UTC',workWeekDays:[0,1,2,3,4,5,6],dayStart:'00:00',dayEnd:'23:59',breakStart:null,breakEnd:null,holidays:[]}}]},
  leaveBalanceEntry:{findFirst:async()=>null,create:save('balanceCreate',{})},
  attendancePunch:{findFirst:async q=>{calls.push(['punchFind',q]);return null;},findMany:async q=>{calls.push(['punchList',q]);return[punch];},count:async q=>{calls.push(['punchCount',q]);return 1;},create:save('punchCreate',punch)},
  leaveRequest:{findFirst:async q=>{calls.push(['leaveFind',q]);return q.where.startAt?null:leave;},findMany:async q=>{calls.push(['leaveList',q]);return[leave];},count:async()=>1,create:save('leaveCreate',leave),update:save('leaveUpdate',leave),updateMany:async q=>{writes.push(['leaveClaim',q]);return{count:1};}},
  attendanceCorrection:{findFirst:async q=>{calls.push(['correctionFind',q]);return q.where.status==='PENDING'?null:correction;},findMany:async q=>{calls.push(['correctionList',q]);return[correction];},count:async()=>1,create:save('correctionCreate',correction),update:save('correctionUpdate',correction),updateMany:async q=>{writes.push(['correctionClaim',q]);return{count:1};}},
  auditLog:{create:async q=>{writes.push(['audit',q]);return q.data;}},
 };
 const prisma={$transaction:async(fn,options)=>{calls.push(['transaction',options]);return fn(tx);},tenant:tx.tenant};
 const scopes={where:async(a,permission)=>{calls.push(['scope',{actor:a,permission}]);return{tenantId:a.tenantId,OR:[{id}]};}};
 const workflows={startInTransaction:async(client,a,type,businessId)=>{assert.equal(client,tx);calls.push(['start',{type,businessId}]);return{id:'workflow'};},withdrawInTransaction:async(client,a,type,businessId,workflowId)=>{assert.equal(client,tx);writes.push(['withdraw',{type,businessId,workflowId}]);}};
 return{tx,prisma,scopes,workflows,calls,writes,service:new exports.AttendanceService(prisma,scopes,workflows)};
}
test('leave balance statements fetch the named actor and retain source references for auditing',async()=>{
 const f=fixture(),queries=[];
 f.tx.employee.findFirst=async()=>employee;
 f.tx.leaveBalanceEntry={groupBy:async()=>[],findMany:async q=>{queries.push(q);return[];},count:async()=>0};
 const result=await f.service.leaveBalances(actor,id,{page:'3',pageSize:'25'});
 assert.deepEqual(queries[0].include.actor,{select:{displayName:true}});
 assert.deepEqual(queries[0].include.leaveType,{select:{code:true,name:true,unit:true}});
 assert.deepEqual(queries[0].where,{tenantId:'tenant',employeeId:id});
 assert.equal(queries[0].skip,50);assert.equal(queries[0].take,25);assert.equal(result.entriesPage,3);assert.equal(result.entriesPageSize,25);
 assert.equal(f.calls.find(([kind])=>kind==='transaction')[1].isolationLevel,'RepeatableRead');
});
test('settings version CAS and leave-type writes require same-grant HQ permission',async()=>{
 const f=fixture();assert.deepEqual(await f.service.settings(actor),{timeZone:'UTC',version:1});
 await assert.rejects(f.service.updateSettings({...actor,roles:[{dataScope:'SELF',permissionCodes:['organization.update']},{dataScope:'TENANT',permissionCodes:['hc.read']}]},{expectedVersion:1,timeZone:'UTC'}),e=>e.getStatus()===403);
 assert.deepEqual(await f.service.updateSettings(actor,{expectedVersion:1,timeZone:'America/Sao_Paulo'}),{timeZone:'America/Sao_Paulo',version:2});
 assert.equal(f.writes.find(([k])=>k==='settings')[1].where.attendanceSettingsVersion,1);
 f.tx.tenant.updateMany=async()=>({count:0});await assert.rejects(f.service.updateSettings(actor,{expectedVersion:1,timeZone:'UTC'}),e=>e.getStatus()===409);
 await assert.rejects(f.service.updateSettings(actor,{expectedVersion:1,timeZone:'invalid/zone'}),e=>e.getStatus()===400);
});
test('leave types allow an eligible read action, gate inactive and freeze stable codes on updates',async()=>{
 const f=fixture();await f.service.leaveTypes({...actor,roles:[],permissionCodes:['attendance.correct']},{});
 assert.equal(f.calls.find(([k])=>k==='types')[1].where.active,true);
 await assert.rejects(f.service.leaveTypes({...actor,roles:[],permissionCodes:['attendance.correct']},{includeInactive:'true'}),e=>e.getStatus()===403);
 await assert.rejects(f.service.leaveTypes({...actor,roles:[],permissionCodes:[]},{}),e=>e.getStatus()===403);
 await f.service.createLeaveType(actor,{code:' A ',name:' Annual '});assert.equal(f.writes.find(([k])=>k==='typeCreate')[1].data.code,'A');
 await f.service.updateLeaveType(actor,other,{expectedVersion:1,name:' Renamed '});const q=f.writes.find(([k])=>k==='typeUpdate')[1];assert.deepEqual(q.where,{tenantId:'tenant',id:other,version:1});assert.equal(q.data.code,undefined);assert.equal(q.data.name,'Renamed');
});
test('leave type unit can be chosen at creation and later changes must use a policy version',async()=>{
 const f=fixture();await f.service.createLeaveType(actor,{code:'HOURLY',name:'Personal hours',unit:'HOUR'});
 assert.equal(f.writes.find(([kind])=>kind==='typeCreate')[1].data.unit,'HOUR');
 await assert.rejects(f.service.updateLeaveType(actor,other,{expectedVersion:1,unit:'HALF_DAY'}),e=>e.getStatus()===400);
 assert.equal(f.writes.some(([kind])=>kind==='typeUpdate'),false);
});
test('lists use same-permission scopes and safe snapshots without losing unlinked HQ queries',async()=>{
 const f=fixture(), result=await f.service.punches({...actor,employeeId:null},{mine:'false',employeeId:id,page:'2',pageSize:'5'});
 assert.equal(result.linked,false);assert.equal(result.items.length,1);assert.equal(result.timeZone,'UTC');
 const q=f.calls.find(([k])=>k==='punchList')[1];assert.equal(q.where.tenantId,'tenant');assert.deepEqual(q.where.employee.AND,[{tenantId:'tenant',OR:[{id}]},{id}]);assert.equal(q.skip,5);assert.equal(q.take,5);assert.ok(q.where.occurredAt.gte instanceof Date);assert.ok(q.where.occurredAt.lt instanceof Date);
 assert.equal(f.calls.find(([k])=>k==='scope')[1].permission,'attendance.read');
 assert.equal(JSON.stringify(result).includes('PRIVATE'),false);
 const leaves=await f.service.leaves(actor,{});assert.equal(leaves.items[0].leaveTypeName,'Frozen leave');assert.equal(leaves.items[0].leaveTypeNameSnapshot,'Frozen leave');assert.equal(leaves.items[0].leaveType,undefined);
 const corrections=await f.service.corrections(actor,{});assert.equal(corrections.items[0].workDate,day);assert.equal(corrections.items[0].businessTimeZone,'UTC');
 assert.ok(f.calls.filter(([k])=>k==='transaction').every(([,q])=>q.isolationLevel==='RepeatableRead'));
});
test('invalid list queries and mine/foreign filter fail before querying; unlinked mine is empty',async()=>{
 for(const query of [{mine:'1'},{mine:'true',employeeId:other},{page:'0'},{pageSize:'101'},{employeeId:'bad'},{from:'2026-02-30'}]){const f=fixture();await assert.rejects(f.service.punches(actor,query),e=>e.getStatus()===400);assert.equal(f.calls.some(([k])=>k==='punchList'),false);}
 const f=fixture(), result=await f.service.punches({...actor,employeeId:null},{mine:'true'});assert.deepEqual(result.items,[]);assert.equal(result.total,0);
});
test('punch uses server time and timezone, normalized UUID key and no employee identity override',async()=>{
 const f=fixture(), before=Date.now(), result=await f.service.punch(actor,{type:'IN',idempotencyKey:other.toUpperCase()});
 const q=f.writes.find(([k])=>k==='punchCreate')[1];assert.equal(q.data.tenantId,'tenant');assert.equal(q.data.employeeId,id);assert.equal(q.data.idempotencyKey,other);assert.equal(q.data.source,'SELF_SERVICE');assert.equal(q.data.businessTimeZone,'UTC');assert.equal(q.data.occurredAt,q.data.recordedAt);assert.ok(q.data.occurredAt.getTime()>=before);assert.equal(result.id,other);
 const own=f.calls.find(([k])=>k==='selfEmployee')[1].where;assert.deepEqual(own.status,{in:['ACTIVE','PENDING_EXIT']});assert.equal(own.userId,'self');
 assert.equal(f.calls.find(([k])=>k==='transaction')[1].isolationLevel,'Serializable');
});
test('idempotency retry preserves original record, mismatched type and existing day/type conflict',async()=>{
 const f=fixture();f.tx.attendancePunch.findFirst=async()=>punch;const result=await f.service.punch(actor,{type:'IN',idempotencyKey:other});assert.equal(result.occurredAt,now.toISOString());assert.equal(f.writes.length,0);
 await assert.rejects(f.service.punch(actor,{type:'OUT',idempotencyKey:other}),e=>e.getStatus()===409);
 const g=fixture();g.tx.attendancePunch.findFirst=async q=>q.where.idempotencyKey?null:punch;await assert.rejects(g.service.punch(actor,{type:'IN',idempotencyKey:id}),e=>e.getStatus()===409);assert.equal(g.writes.length,0);
});
test('every self write checks active linked employee inside transaction before business mutations',async()=>{
 for(const method of ['punch','createLeave','createCorrection']){const f=fixture();f.tx.employee.findFirst=async()=>null;const input=method==='punch'?{type:'IN',idempotencyKey:other}:method==='createLeave'?{leaveTypeId:other,startAt:'2090-01-01T00:00:00Z',endAt:'2090-01-02T00:00:00Z',reason:'Annual leave'}:{workDate:day,punchType:'IN',requestedAt:requestedAt.toISOString(),reason:'Missing punch'};await assert.rejects(f.service[method](actor,input),e=>e.getStatus()===403);assert.equal(f.writes.length,0);}
});
test('leave creates request and workflow atomically with name snapshot and strict interval',async()=>{
 const f=fixture(), input={leaveTypeId:other,startAt:'2090-01-01T00:00:00Z',endAt:'2090-01-02T00:00:00Z',reason:' Annual leave '};
 const result=await f.service.createLeave(actor,input);assert.equal(result.workflowId,'workflow');
 const q=f.writes.find(([k])=>k==='leaveCreate')[1];assert.equal(q.data.leaveTypeNameSnapshot,'Annual');assert.equal(q.data.employeeId,id);assert.equal(q.data.reason,'Annual leave');assert.equal(f.calls.find(([k])=>k==='start')[1].type,'LEAVE_REQUEST');
 const g=fixture();await assert.rejects(g.service.createLeave(actor,{...input,endAt:input.startAt}),e=>e.getStatus()===400);assert.equal(g.writes.length,0);
});
test('leave submission binds the applicable policy and calendar snapshot and reserves only sufficient ledger balance',async()=>{
 const f=fixture(), policy={id:'policy',scopeType:'TENANT',scopeId:null,status:'PUBLISHED',effectiveFrom:new Date('2020-01-01Z'),effectiveTo:null,unit:'WORKDAY',minimumNoticeMinutes:0,maximumConsecutiveUnits:5,allowOverlap:false,requireSufficientBalance:true,calendarVersion:{id:'calendar',effectiveFrom:new Date('2020-01-01Z'),effectiveTo:null,timeZone:'UTC',workWeekDays:[0,1,2,3,4,5,6],dayStart:'00:00',dayEnd:'23:59',breakStart:null,breakEnd:null,holidays:[]}};
 f.tx.leavePolicyVersion.findMany=async()=>[policy];f.tx.$queryRaw=async()=>[];f.tx.leaveBalanceEntry.aggregate=async()=>({_sum:{delta:new (require('@northstar/database').Prisma.Decimal)(3)}});
 await f.service.createLeave(actor,{leaveTypeId:other,startAt:'2090-01-01T00:00:00Z',endAt:'2090-01-01T23:59:00Z',reason:'Annual leave'});
 const created=f.writes.find(([kind])=>kind==='leaveCreate')[1].data,reserve=f.writes.find(([kind])=>kind==='balanceCreate')[1].data;
 assert.equal(created.policyVersionId,'policy');assert.equal(created.calendarVersionId,'calendar');assert.equal(created.leaveUnit,'WORKDAY');assert.equal(Number(created.leaveUnits),1);
 assert.equal(reserve.kind,'RESERVATION');assert.equal(reserve.unit,'WORKDAY');assert.equal(Number(reserve.delta),-1);assert.equal(reserve.idempotencyKey,`leave:${other}:reserve`);
 const overlap=fixture();overlap.tx.leaveRequest.findFirst=async()=>({id:'existing',policyVersion:{allowOverlap:false}});
 await assert.rejects(overlap.service.createLeave(actor,{leaveTypeId:other,startAt:'2090-01-01T00:00:00Z',endAt:'2090-01-01T23:59:00Z',reason:'Annual leave'}),e=>e.getStatus()===409);
 const noPolicy=fixture();noPolicy.tx.leavePolicyVersion.findMany=async()=>[];
 await assert.rejects(noPolicy.service.createLeave(actor,{leaveTypeId:other,startAt:'2090-01-01T09:00:00Z',endAt:'2090-01-01T10:00:00Z',reason:'Annual leave'}),e=>e.getStatus()===400);
});
test('manual balance adjustment is tenant-admin only, audited, serialized and idempotent',async()=>{
 const {Prisma}=require('@northstar/database'),f=fixture();f.prisma.employee={findFirst:async()=>({id}),findMany:async()=>[{id,employeeNo:'E1',fullName:'Employee'}]};f.tx.$queryRaw=async()=>[];
 f.tx.leaveBalanceEntry.findFirst=async()=>null;let sums=[new Prisma.Decimal(5),new Prisma.Decimal(3)];f.tx.leaveBalanceEntry.aggregate=async()=>({_sum:{delta:sums.shift()}});
 const input={employeeId:id,leaveTypeId:other,unit:'HOUR',direction:'DEBIT',amount:2,idempotencyKey:id,reason:'Correction'};
 const result=await f.service.adjustLeaveBalance(actor,input),entry=f.writes.find(([kind])=>kind==='balanceCreate')[1].data;
 assert.equal(entry.kind,'MANUAL_DEBIT');assert.equal(entry.unit,'HOUR');assert.equal(Number(entry.delta),-2);assert.equal(entry.actorUserId,'self');assert.equal(result.balance,3);assert.ok(f.writes.some(([kind])=>kind==='audit'));
 f.tx.leaveBalanceEntry.findFirst=async()=>({kind:'MANUAL_DEBIT',unit:'HOUR',delta:new Prisma.Decimal(-2),reason:'Correction'});f.tx.leaveBalanceEntry.aggregate=async()=>({_sum:{delta:new Prisma.Decimal(3)}});
 const retry=await f.service.adjustLeaveBalance(actor,input);assert.equal(retry.balance,3);assert.equal(f.writes.filter(([kind])=>kind==='balanceCreate').length,1);
 await assert.rejects(f.service.adjustLeaveBalance(actor,{...input,reason:'Other'}),e=>e.getStatus()===409);
 const employeeQueries=[];f.prisma.employee={findMany:async query=>{employeeQueries.push(query);return[{id,employeeNo:'E1',fullName:'Employee'}];},count:async query=>{employeeQueries.push(query);return 251;}};
 const employees=await f.service.leaveBalanceEmployees(actor,{page:'2',pageSize:'25',search:' employee '});
 assert.deepEqual(employees,{items:[{id,employeeNo:'E1',fullName:'Employee'}],page:2,pageSize:25,total:251});
 assert.deepEqual(employeeQueries[0].where,{tenantId:'tenant',status:{in:['ACTIVE','PENDING_EXIT']},OR:[{employeeNo:{contains:'employee',mode:'insensitive'}},{fullName:{contains:'employee',mode:'insensitive'}}]});
 assert.equal(employeeQueries[0].skip,25);assert.equal(employeeQueries[0].take,25);
 await assert.rejects(f.service.leaveBalanceEmployees({...actor,roles:[]}),e=>e.getStatus()===403);
});
test('self balance read requires its permission and binds every query to the authenticated employee',async()=>{
 const f=fixture(),selfActor={...actor,permissionCodes:[...actor.permissionCodes,'leave.read_self']},queries=[];
 f.tx.leaveBalanceEntry.groupBy=async q=>{queries.push(q);return[{leaveTypeId:other,unit:'HOUR',_sum:{delta:4}}];};
 f.tx.leaveBalanceEntry.findMany=async q=>{queries.push(q);return[];};f.tx.leaveBalanceEntry.count=async q=>{queries.push(q);return 0;};
 const result=await f.service.myLeaveBalances(selfActor,{page:'2',pageSize:'10'});
 assert.equal(result.linked,true);assert.equal(result.balances[0].balance,4);assert.equal(result.entriesPage,2);assert.equal(result.entriesPageSize,10);assert.equal(queries.length,3);
 assert.equal(queries[1].skip,10);assert.equal(queries[1].take,10);
 assert.ok(queries.every(query=>query.where.tenantId==='tenant'&&query.where.employeeId===id));
 await assert.rejects(f.service.myLeaveBalances(actor),error=>error.getStatus()===403);
});
test('opening-balance import previews without writes, revalidates, commits atomically and is idempotent',async()=>{
 const {Prisma}=require('@northstar/database'),f=fixture(),rows=[{employeeNo:'E1',leaveTypeCode:'ANNUAL',unit:'HOUR',amount:'8.5'}];
 f.tx.employee.findMany=async()=>[{id,employeeNo:'E1',fullName:'Employee',status:'ACTIVE'}];
 f.tx.leaveType.findMany=async()=>[{id:other,code:'ANNUAL',name:'Annual'}];
 f.tx.$queryRaw=async query=>{f.calls.push(['rowLock',query]);return[];};
 let batchRows=[];
 f.tx.leaveBalanceEntry.findMany=async query=>query.where.idempotencyKey?batchRows:[];
 f.tx.leaveBalanceEntry.createMany=async query=>{batchRows=query.data.map(row=>({...row,delta:new Prisma.Decimal(row.delta)}));f.writes.push(['openingImport',query]);return{count:query.data.length};};
 const preview=await f.service.previewOpeningLeaveBalances(actor,{rows});assert.equal(preview.valid,true);assert.equal(preview.rows[0].employeeName,'Employee');assert.equal(preview.rows[0].unit,'HOUR');assert.equal(f.writes.length,0);
 await assert.rejects(f.service.importOpeningLeaveBalances(actor,{rows,fingerprint:'0'.repeat(64)}),e=>e.getStatus()===409);assert.equal(f.writes.length,0);
 const imported=await f.service.importOpeningLeaveBalances(actor,{rows,fingerprint:preview.fingerprint});assert.equal(imported.importedRows,1);assert.equal(imported.alreadyImported,false);
 const entry=f.writes.find(([kind])=>kind==='openingImport')[1].data[0];assert.equal(entry.kind,'OPENING');assert.equal(entry.unit,'HOUR');assert.equal(Number(entry.delta),8.5);assert.ok(f.writes.some(([kind])=>kind==='audit'));
 const retry=await f.service.importOpeningLeaveBalances(actor,{rows,fingerprint:preview.fingerprint});assert.equal(retry.alreadyImported,true);assert.equal(f.writes.filter(([kind])=>kind==='openingImport').length,1);
 const invalid=fixture();invalid.tx.employee.findMany=async()=>[{id,employeeNo:'E1',fullName:'Employee',status:'ACTIVE'}];invalid.tx.leaveType.findMany=async()=>[{id:other,code:'ANNUAL',name:'Annual'}];
 const duplicate=await invalid.service.previewOpeningLeaveBalances(actor,{rows:[...rows,...rows]});assert.equal(duplicate.valid,false);assert.equal(duplicate.errors[0].code,'DUPLICATE_ROW');assert.equal(invalid.writes.length,0);
});
test('correction persists tenant timezone snapshot and starts workflow; future and existing facts reject',async()=>{
 const input={workDate:day,punchType:'IN',requestedAt:requestedAt.toISOString(),reason:'Missing original punch'},f=fixture();await f.service.createCorrection(actor,input);
 assert.equal(f.writes.find(([k])=>k==='correctionCreate')[1].data.businessTimeZone,'UTC');assert.equal(f.calls.find(([k])=>k==='start')[1].type,'ATTENDANCE_CORRECTION');
 const g=fixture();g.tx.attendancePunch.findFirst=async()=>punch;await assert.rejects(g.service.createCorrection(actor,input),e=>e.getStatus()===409);assert.equal(g.writes.length,0);
 const h=fixture();await assert.rejects(h.service.createCorrection(actor,{...input,requestedAt:new Date(Date.now()+3600000).toISOString()}),e=>e.getStatus()===400);assert.equal(h.writes.length,0);
});
test('withdraw claims only own pending request then uses same transaction workflow withdrawal',async()=>{
 for(const [method,kind] of [['withdrawLeave','leave'],['withdrawCorrection','correction']]){const f=fixture();await f.service[method](actor,other);const q=f.writes.find(([k])=>k===`${kind}Claim`)[1];assert.equal(q.where.tenantId,'tenant');assert.equal(q.where.employeeId,id);assert.equal(q.where.id,other);assert.equal(q.where.status,'PENDING');assert.equal(q.where.workflowId,'workflow');assert.equal(q.data.status,'WITHDRAWN');assert.equal(f.writes.find(([k])=>k==='withdraw')[1].workflowId,'workflow');}
 const f=fixture();f.tx.leaveRequest.updateMany=async()=>({count:0});await assert.rejects(f.service.withdrawLeave(actor,other),e=>e.getStatus()===409);assert.equal(f.writes.filter(([k])=>k==='withdraw').length,1,'workflow is claimed first; business CAS conflict rolls back the same transaction');
});
test('legacy punch day conflicts use UTC instants without fabricating stored workDate',async()=>{
 const f=fixture();f.tx.attendancePunch.findFirst=async q=>{if(q.where.idempotencyKey)return null;assert.ok(q.where.OR.some(p=>p.workDate===null&&p.occurredAt.gte instanceof Date&&p.occurredAt.lt instanceof Date));return{id:'legacy'};};
 await assert.rejects(f.service.punch(actor,{type:'IN',idempotencyKey:other}),e=>e.getStatus()===409);assert.equal(f.writes.length,0);
 const g=fixture();g.tx.attendancePunch.findMany=async()=>[{...punch,workDate:null,businessTimeZone:null,recordedAt:null}];const result=await g.service.punches(actor,{});assert.equal(result.items[0].workDate,null);assert.equal(result.items[0].businessTimeZone,null);assert.equal(result.items[0].recordedAt,null);
 g.tx.leaveRequest.findMany=async()=>[{...leave,leaveTypeNameSnapshot:null}];const leaves=await g.service.leaves(actor,{});assert.equal(leaves.items[0].leaveTypeName,'Renamed leave');assert.equal(leaves.items[0].leaveTypeNameSnapshot,null);
});
test('concurrent punch serialization failure retries once and returns the first committed same-key fact',async()=>{
 const f=fixture();let transactions=0;
 f.prisma.$transaction=async(fn,options)=>{assert.equal(options.isolationLevel,'Serializable');transactions++;if(transactions===1)throw Object.assign(new Error('concurrent'),{code:'P2034'});return fn(f.tx);};
 f.tx.attendancePunch.findFirst=async()=>punch;const result=await f.service.punch(actor,{type:'IN',idempotencyKey:other});assert.equal(transactions,2);assert.equal(result.occurredAt,now.toISOString());assert.equal(f.writes.length,0);
});
test('inactive leave type, pending duplicate correction and workflow start failures do not silently complete submissions',async()=>{
 const f=fixture();f.tx.leaveType.findFirst=async()=>null;await assert.rejects(f.service.createLeave(actor,{leaveTypeId:other,startAt:'2090-01-01T00:00:00Z',endAt:'2090-01-02T00:00:00Z',reason:'Annual leave'}),e=>e.getStatus()===400);assert.equal(f.writes.length,0);
 const g=fixture();g.tx.attendanceCorrection.findFirst=async()=>({id:'pending'});await assert.rejects(g.service.createCorrection(actor,{workDate:day,punchType:'IN',requestedAt:requestedAt.toISOString(),reason:'Missing punch'}),e=>e.getStatus()===409);assert.equal(g.writes.length,0);
 const h=fixture();h.workflows.startInTransaction=async()=>{throw new Error('No active workflow template');};
 await assert.rejects(h.service.createLeave(actor,{leaveTypeId:other,startAt:'2090-01-01T00:00:00Z',endAt:'2090-01-02T00:00:00Z',reason:'Annual leave'}),/No active workflow template/);
 assert.equal(h.writes.some(([k])=>k==='leaveUpdate'||k==='audit'),false);
});
test('DTO boundary rejects supplied identity, timestamps, status, invalid UUID namespace and null update fields',async()=>{
 const dto=sourceModule('attendance/attendance.dto.ts'),{plainToInstance}=require('class-transformer'),{validate}=require('class-validator');
 for(const [Type,input] of [[dto.PunchInput,{type:'IN',idempotencyKey:'correction:request'}],[dto.PunchInput,{type:'IN',idempotencyKey:other,employeeId:id}],[dto.PunchInput,{type:'IN',idempotencyKey:other,occurredAt:now.toISOString()}],[dto.LeaveInput,{leaveTypeId:other,startAt:now.toISOString(),endAt:now.toISOString(),reason:'reason',status:'APPROVED'}],[dto.CorrectionInput,{workDate:day,punchType:'IN',requestedAt:requestedAt.toISOString(),reason:'reason',approverUserId:id}],[dto.LeaveTypeInput,{code:'HOUR',name:'Hourly',unit:'WEEK'}],[dto.LeaveTypeUpdateInput,{expectedVersion:1,name:null}],[dto.LeaveTypeUpdateInput,{expectedVersion:1,active:null}]]){
  const errors=await validate(plainToInstance(Type,input),{whitelist:true,forbidNonWhitelisted:true});assert.ok(errors.length,JSON.stringify(input));
 }
 const valid=plainToInstance(dto.PunchInput,{type:'OUT',idempotencyKey:other.toUpperCase()});assert.equal((await validate(valid,{whitelist:true,forbidNonWhitelisted:true})).length,0);
});
test('controller routes declare exact business permissions, OR-gated lookup uses authenticated and withdrawals200 with UUIDv4 pipes',async()=>{
 const dto=sourceModule('attendance/attendance.dto.ts'),config=sourceModule('attendance/leave-configuration.service.ts',{'./attendance-time':times}),controllerExports=sourceModule('attendance/attendance.controller.ts',{'./attendance.service':exports,'./attendance.dto':dto,'./leave-configuration.service':config}),Controller=controllerExports.AttendanceController,proto=Controller.prototype;
 for(const [method,permission] of [['punch','attendance.punch'],['punches','attendance.read'],['createCorrection','attendance.correct'],['withdrawCorrection','attendance.correct'],['createLeave','leave.create'],['withdrawLeave','leave.create'],['leaves','leave.read'],['myLeaveBalances','leave.read_self'],['updateSettings','organization.update']])assert.deepEqual(Reflect.getMetadata('northstar:required-permissions',proto[method]),[permission]);
 assert.equal(Reflect.getMetadata('northstar:authenticated-only',proto.settings),true);assert.equal(Reflect.getMetadata('northstar:authenticated-only',proto.leaveTypes),true);
 for(const method of ['calendars','createCalendar','createCalendarVersion','updateCalendarVersion','publishCalendar','leavePolicies','createLeavePolicy','updateLeavePolicy','previewLeavePolicy','publishLeavePolicy','leaveBalances','leaveBalanceEmployees','adjustLeaveBalance','previewOpeningLeaveBalances','importOpeningLeaveBalances'])assert.deepEqual(Reflect.getMetadata('northstar:required-permissions',proto[method]),['organization.update']);
 for(const method of ['withdrawLeave','withdrawCorrection']){assert.equal(Reflect.getMetadata('__httpCode__',proto[method]),200);const args=Reflect.getMetadata('__routeArguments__',Controller,method),param=Object.values(args).find(a=>a.data==='id');await assert.rejects(param.pipes[0].transform('bad',{type:'param'}),e=>e.getStatus()===400);}
});
test('withdraw rejects missing or decided requests without invoking workflow cancellation',async()=>{
 const f=fixture();f.tx.leaveRequest.findFirst=async()=>null;await assert.rejects(f.service.withdrawLeave(actor,other),e=>e.getStatus()===404);assert.equal(f.writes.length,0);
 const g=fixture();g.tx.attendanceCorrection.findFirst=async()=>({...correction,status:'APPROVED'});await assert.rejects(g.service.withdrawCorrection(actor,other),e=>e.getStatus()===409);assert.equal(g.writes.length,0);
 const h=fixture();h.tx.employee.findFirst=async()=>null;await assert.rejects(h.service.withdrawLeave(actor,other),e=>e.getStatus()===403);assert.equal(h.writes.length,0);
});
test('AttendanceModule imports workflow support and registers the daily controller and service',()=>{
 const dto=sourceModule('attendance/attendance.dto.ts'),config=sourceModule('attendance/leave-configuration.service.ts',{'./attendance-time':times}),controllerExports=sourceModule('attendance/attendance.controller.ts',{'./attendance.service':exports,'./attendance.dto':dto,'./leave-configuration.service':config});
 const {WorkflowsModule}=require(path.join(build,'workflows/workflows.module.js'));
 const {AttendanceModule}=sourceModule('attendance/attendance.module.ts',{'./attendance.service':exports,'./leave-configuration.service':config,'./attendance.controller':controllerExports,'../workflows/workflows.module':{WorkflowsModule}});
 const {TimeClockController}=require(path.join(build,'attendance/time-clock.controller.js')),{TimeClockService}=require(path.join(build,'attendance/time-clock.service.js')),{TimeBankController}=require(path.join(build,'attendance/time-bank.controller.js')),{TimeBankService}=require(path.join(build,'attendance/time-bank.service.js')),{TimeAejService}=require(path.join(build,'attendance/time-aej.service.js')),{TimeKioskController}=require(path.join(build,'attendance/time-kiosk.controller.js')),{TimeKioskService}=require(path.join(build,'attendance/time-kiosk.service.js'));
 assert.deepEqual(Reflect.getMetadata('imports',AttendanceModule),[WorkflowsModule]);assert.deepEqual(Reflect.getMetadata('controllers',AttendanceModule),[controllerExports.AttendanceController,TimeClockController,TimeBankController,TimeKioskController]);assert.deepEqual(Reflect.getMetadata('providers',AttendanceModule),[exports.AttendanceService,config.LeaveConfigurationService,TimeClockService,TimeBankService,TimeAejService,TimeKioskService]);
});

test('withdrawal locks workflow before business row to match approval lock ordering',async()=>{
 for(const [method,kind] of [['withdrawLeave','leave'],['withdrawCorrection','correction']]){
  const f=fixture();await f.service[method](actor,other);
  assert.ok(f.writes.findIndex(([k])=>k==='withdraw')<f.writes.findIndex(([k])=>k===`${kind}Claim`),'workflow instance and tasks must be claimed before business row');
 }
});
