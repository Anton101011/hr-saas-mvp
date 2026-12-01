import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-loader.js'));require('reflect-metadata');
function sourceModule(relative, overrides = {}) {
  const filename = path.join(build, relative.replace(/\.ts$/, '.js')), mod = new Module(filename);
  mod.filename = filename;mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const original = mod.require.bind(mod);mod.require = id => overrides[id] ?? original(id);
  const source = new URL(`../src/${relative}`, import.meta.url);
  if (!existsSync(source)) return {};
  mod._compile(require('typescript').transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { module: 1, target: 9, experimentalDecorators: true, emitDecoratorMetadata: true } }).outputText, filename);
  return mod.exports;
}
const serviceExports = sourceModule('notifications/notifications.service.ts');
const actor = { tenantId: 'tenant', userId: 'self', employeeId: null, roles: [], permissionCodes: ['notifications.read_self'] };
const id = '11111111-1111-4111-8111-111111111111';
const row = () => ({ id, eventType: 'APPROVAL_REQUIRED', title: 'Task', body: 'A new task', businessType: 'HC_REQUEST', businessId: '22222222-2222-4222-8222-222222222222', createdAt: new Date('2026-11-01T00:00:00Z'), readAt: null, tenantId: 'tenant', recipientUserId: 'self', privateField: 'PRIVATE' });
function fixture(records = [row()]) {
  const calls = [], tx = { notification: {
    findMany: async q => { calls.push(['findMany',q]);return records.filter(r => q.where.readAt !== null || r.readAt === null).slice(q.skip,q.skip+q.take); },
    count: async q => { calls.push(['count',q]);return records.filter(r => q.where.readAt === null ? r.readAt === null : true).length; },
    updateMany: async q => { calls.push(['updateMany',q]);let count=0;for(const r of records) if(r.id===q.where.id&&r.tenantId===q.where.tenantId&&r.recipientUserId===q.where.recipientUserId&&r.readAt===null){r.readAt=q.data.readAt;count++;}return {count}; },
    findFirst: async q => { calls.push(['findFirst',q]);return records.find(r=>r.id===q.where.id&&r.tenantId===q.where.tenantId&&r.recipientUserId===q.where.recipientUserId)??null; },
  } };
  const prisma = { notification: tx.notification, $transaction: async (fn, options) => { calls.push(['transaction', options]);assert.equal(options.isolationLevel,'RepeatableRead');return fn(tx); } };
  assert.equal(typeof serviceExports.NotificationsService,'function');
  return { calls, records, service: new serviceExports.NotificationsService(prisma) };
}
function assertPublic(record) {
  assert.deepEqual(Object.keys(record).sort(), ['id','eventType','title','body','businessType','businessId','readAt','createdAt'].sort());
  assert.equal(JSON.stringify(record).includes('PRIVATE'),false);
}
test('list defaults and all three reads share RepeatableRead, owned predicates and deterministic ordering',async()=>{
  const f=fixture(), result=await f.service.list(actor);
  assert.equal(result.page,1);assert.equal(result.pageSize,20);assert.equal(result.total,1);assert.equal(result.unreadCount,1);assert.equal(result.items[0].createdAt,'2026-11-01T00:00:00.000Z');assertPublic(result.items[0]);
  assert.equal(f.calls.filter(([name])=>name==='transaction').length,1);
  const queries=f.calls.filter(([name])=>['findMany','count'].includes(name)).map(([,q])=>q);assert.equal(queries.length,3);
  assert.ok(queries.every(q=>q.where.tenantId==='tenant'&&q.where.recipientUserId==='self'));
  const query=f.calls.find(([name])=>name==='findMany')[1];assert.deepEqual(query.orderBy,[{createdAt:'desc'},{id:'desc'}]);assert.equal(query.skip,0);assert.equal(query.take,20);
});
test('unread filter affects page and total but unread count is independent of paging',async()=>{
  const read={...row(),id:'read',readAt:new Date('2026-11-02Z')}, f=fixture([row(),read]);
  const result=await f.service.list(actor,{page:'2',pageSize:'1',unreadOnly:'true'});
  assert.equal(result.total,1);assert.equal(result.unreadCount,1);assert.deepEqual(result.items,[]);
  const q=f.calls.find(([name])=>name==='findMany')[1];assert.equal(q.where.readAt,null);assert.equal(q.skip,1);assert.equal(q.take,1);
  const all=await f.service.list(actor,{unreadOnly:'false'});assert.equal(all.total,2);assert.equal(all.unreadCount,1);
});
test('invalid query values fail before any database access',async()=>{
  for(const query of [{page:'0'},{page:'-1'},{page:'1.5'},{page:''},{page:'1x'},{page:['1','2']},{page:'999999999999999999999999999'}, {page:'2147483648',pageSize:'100'},{pageSize:'0'},{pageSize:'101'},{pageSize:'2.1'},{unreadOnly:'yes'},{unreadOnly:'1'},{unreadOnly:['true']},{unreadOnly:''}]){
    const f=fixture();await assert.rejects(f.service.list(actor,query),e=>e.getStatus()===400);assert.equal(f.calls.length,0);
  }
});
test('mark-read CAS preserves first timestamp on retries and returns an owned whitelist',async()=>{
  const f=fixture(), first=await f.service.markRead(actor,id), retry=await f.service.markRead(actor,id);
  assert.ok(first.readAt);assert.equal(retry.readAt,first.readAt);assertPublic(first);assertPublic(retry);
  const updates=f.calls.filter(([name])=>name==='updateMany').map(([,q])=>q);assert.equal(updates.length,2);
  assert.ok(updates.every(q=>q.where.id===id&&q.where.tenantId==='tenant'&&q.where.recipientUserId==='self'&&q.where.readAt===null));
  assert.ok(f.calls.filter(([name])=>name==='findFirst').every(([,q])=>q.where.tenantId==='tenant'&&q.where.recipientUserId==='self'));
});
test('missing, foreign-recipient and foreign-tenant message IDs return404 and do not change records',async()=>{
  for(const record of [null,{...row(),recipientUserId:'other'},{...row(),tenantId:'other'}]){
    const f=fixture(record?[record]:[]);await assert.rejects(f.service.markRead(actor,id),e=>e.getStatus()===404);if(record)assert.equal(record.readAt,null);
  }
});
test('null business metadata is preserved and payload recipient fields cannot override actor ownership',async()=>{
  const f=fixture([{...row(),businessType:null,businessId:null}]);
  const result=await f.service.list(actor,{recipientUserId:'other',tenantId:'other'});assert.equal(result.items[0].businessType,null);assert.equal(result.items[0].businessId,null);
  assert.equal(f.calls.find(([name])=>name==='findMany')[1].where.recipientUserId,'self');
});
test('controller has self permission, GET/POST contracts,200 read status and UUIDv4 validation',async()=>{
  const {NotificationsController:Controller}=sourceModule('notifications/notifications.controller.ts',{'./notifications.service':serviceExports});assert.equal(typeof Controller,'function');
  const proto=Controller.prototype;assert.equal(Reflect.getMetadata('path',Controller),'v1/notifications');
  for(const method of ['list','markRead'])assert.deepEqual(Reflect.getMetadata('northstar:required-permissions',proto[method]),['notifications.read_self']);
  assert.equal(Reflect.getMetadata('method',proto.list),0);assert.equal(Reflect.getMetadata('method',proto.markRead),1);assert.equal(Reflect.getMetadata('__httpCode__',proto.markRead),200);assert.equal(Reflect.getMetadata('path',proto.markRead),':notificationId/read');
  const params=Reflect.getMetadata('__routeArguments__',Controller,'markRead'), param=Object.values(params).find(value=>value.data==='notificationId');assert.ok(param);assert.equal(param.pipes.length,1);
  await assert.rejects(param.pipes[0].transform('not-a-uuid',{type:'param'}),e=>e.getStatus()===400);
  await assert.rejects(param.pipes[0].transform('11111111-1111-1111-8111-111111111111',{type:'param'}),e=>e.getStatus()===400);
  assert.equal(await param.pipes[0].transform(id,{type:'param'}),id);
  const calls=[],controller=new Controller({list:(...args)=>calls.push(args),markRead:(...args)=>calls.push(args)});
  controller.list(actor,'2','10','true');controller.markRead(actor,id);assert.deepEqual(calls,[[actor,{page:'2',pageSize:'10',unreadOnly:'true'}],[actor,id]]);
});
test('already-read timestamp remains unchanged and concurrent retries return one timestamp',async()=>{
  const old = new Date('2020-01-01T00:00:00.000Z'), read = fixture([{...row(),readAt:old}]);
  assert.equal((await read.service.markRead(actor,id)).readAt,old.toISOString());
  assert.equal(read.records[0].readAt,old);
  const f=fixture(), results=await Promise.all([f.service.markRead(actor,id),f.service.markRead(actor,id)]);
  assert.equal(results[0].readAt,results[1].readAt);assert.equal(f.records[0].readAt.toISOString(),results[0].readAt);
});
test('NotificationsModule registers only the notification controller and service',()=>{
  const controllerExports=sourceModule('notifications/notifications.controller.ts',{'./notifications.service':serviceExports});
  const {NotificationsModule}=sourceModule('notifications/notifications.module.ts',{'./notifications.service':serviceExports,'./notifications.controller':controllerExports});
  assert.equal(typeof NotificationsModule,'function');
  assert.deepEqual(Reflect.getMetadata('controllers',NotificationsModule),[controllerExports.NotificationsController]);
  assert.deepEqual(Reflect.getMetadata('providers',NotificationsModule),[serviceExports.NotificationsService]);
  assert.deepEqual(Object.getOwnPropertyNames(controllerExports.NotificationsController.prototype).sort(),['constructor','list','markRead']);
});
