import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'services-test.js'));require('reflect-metadata');
function sourceModule(relative,overrides={}){
 const filename=path.join(build,relative.replace(/\.ts$/,'.js')),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));const original=mod.require.bind(mod);mod.require=id=>overrides[id]??original(id);
 const source=new URL(`../src/${relative}`,import.meta.url);if(!existsSync(source))return{};mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);return mod.exports;
}
const serviceExports=sourceModule('services/services.service.ts');
const id='11111111-1111-4111-8111-111111111111';
const owner={tenantId:'tenant',userId:'owner',displayName:'Owner',employeeId:null,permissionCodes:['services.read_self','services.create_self'],roles:[]};
const staff={...owner,userId:'staff',displayName:'Staff',permissionCodes:['services.manage'],roles:[{dataScope:'TENANT',permissionCodes:['services.manage']}]};
function fixture(status='OPEN'){
 assert.equal(typeof serviceExports.ServicesService,'function');const calls=[],writes=[];
 const row={id,tenantId:'tenant',requestNo:'SR-1',category:'PEOPLE',subject:'Question',status,version:1,createdAt:new Date('2026-11-01Z'),updatedAt:new Date('2026-11-01Z'),requester:{id:'owner',displayName:'Owner',email:'PRIVATE_EMAIL'},assignee:status==='OPEN'?null:{id:'staff',displayName:'Staff',phone:'PRIVATE_PHONE'}};
 const message={id:'message',body:'Text <script>plain</script>',createdAt:new Date('2026-11-01Z'),sender:{id:'owner',displayName:'Owner',email:'PRIVATE_EMAIL'}};
 const tx={
  serviceRequest:{findFirst:async q=>{calls.push(['parent',q]);return q.where.tenantId!==row.tenantId||q.where.requesterUserId&&q.where.requesterUserId!==row.requester.id?null:row;},findMany:async q=>{calls.push(['list',q]);return[row];},count:async q=>{calls.push(['count',q]);return 1;},create:async q=>{writes.push(['create',q]);return{...row,...q.data};},updateMany:async q=>{writes.push(['claim',q]);return{count:1};}},
  serviceRequestMessage:{findMany:async q=>{calls.push(['messages',q]);return[message];},count:async q=>{calls.push(['messageCount',q]);return 1;},create:async q=>{writes.push(['message',q]);return{...message,...q.data,sender:{id:q.data.senderId,displayName:q.data.senderId}};}},
  user:{findFirst:async q=>{calls.push(['recipient',q]);return{id:q.where.id};},findMany:async q=>[{id:'owner',uiLocale:'PT_BR'},{id:'staff',uiLocale:'PT_BR'}]},
  auditLog:{create:async q=>{writes.push(['audit',q]);return q.data;}},notification:{create:async q=>{writes.push(['notification',q]);return q.data;}},
 };
 const prisma={$transaction:async(fn,options)=>{calls.push(['transaction',options]);return fn(tx);}};
 return{row,message,tx,prisma,calls,writes,service:new serviceExports.ServicesService(prisma)};
}
function parentWhitelist(row){assert.deepEqual(Object.keys(row).sort(),['id','requestNo','category','subject','status','version','createdAt','updatedAt','requester','assignee'].sort());assert.deepEqual(Object.keys(row.requester).sort(),['displayName','id']);if(row.assignee)assert.deepEqual(Object.keys(row.assignee).sort(),['displayName','id']);assert.equal(JSON.stringify(row).includes('PRIVATE'),false);}
test('mine and shared queue lists enforce exact permissions and same-grant HQ scope',async()=>{
 const f=fixture(), own=await f.service.list(owner,{});parentWhitelist(own.items[0]);assert.equal(f.calls.find(([k])=>k==='list')[1].where.requesterUserId,'owner');
 const q=fixture();await q.service.list(staff,{scope:'queue',status:'OPEN',page:'2',pageSize:'5'});const query=q.calls.find(([k])=>k==='list')[1];assert.deepEqual(query.where,{tenantId:'tenant',status:'OPEN'});assert.equal(query.skip,5);assert.equal(query.take,5);
 await assert.rejects(f.service.list({...staff,roles:[{dataScope:'SELF',permissionCodes:['services.manage']},{dataScope:'TENANT',permissionCodes:['hc.read']}]},{scope:'queue'}),e=>e.getStatus()===403);
 await assert.rejects(f.service.list(staff,{}),e=>e.getStatus()===403);
});
test('detail and message history allow requester or HQ, hide third parties and whitelist chronological facts',async()=>{
 const f=fixture();parentWhitelist(await f.service.detail(owner,id));parentWhitelist(await f.service.detail(staff,id));
 await assert.rejects(f.service.detail({...owner,userId:'third'},id),e=>e.getStatus()===404);await assert.rejects(f.service.detail({...owner,permissionCodes:[]},id),e=>e.getStatus()===403);
 const history=await f.service.messages(owner,id,{page:'2',pageSize:'1'});assert.equal(history.total,1);assert.deepEqual(Object.keys(history.items[0]).sort(),['body','createdAt','id','sender']);assert.deepEqual(Object.keys(history.items[0].sender).sort(),['displayName','id']);assert.equal(history.items[0].body,f.message.body);
 const q=f.calls.find(([k])=>k==='messages')[1];assert.equal(q.where.tenantId,'tenant');assert.equal(q.where.requestId,id);assert.deepEqual(q.orderBy,[{createdAt:'desc'},{id:'desc'}]);assert.equal(q.skip,1);
});
test('create permits unlinked account and commits parent, first message, audit and only requester confirmation together',async()=>{
 const f=fixture(), result=await f.service.create(owner,{category:'PEOPLE',subject:' New question ',body:'PRIVATE_BODY <b>as text</b>'});parentWhitelist(result);assert.equal(result.subject,'New question');
 assert.ok(f.writes[0][0]==='create');assert.ok(f.writes[1][0]==='message');const header=f.writes[0][1].data;assert.equal(header.tenantId,'tenant');assert.equal(header.requesterUserId,'owner');assert.match(header.requestNo,/^SR-/);assert.equal(f.writes[1][1].data.body,'PRIVATE_BODY <b>as text</b>');
 assert.equal(f.writes.filter(([k])=>k==='notification').length,1);const note=f.writes.find(([k])=>k==='notification')[1].data;assert.equal(note.recipientUserId,'owner');assert.equal(JSON.stringify(note).includes('PRIVATE_BODY'),false);assert.equal(f.calls.find(([k])=>k==='transaction')[1].isolationLevel,'Serializable');
});
test('claim requires HQ, OPEN unassigned and expectedVersion CAS before audit/notification',async()=>{
 const f=fixture(), result=await f.service.claim(staff,id,{expectedVersion:1});assert.equal(result.status,'IN_PROGRESS');assert.equal(result.version,2);assert.equal(result.assignee.id,'staff');const claim=f.writes.find(([k])=>k==='claim')[1];assert.deepEqual(claim.where,{tenantId:'tenant',id,version:1,status:'OPEN',assigneeUserId:null});assert.equal(claim.data.assigneeUserId,'staff');assert.equal(f.writes.find(([k])=>k==='notification')[1].data.recipientUserId,'owner');
 await assert.rejects(f.service.claim(owner,id,{expectedVersion:1}),e=>e.getStatus()===403);
 const busy=fixture('IN_PROGRESS');await assert.rejects(busy.service.claim(staff,id,{expectedVersion:1}),e=>e.getStatus()===409);assert.equal(busy.writes.length,0);
});
test('reply claims parent first, reopens requester WAITING/RESOLVED and notifies current assignee',async()=>{
 for(const status of ['WAITING_EMPLOYEE','RESOLVED']){const f=fixture(status),result=await f.service.reply(owner,id,{expectedVersion:1,body:'PRIVATE_REPLY'});assert.equal(result.request.status,'IN_PROGRESS');assert.equal(result.request.version,2);parentWhitelist(result.request);assert.equal(result.message.body,'PRIVATE_REPLY');assert.equal(f.writes[0][0],'claim');assert.equal(f.writes[1][0],'message');assert.equal(f.writes.find(([k])=>k==='notification')[1].data.recipientUserId,'staff');assert.equal(JSON.stringify(f.writes.find(([k])=>k==='notification')[1]).includes('PRIVATE_REPLY'),false);}
 const shared=fixture('IN_PROGRESS');shared.row.assignee={id:'another-staff',displayName:'Other'};await shared.service.reply(staff,id,{expectedVersion:1,body:'Staff reply'});assert.equal(shared.writes.find(([k])=>k==='notification')[1].data.recipientUserId,'owner');
});
test('stale version, failed CAS and CLOSED reply produce no appended facts or notifications',async()=>{
 const stale=fixture();await assert.rejects(stale.service.reply(owner,id,{expectedVersion:2,body:'Stale'}),e=>e.getStatus()===409);assert.equal(stale.writes.length,0);
 const failed=fixture();failed.tx.serviceRequest.updateMany=async()=>({count:0});await assert.rejects(failed.service.reply(owner,id,{expectedVersion:1,body:'Lost race'}),e=>e.getStatus()===409);assert.equal(failed.writes.length,0);
 const closed=fixture('CLOSED');await assert.rejects(closed.service.reply(owner,id,{expectedVersion:1,body:'Closed reply'}),e=>e.getStatus()===409);assert.equal(closed.writes.length,0);
});
test('status follows shared-HQ transition table while requester may only confirm RESOLVED close',async()=>{
 for(const [from,to] of [['IN_PROGRESS','WAITING_EMPLOYEE'],['IN_PROGRESS','RESOLVED'],['WAITING_EMPLOYEE','IN_PROGRESS'],['WAITING_EMPLOYEE','RESOLVED'],['RESOLVED','IN_PROGRESS'],['RESOLVED','CLOSED']]){const f=fixture(from);f.row.assignee={id:'other-staff',displayName:'Other'};const result=await f.service.changeStatus(staff,id,{expectedVersion:1,status:to});assert.equal(result.status,to);assert.equal(result.version,2);}
 const close=fixture('RESOLVED');await close.service.changeStatus(owner,id,{expectedVersion:1,status:'CLOSED'});assert.equal(close.writes.find(([k])=>k==='notification')[1].data.recipientUserId,'staff');
 for(const [from,to] of [['OPEN','CLOSED'],['IN_PROGRESS','CLOSED'],['RESOLVED','IN_PROGRESS'],['CLOSED','IN_PROGRESS']]){const f=fixture(from);await assert.rejects(f.service.changeStatus(owner,id,{expectedVersion:1,status:to}),e=>e.getStatus()===409);assert.equal(f.writes.length,0);}
});
test('unassigned applicant reply does not broadcast and inactive recipients do not receive notifications',async()=>{
 const f=fixture();await f.service.reply(owner,id,{expectedVersion:1,body:'More details'});assert.equal(f.writes.some(([k])=>k==='notification'),false);
 const g=fixture();g.tx.user.findFirst=async()=>null;await g.service.create(owner,{category:'OTHER',subject:'Question',body:'Details'});assert.equal(g.writes.some(([k])=>k==='notification'),false);assert.equal(g.writes.some(([k])=>k==='audit'),true);
});
test('invalid pagination, status or scope fail without querying request data',async()=>{
 for(const query of [{page:'0'},{pageSize:'101'},{status:'INVALID'},{scope:'all'},{scope:['mine','queue']}]){const f=fixture();await assert.rejects(f.service.list(owner,query),e=>e.getStatus()===400);assert.equal(f.calls.some(([k])=>k==='list'),false);}
});
test('HQ acting as requester reopens on reply and requester-close notification goes to assignee without self duplicates',async()=>{
 const hqOwner={...staff,userId:'owner'},f=fixture('RESOLVED');await f.service.reply(hqOwner,id,{expectedVersion:1,body:'Owner clarification'});assert.equal(f.writes.find(([k])=>k==='claim')[1].data.status,'IN_PROGRESS');assert.equal(f.writes.find(([k])=>k==='notification')[1].data.recipientUserId,'staff');
 const g=fixture('RESOLVED');g.row.assignee={id:'owner',displayName:'Owner'};await g.service.changeStatus(hqOwner,id,{expectedVersion:1,status:'CLOSED'});assert.equal(g.writes.some(([k])=>k==='notification'),false);
});
test('DTOs enforce text boundaries, immutable identity and status/version inputs',async()=>{
 const dto=sourceModule('services/services.dto.ts'),{plainToInstance}=require('class-transformer'),{validate}=require('class-validator');
 for(const [Type,input] of [[dto.CreateServiceInput,{category:'UNKNOWN',subject:'Question',body:'Text'}],[dto.CreateServiceInput,{category:'PEOPLE',subject:'  ',body:'Text'}],[dto.CreateServiceInput,{category:'PEOPLE',subject:'x'.repeat(201),body:'Text'}],[dto.CreateServiceInput,{category:'PEOPLE',subject:'Question',body:' '}],[dto.CreateServiceInput,{category:'PEOPLE',subject:'Question',body:'x'.repeat(4001)}],[dto.CreateServiceInput,{category:'PEOPLE',subject:'Question',body:'Text',requesterUserId:'other'}],[dto.ServiceMessageInput,{expectedVersion:1,body:'Text',senderId:'other'}],[dto.ServiceMessageInput,{expectedVersion:0,body:'Text'}],[dto.ServiceStatusInput,{expectedVersion:1,status:'OPEN'}],[dto.ServiceVersionInput,{expectedVersion:null}]])assert.ok((await validate(plainToInstance(Type,input),{whitelist:true,forbidNonWhitelisted:true})).length,JSON.stringify(input).slice(0,100));
 const valid=plainToInstance(dto.CreateServiceInput,{category:'OTHER',subject:' Question ',body:'<script>as plain text</script>'});assert.equal(valid.subject,'Question');assert.equal((await validate(valid,{whitelist:true,forbidNonWhitelisted:true})).length,0);
});
test('controller and module expose only defined routes with explicit auth, UUIDv4 and200 claim/status',async()=>{
 const dto=sourceModule('services/services.dto.ts'),controllerExports=sourceModule('services/services.controller.ts',{'./services.service':serviceExports,'./services.dto':dto}),Controller=controllerExports.ServicesController,proto=Controller.prototype;
 assert.equal(Reflect.getMetadata('path',Controller),'v1/service-requests');assert.deepEqual(Reflect.getMetadata('northstar:required-permissions',proto.create),['services.create_self']);assert.deepEqual(Reflect.getMetadata('northstar:required-permissions',proto.claim),['services.manage']);
 for(const method of ['list','detail','messages','reply','changeStatus'])assert.equal(Reflect.getMetadata('northstar:authenticated-only',proto[method]),true);
 for(const method of ['claim','changeStatus'])assert.equal(Reflect.getMetadata('__httpCode__',proto[method]),200);
 for(const method of ['detail','messages','reply','claim','changeStatus']){const args=Reflect.getMetadata('__routeArguments__',Controller,method),param=Object.values(args).find(p=>p.data==='id');await assert.rejects(param.pipes[0].transform('bad',{type:'param'}),e=>e.getStatus()===400);}
 assert.deepEqual(Object.getOwnPropertyNames(proto).sort(),['constructor','list','detail','messages','create','reply','claim','changeStatus'].sort());
 const {ServicesModule}=sourceModule('services/services.module.ts',{'./services.service':serviceExports,'./services.controller':controllerExports});assert.deepEqual(Reflect.getMetadata('controllers',ServicesModule),[Controller]);assert.deepEqual(Reflect.getMetadata('providers',ServicesModule),[serviceExports.ServicesService]);
});
