/* Isolated, opt-in local employee services HTTP acceptance; only fixture tenants are changed. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(directory => existsSync(path.join(directory, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'services-loader.cjs'));
runtimeRequire('dotenv').config({ path: path.join(root, '.env'), quiet: true });
assert.equal(process.env.ALLOW_LOCAL_HTTP_TESTS, 'yes', 'Set ALLOW_LOCAL_HTTP_TESTS=yes for isolated local fixtures');
const databaseUrl = process.env.HR_FOUNDATION_TEST_DATABASE_URL || process.env.DATABASE_URL;
const parsed = new URL(databaseUrl);
assert.ok(['postgres:', 'postgresql:'].includes(parsed.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) && parsed.port === '55432', 'Only loopback PostgreSQL55432 is allowed');
const apiUrl = new URL(process.env.HR_FOUNDATION_TEST_API_URL || 'http://127.0.0.1:4000/api/v1');
assert.ok(apiUrl.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(apiUrl.hostname) && apiUrl.port === '4000' && apiUrl.pathname === '/api/v1', 'Only loopback API4000 /api/v1 is allowed');
const { PrismaClient, Prisma } = runtimeRequire('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const tenantIds = [], stamp = randomUUID().slice(0, 8), password = randomBytes(24).toString('base64url');
const secrets = [databaseUrl, process.env.JWT_ACCESS_SECRET, password];
const milestone = label => console.log(`MILESTONE: ${label} PASS`);
function safe(message) {
  let result = String(message);
  for (const secret of secrets) if (secret) result = result.split(secret).join('[redacted]');
  return result.replace(/postgres(?:ql)?:\/\/[^\s]+/g, '[database redacted]').replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token redacted]').slice(0, 1500);
}
async function api(token, route, method = 'GET', body, expected) {
  const response = await fetch(apiUrl.href.replace(/\/$/, '') + route, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30000) });
  let data;
  try { const body = await response.text(); data = body ? JSON.parse(body) : null; }
  catch { throw Error(`${method} ${route} returned non-JSON HTTP ${response.status}`); }
  assert.equal(response.status, expected ?? (method === 'POST' ? 201 : 200), `${method} ${route}: unexpected HTTP status`);
  return data;
}
async function cleanup() {
  for (const tenantId of [...tenantIds].reverse()) {
    assert.match(tenantId, /^[0-9a-f-]{36}$/);
    await prisma.employeeCostAllocation.deleteMany({ where: { tenantId } });
    await prisma.employeeCostAllocationProfile.deleteMany({ where: { tenantId } });
    await prisma.workflowTemplateStep.deleteMany({ where: { template: { tenantId } } });
    const models = Prisma.dmmf.datamodel.models.filter(model => model.name !== 'Tenant' && model.fields.some(field => field.name === 'tenantId' && field.kind === 'scalar'));
    let pending = [...models];
    for (let pass = 0; pending.length && pass <= models.length; pass++) {
      const retry = [];
      for (const model of pending) {
        try { await prisma[model.name[0].toLowerCase() + model.name.slice(1)].deleteMany({ where: { tenantId } }); }
        catch (error) { if (error.code === 'P2003') retry.push(model); else throw Error(`Cleanup failed for ${model.name} (${error.code || 'unknown'})`); }
      }
      if (retry.length === pending.length) throw Error(`Cleanup unresolved FK dependencies: ${retry.map(model => model.name).join(',')}`);
      pending = retry;
    }
    await prisma.tenant.delete({ where: { id: tenantId } });
    assert.equal(await prisma.tenant.count({ where: { id: tenantId } }), 0);
  }
}
async function main() {
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '30m' } });
  const salt = randomBytes(16).toString('hex'), passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  async function tenant(label) { const row = await prisma.tenant.create({ data: { slug: `services-${stamp}-${label}`, name: 'Services acceptance fixture' } });tenantIds.push(row.id);return row; }
  async function role(tenantId, code, permissions, dataScope = 'SELF') {
    const row = await prisma.role.create({ data: { tenantId, code, name: code, dataScope } });
    await prisma.rolePermission.createMany({ data: permissions.map(permissionCode => ({ tenantId, roleId: row.id, permissionCode })) });return row;
  }
  async function user(tenantId, name, assignedRole) {
    const row = await prisma.user.create({ data: { tenantId, email: `${name}@services-fixture.invalid`, displayName: name, passwordHash } });
    if (assignedRole) await prisma.userRole.create({ data: { tenantId, userId: row.id, roleId: assignedRole.id } });
    const token = await jwt.signAsync({ sub: row.id, tenantId });secrets.push(token);return { ...row, token };
  }
  const home = await tenant('home'), foreign = await tenant('foreign');
  const selfRole = await role(home.id,'self',['services.read_self','services.create_self','notifications.read_self']);
  const foreignRole = await role(foreign.id,'self',['services.read_self','services.create_self']);
  const staffRole = await role(home.id,'staff',['services.manage','notifications.read_self'],'TENANT');
  const narrowRole = await role(home.id,'narrow',['services.manage']), unrelated = await role(home.id,'unrelated',['hc.read'],'TENANT');
  const readRole = await role(home.id,'reader',['services.read_self']), createRole = await role(home.id,'create_only',['services.create_self']);
  const owner = await user(home.id,'owner',selfRole), third = await user(home.id,'third',selfRole), staff1 = await user(home.id,'staff1',staffRole), staff2 = await user(home.id,'staff2',staffRole);
  const outsider = await user(foreign.id,'outsider',foreignRole), narrow = await user(home.id,'narrow',narrowRole), noAccess = await user(home.id,'no_access'), reader = await user(home.id,'reader',readRole), creator = await user(home.id,'creator',createRole);
  await prisma.userRole.create({data:{tenantId:home.id,userId:narrow.id,roleId:unrelated.id}});
  const marker = `PRIVATE_SERVICE_BODY_${stamp}`, text = `${marker} <script>alert("literal")</script>`;
  const create = (actor, subject='Question', body=text) => api(actor.token,'/service-requests','POST',{category:'PEOPLE',subject,body});
  const detail = (actor,id) => api(actor.token,`/service-requests/${id}`);
  const reply = (actor,row,body='Follow-up text',expected=201) => api(actor.token,`/service-requests/${row.id}/messages`,'POST',{expectedVersion:row.version,body},expected);
  const status = (actor,row,status,expected=200) => api(actor.token,`/service-requests/${row.id}/status`,'POST',{expectedVersion:row.version,status},expected);
  function whitelist(row) {
    assert.deepEqual(Object.keys(row).sort(),['id','requestNo','category','subject','status','version','createdAt','updatedAt','requester','assignee'].sort());
    assert.deepEqual(Object.keys(row.requester).sort(),['displayName','id']);if(row.assignee)assert.deepEqual(Object.keys(row.assignee).sort(),['displayName','id']);
  }
  const request = await create(owner,'  Fixture question  ');whitelist(request);assert.equal(request.subject,'Fixture question');assert.equal(request.status,'OPEN');assert.equal(request.version,1);assert.equal(request.assignee,null);
  assert.equal(await prisma.employee.count({where:{tenantId:home.id,userId:owner.id}}),0);
  const initial = await api(owner.token,`/service-requests/${request.id}/messages`);assert.equal(initial.total,1);assert.equal(initial.items[0].body,text);assert.deepEqual(Object.keys(initial.items[0]).sort(),['body','createdAt','id','sender']);assert.deepEqual(Object.keys(initial.items[0].sender).sort(),['displayName','id']);
  assert.equal(await prisma.notification.count({where:{tenantId:home.id,businessId:request.id,eventType:'SERVICE_REQUEST_CREATED',recipientUserId:owner.id}}),1);
  assert.equal(await prisma.notification.count({where:{tenantId:home.id,businessId:request.id,recipientUserId:{in:[staff1.id,staff2.id,third.id]}}}),0);
  assert.equal((await api(owner.token,'/service-requests')).items.length,1);assert.equal((await api(third.token,'/service-requests')).items.length,0);
  for(const actor of [third,outsider]){await api(actor.token,`/service-requests/${request.id}`,'GET',undefined,404);await api(actor.token,`/service-requests/${request.id}/messages`,'GET',undefined,404);await reply(actor,request,'Unauthorized reply',404);await status(actor,request,'CLOSED',404);}
  await api(noAccess.token,`/service-requests/${request.id}`,'GET',undefined,403);await api(reader.token,'/service-requests','POST',{category:'OTHER',subject:'No create permission',body:'Details'},403);
  await api(owner.token,'/service-requests?scope=queue','GET',undefined,403);await api(narrow.token,'/service-requests?scope=queue','GET',undefined,403);await api(narrow.token,`/service-requests/${request.id}/claim`,'POST',{expectedVersion:1},403);
  assert.ok((await api(staff1.token,'/service-requests?scope=queue')).items.some(row=>row.id===request.id));await api(staff1.token,'/service-requests','GET',undefined,403);
  const createOnly = await create(creator,'Create-only account');await api(creator.token,`/service-requests/${createOnly.id}`,'GET',undefined,403);
  milestone('未绑定账号提交、首消息原文保留、确认通知不广播及本人/租户/HQ来源隔离');

  let current = await api(staff1.token,`/service-requests/${request.id}/claim`,'POST',{expectedVersion:1},200);assert.equal(current.assignee.id,staff1.id);assert.equal(current.status,'IN_PROGRESS');assert.equal(current.version,2);
  await api(owner.token,`/service-requests/${request.id}/claim`,'POST',{expectedVersion:current.version},403);await api(staff2.token,`/service-requests/${request.id}/claim`,'POST',{expectedVersion:1},409);
  current = (await reply(staff2,current,`${marker} staff response`)).request;assert.equal(current.assignee.id,staff1.id);
  current = await status(staff2,current,'WAITING_EMPLOYEE');current = (await reply(owner,current,`${marker} clarification`)).request;assert.equal(current.status,'IN_PROGRESS');
  current = await status(staff2,current,'RESOLVED');current = (await reply(owner,current,`${marker} reopening`)).request;assert.equal(current.status,'IN_PROGRESS');
  const beforeStale = await prisma.serviceRequestMessage.count({where:{tenantId:home.id,requestId:request.id}});await reply(owner,request,'Stale reply',409);assert.equal(await prisma.serviceRequestMessage.count({where:{tenantId:home.id,requestId:request.id}}),beforeStale);
  current = await status(staff2,current,'RESOLVED');current = await status(owner,current,'CLOSED');assert.equal(current.status,'CLOSED');
  const closeNotes = await prisma.notification.findMany({where:{tenantId:home.id,businessId:request.id,recipientUserId:staff1.id,eventType:'SERVICE_REQUEST_STATUS_CHANGED',title:'Solicitação de serviço encerrada'}});assert.equal(closeNotes.length,1);
  await reply(owner,current,'Closed post',409);await reply(staff1,current,'Closed staff post',409);await status(staff2,current,'IN_PROGRESS',409);
  const notes = await prisma.notification.findMany({where:{tenantId:home.id,businessId:request.id},select:{title:true,body:true}});assert.ok(notes.every(row=>!JSON.stringify(row).includes(marker)));
  const logs = await prisma.auditLog.findMany({where:{tenantId:home.id,resourceId:request.id},select:{summary:true}});assert.ok(logs.every(row=>!row.summary.includes(marker)));
  const history = await api(owner.token,`/service-requests/${request.id}/messages?pageSize=1`), second = await api(owner.token,`/service-requests/${request.id}/messages?pageSize=1&page=2`);assert.equal(history.total,second.total);assert.notEqual(history.items[0].id,second.items[0].id);
  const expectedOrder = await prisma.serviceRequestMessage.findMany({where:{tenantId:home.id,requestId:request.id},orderBy:[{createdAt:'desc'},{id:'desc'}],take:2,select:{id:true}});assert.deepEqual([history.items[0].id,second.items[0].id],expectedOrder.map(row=>row.id));
  milestone('共享HQ协作、申请人追问重开、确认关闭、终态禁止追加及无正文通知审计');

  const claimRace = await create(owner,'Concurrent claims');
  const claimResults = await Promise.all([staff1,staff2].map(async actor=>{const response=await fetch(`${apiUrl.href}/service-requests/${claimRace.id}/claim`,{method:'POST',headers:{Authorization:`Bearer ${actor.token}`,'Content-Type':'application/json'},body:JSON.stringify({expectedVersion:1}),signal:AbortSignal.timeout(30000)});assert.ok([200,409].includes(response.status),`Claim race HTTP ${response.status}`);return response.status;}));assert.equal(claimResults.filter(code=>code===200).length,1);assert.equal((await detail(owner,claimRace.id)).version,2);
  let closeRace = await create(owner,'Reply-close race');closeRace = await api(staff1.token,`/service-requests/${closeRace.id}/claim`,'POST',{expectedVersion:1},200);closeRace = await status(staff2,closeRace,'RESOLVED');
  const messageCount = await prisma.serviceRequestMessage.count({where:{tenantId:home.id,requestId:closeRace.id}}), raceVersion=closeRace.version;
  const outcomes = await Promise.all([['messages',{expectedVersion:raceVersion,body:`${marker} concurrent reply`}],['status',{expectedVersion:raceVersion,status:'CLOSED'}]].map(async([route,body])=>{const response=await fetch(`${apiUrl.href}/service-requests/${closeRace.id}/${route}`,{method:'POST',headers:{Authorization:`Bearer ${owner.token}`,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});assert.ok([200,201,409].includes(response.status),`Reply-close race HTTP ${response.status}`);return response.status;}));
  assert.equal(outcomes.filter(code=>code===409).length,1);closeRace = await detail(owner,closeRace.id);assert.equal(closeRace.version,raceVersion+1);
  assert.equal(await prisma.serviceRequestMessage.count({where:{tenantId:home.id,requestId:closeRace.id}}),messageCount+(closeRace.status==='IN_PROGRESS'?1:0));
  if(closeRace.status==='IN_PROGRESS'){closeRace=await status(staff2,closeRace,'RESOLVED');await status(owner,closeRace,'CLOSED');}
  milestone('并发接单与回复关闭统一parentCAS锁序、一胜一冲突且零部分事实');

  const waiting = await create(owner,'Unassigned follow-up');await reply(owner,waiting,'Still waiting');assert.equal(await prisma.notification.count({where:{tenantId:home.id,businessId:waiting.id,recipientUserId:{not:owner.id}}}),0);
  let inactive = await create(third,'Inactive assignee notification');inactive=await api(staff1.token,`/service-requests/${inactive.id}/claim`,'POST',{expectedVersion:1},200);
  await prisma.user.update({where:{id:staff1.id},data:{status:'DISABLED'}});const beforeInactive=await prisma.notification.count({where:{tenantId:home.id,businessId:inactive.id,recipientUserId:staff1.id}});await reply(third,inactive,'Follow up while staff unavailable');assert.equal(await prisma.notification.count({where:{tenantId:home.id,businessId:inactive.id,recipientUserId:staff1.id}}),beforeInactive);
  const beforeBad = await prisma.serviceRequest.count({where:{tenantId:home.id}});
  for(const extra of [{category:'INVALID'},{subject:' '},{subject:'x'.repeat(201)},{body:' '},{body:'x'.repeat(4001)},{requesterUserId:third.id},{assigneeUserId:staff2.id},{status:'CLOSED'}])await api(owner.token,'/service-requests','POST',{category:'OTHER',subject:'Invalid input',body:'Details',...extra},400);
  assert.equal(await prisma.serviceRequest.count({where:{tenantId:home.id}}),beforeBad);
  for(const route of ['/service-requests?page=0','/service-requests?pageSize=101','/service-requests?scope=all','/service-requests?status=INVALID',`/service-requests/${request.id}/messages?pageSize=101`])await api(owner.token,route,'GET',undefined,400);
  await api(owner.token,`/service-requests/${waiting.id}/messages`,'POST',{expectedVersion:2,body:'Spoof sender',senderId:staff2.id},400);await api(owner.token,`/service-requests/${waiting.id}/messages`,'POST',{expectedVersion:0,body:'Bad version'},400);
  await api(owner.token,`/service-requests/${waiting.id}/status`,'POST',{expectedVersion:2,status:'OPEN'},400);
  const foreignRequest=await create(outsider,'Foreign service');await api(staff2.token,`/service-requests/${foreignRequest.id}`,'GET',undefined,404);
  const queuePage1=await api(staff2.token,'/service-requests?scope=queue&pageSize=1'),queuePage2=await api(staff2.token,'/service-requests?scope=queue&pageSize=1&page=2');assert.equal(queuePage1.total,queuePage2.total);assert.notEqual(queuePage1.items[0].id,queuePage2.items[0].id);queuePage1.items.forEach(whitelist);
  milestone('无接单不广播、停用人员不通知、分页及显式输入白名单校验');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('员工服务隔离租户清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Services acceptance failed: ${safe(failure.stack || failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
