/* Isolated, opt-in local self membership HTTP acceptance; no existing tenant is changed. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(p => existsSync(path.join(p, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'self-membership-loader.cjs'));
runtimeRequire('dotenv').config({ path: path.join(root, '.env'), quiet: true });
assert.equal(process.env.ALLOW_LOCAL_HTTP_TESTS, 'yes', 'Set ALLOW_LOCAL_HTTP_TESTS=yes for isolated local fixtures');
const databaseUrl = process.env.HR_FOUNDATION_TEST_DATABASE_URL || process.env.DATABASE_URL;
const parsed = new URL(databaseUrl);
assert.ok(['postgres:', 'postgresql:'].includes(parsed.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) && parsed.port === '55432', 'Only loopback PostgreSQL55432 is allowed');
const apiUrl = new URL(process.env.HR_FOUNDATION_TEST_API_URL || 'http://127.0.0.1:4000/api/v1');
assert.ok(apiUrl.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(apiUrl.hostname) && apiUrl.port === '4000' && apiUrl.pathname === '/api/v1', 'Only loopback API4000 /api/v1 is allowed');
const { PrismaClient, Prisma } = runtimeRequire('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const tenantIds = [], stamp = randomUUID().slice(0, 8);
const password = randomBytes(24).toString('base64url');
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
  try { const text = await response.text(); data = text ? JSON.parse(text) : null; } catch { throw Error(`${method} ${route} returned non-JSON HTTP ${response.status}`); }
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
  const tenant = await prisma.tenant.create({ data: { slug: `cost-allocation-${stamp}`, name: 'Cost allocation acceptance' } });tenantIds.push(tenant.id);
  const codes = (await prisma.permission.findMany({ select: { code: true } })).map(row => row.code);
  async function role(code, permissions, scope = 'TENANT') {
    const row = await prisma.role.create({ data: { tenantId: tenant.id, code, name: code, dataScope: scope } });
    await prisma.rolePermission.createMany({ data: permissions.map(permissionCode => ({ tenantId: tenant.id, roleId: row.id, permissionCode })) });return row;
  }
  const adminRole = await role('cost_admin', codes), reviewRole = await role('cost_reviewer', ['organization.read','organization.changes.approve','employees.read']);
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '30m' } });
  const salt = randomBytes(16).toString('hex'), passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  async function user(name, assignedRole) {
    const row = await prisma.user.create({ data: { tenantId: tenant.id, email: `${name}@cost-allocation-fixture.local`, displayName: name, passwordHash } });
    if (assignedRole) await prisma.userRole.create({ data: { tenantId: tenant.id, userId: row.id, roleId: assignedRole.id } });
    const token = await jwt.signAsync({ sub: row.id, tenantId: tenant.id });secrets.push(token);return { ...row, token };
  }
  const admin = await user('admin', adminRole), reviewer = await user('reviewer', reviewRole), hrReviewer = await user('hr-reviewer', adminRole), subject = await user('subject'), unlinked = await user('unlinked');
  const token = admin.token;
  const org = await api(token, '/org-units', 'POST', { code: 'COST-COMPANY', name: 'Cost company', type: 'COMPANY' });
  const position = await api(token, '/positions', 'POST', { code: 'COST-POS', title: 'Contributor', orgUnitId: org.id, approvedHc: 10, approvedFte: 10, allowMultipleHolders: true });
  async function employee(code, linked) {
    const row = await api(token, '/employees', 'POST', { employeeNo: code, fullName: code, orgUnitId: org.id, positionId: position.id });
    await api(token, `/employees/${row.id}/confirm-arrival`, 'POST', undefined, 200);
    if (linked) await prisma.employee.update({ where: { id: row.id }, data: { userId: linked.id } });return row;
  }
  const person = await employee('COST-E1', subject), competing = await employee('COST-E2');
  const center = (code, name = code) => api(token, '/cost-centers', 'POST', { code, name });
  const a = await center('COST-A','Published original A'), b = await center('COST-B'), unused = await center('COST-UNUSED');
  const items = (first = 6000) => [{ costCenterId: a.id, basisPoints: first }, { costCenterId: b.id, basisPoints: 10000 - first }];
  const draft = (employeeId, distribution, effectiveAt) => api(token, '/organization/changes', 'POST', { kind: 'COST_ALLOCATION', resourceId: employeeId, reason: 'Complete cost allocation fixture', ...(effectiveAt ? { effectiveAt } : {}), payload: { items: distribution } });
  const submit = change => api(token, `/organization/changes/${change.id}/submit`, 'POST', { expectedVersion: change.version }, 200);
  const approve = (change, expected = 200) => api(reviewer.token, `/organization/changes/${change.id}/approve`, 'POST', { expectedVersion: change.version }, expected);
  async function publish(employeeId, distribution, effectiveAt) { return approve(await submit(await draft(employeeId, distribution, effectiveAt))); }
  const view = (employeeId = person.id, at) => api(token, `/organization/employees/${employeeId}/cost-allocations${at ? `?asOf=${encodeURIComponent(at)}` : ''}`);
  const initial = await view();assert.equal(initial.state,'UNCONFIGURED');assert.equal(initial.timelineVersion,0);assert.deepEqual(initial.history,[]);
  assert.equal((await api(subject.token,'/me/cost-allocations')).state,'UNCONFIGURED');assert.equal((await api(unlinked.token,'/me/cost-allocations')).linked,false);
  const personnel = await prisma.employmentAssignment.findMany({ where: { tenantId: tenant.id }, orderBy: { id: 'asc' } });
  const capacities = await prisma.positionCapacity.findMany({ where: { tenantId: tenant.id }, orderBy: { id: 'asc' } });
  const invalidGroups = [[], [{costCenterId:a.id,basisPoints:9999}], [{costCenterId:a.id,basisPoints:5000},{costCenterId:a.id,basisPoints:5000}], [{costCenterId:a.id,basisPoints:0},{costCenterId:b.id,basisPoints:10000}], [{costCenterId:a.id,basisPoints:9999.5},{costCenterId:b.id,basisPoints:0.5}]];
  const draftCount = await prisma.organizationChange.count({where:{tenantId:tenant.id}});
  for (const distribution of invalidGroups) await api(token,'/organization/changes','POST',{kind:'COST_ALLOCATION',resourceId:person.id,reason:'Invalid group',payload:{items:distribution}},400);
  assert.equal(await prisma.organizationChange.count({where:{tenantId:tenant.id}}),draftCount);
  const withdrawn = await submit(await draft(person.id,items()));
  const withdrawnResult = await api(token, `/organization/changes/${withdrawn.id}/withdraw`, 'POST', { expectedVersion: withdrawn.version }, 200);
  assert.equal(withdrawnResult.status, 'WITHDRAWN');assert.equal((await view()).state,'UNCONFIGURED');
  const firstDraft = await draft(person.id,items());assert.equal((await view()).state,'UNCONFIGURED');
  const firstPending = await submit(firstDraft);assert.equal((await view()).state,'UNCONFIGURED');
  await api(token,`/organization/changes/${firstPending.id}/approve`,'POST',{expectedVersion:firstPending.version},403);
  const first = await approve(firstPending);assert.equal(first.status,'PUBLISHED');
  const configured = await api(subject.token,'/me/cost-allocations');assert.equal(configured.state,'CONFIGURED');assert.equal(configured.allocation.items.reduce((sum,item)=>sum+item.basisPoints,0),10000);
  assert.deepEqual(Object.keys(configured).sort(),['allocation','asOf','linked','metadataScope','state']);
  assert.deepEqual(Object.keys(configured.allocation).sort(),['cancelledAt','id','items','validFrom','validTo','versionNo']);
  assert.ok(configured.allocation.items.every(item=>!('reason'in item)&&!('employeeId'in item)));
  const event = await prisma.organizationEvent.findFirst({where:{tenantId:tenant.id,changeId:first.id}});assert.deepEqual(event.payload.impacts,['COST_ALLOCATION']);
  assert.deepEqual(await prisma.employmentAssignment.findMany({where:{tenantId:tenant.id},orderBy:{id:'asc'}}),personnel);
  assert.deepEqual(await prisma.positionCapacity.findMany({where:{tenantId:tenant.id},orderBy:{id:'asc'}}),capacities);
  milestone('完整100%草稿零落库、禁止自审、仅审批角色发布、本人白名单与HC零变化');

  await api(token,`/cost-centers/${a.id}`,'PATCH',{name:'Renamed current A'});
  assert.equal((await api(subject.token,'/me/cost-allocations')).allocation.items.find(item=>item.costCenterId===a.id).name,'Published original A');
  const second = await publish(person.id,items(7000));
  assert.equal((await view(person.id,first.effectiveAt)).allocation.items.find(item=>item.costCenterId===a.id).name,'Published original A');
  assert.equal((await view()).allocation.items.find(item=>item.costCenterId===a.id).name,'Renamed current A');
  const futureAt = '2090-01-01T00:00:00.000Z', middleAt = '2080-01-01T00:00:00.000Z';
  const future = await publish(person.id,[{costCenterId:b.id,basisPoints:10000}],futureAt);
  await publish(person.id,items(3000),middleAt);
  assert.equal((await view()).allocation.items.find(item=>item.costCenterId===a.id).basisPoints,7000);
  assert.equal((await view(person.id,futureAt)).allocation.items[0].basisPoints,10000);
  assert.equal((await view(person.id,middleAt)).allocation.items.find(item=>item.costCenterId===a.id).basisPoints,3000);
  await publish(person.id,items(5000),futureAt);
  const historical = await view();assert.ok(historical.history.some(row=>row.validFrom===futureAt&&row.cancelledAt));
  assert.equal((await view(person.id,futureAt)).allocation.items.find(item=>item.costCenterId===a.id).basisPoints,5000);
  assert.equal((await view(person.id,second.effectiveAt)).allocation.items.find(item=>item.costCenterId===a.id).basisPoints,7000);
  milestone('历史标签冻结、未来发布不提前、前插保留后续排期及同日起点替换保历史');

  const staleOne = await submit(await draft(person.id,items(4000))), staleTwo = await submit(await draft(person.id,items(8000)));
  await approve(staleOne);const beforeStale = await view();await approve(staleTwo,409);assert.equal((await view()).timelineVersion,beforeStale.timelineVersion);assert.equal((await prisma.organizationChange.findUnique({where:{id:staleTwo.id}})).status,'PENDING');
  const competeOne = await submit(await draft(competing.id,[{costCenterId:a.id,basisPoints:10000}]));
  const competeTwo = await submit(await draft(competing.id,[{costCenterId:b.id,basisPoints:10000}]));
  const outcomes = await Promise.all([competeOne,competeTwo].map(async change=>{
    const response = await fetch(`${apiUrl.href}/organization/changes/${change.id}/approve`,{method:'POST',headers:{Authorization:`Bearer ${reviewer.token}`,'Content-Type':'application/json'},body:JSON.stringify({expectedVersion:change.version})});assert.ok([200,409].includes(response.status));return response.status;
  }));
  assert.equal(outcomes.filter(status=>status===200).length,1);assert.equal((await view(competing.id)).timelineVersion,1);
  assert.equal(await prisma.employeeCostAllocation.count({where:{tenantId:tenant.id,employeeId:competing.id}}),1);
  milestone('失效时间轴基线拒绝且并发首次发布只成功一笔');

  await api(token,`/cost-centers/${a.id}`,'PATCH',{active:false},409);
  const inactivePending = await submit(await draft(person.id,[{costCenterId:unused.id,basisPoints:10000}]));
  await api(token,`/cost-centers/${unused.id}`,'PATCH',{active:false});const beforeInactive = await view();await approve(inactivePending,409);assert.equal((await view()).timelineVersion,beforeInactive.timelineVersion);
  const foreign = await prisma.tenant.create({data:{slug:`cost-foreign-${stamp}`,name:'Foreign cost fixture'}});tenantIds.push(foreign.id);
  const foreignCenter = await prisma.costCenter.create({data:{tenantId:foreign.id,code:'FOREIGN',name:'Foreign center'}});
  const foreignPending = await submit(await draft(person.id,[{costCenterId:foreignCenter.id,basisPoints:10000}]));await approve(foreignPending,409);
  const scopedRole = await role('scoped_cost',['organization.read','organization.update'],'ORG_SUBTREE');
  await prisma.roleOrgScope.create({data:{tenantId:tenant.id,roleId:scopedRole.id,orgUnitId:org.id}});
  const unrelated = await role('unrelated_tenant',['hc.read']);const scoped = await user('scoped',scopedRole);await prisma.userRole.create({data:{tenantId:tenant.id,userId:scoped.id,roleId:unrelated.id}});
  await api(scoped.token,`/organization/employees/${person.id}/cost-allocations`,'GET',undefined,403);
  await api(scoped.token,'/organization/changes','POST',{kind:'COST_ALLOCATION',resourceId:person.id,reason:'Scope bypass attempt',payload:{items:items()}},403);
  const selfOther = await api(subject.token,`/me/cost-allocations?employeeId=${competing.id}&asOf=2099-01-01T00:00:00Z`);assert.equal(selfOther.allocation.id,(await api(subject.token,'/me/cost-allocations')).allocation.id);
  milestone('成本中心停用与引用复核、跨租户拒绝及四层权限不借范围');

  const pendingBeforeExit = await submit(await draft(person.id,items(9000)));
  await api(token,'/workflow-templates','PUT',{businessType:'EMPLOYEE_SEPARATION',name:'Separate HR review',expectedVersion:0,steps:[{name:'HR review',stepOrder:1,approverUserId:hrReviewer.id}]});
  const separation = await api(token,`/employees/${person.id}/change-requests`,'POST',{type:'SEPARATION',separationType:'VOLUNTARY',reason:'End allocation fixture'});
  const task = (await api(hrReviewer.token,'/workflow-tasks')).find(row=>row.instance.businessId===separation.id);assert.ok(task);
  const revisionBeforeExit = (await view()).timelineVersion;
  await api(hrReviewer.token,`/workflow-tasks/${task.id}/decision`,'POST',{decision:'APPROVED'},200);
  const ended = await view();assert.equal(ended.state,'UNCONFIGURED');assert.equal(ended.timelineVersion,revisionBeforeExit+1);assert.ok(ended.history.some(row=>row.cancelledAt&&row.validFrom===futureAt));
  assert.equal(await prisma.employeeCostAllocation.count({where:{tenantId:tenant.id,employeeId:person.id,cancelledAt:null,OR:[{validTo:null},{validTo:{gt:new Date()}}]}}),0);
  await approve(pendingBeforeExit,409);await api(subject.token,'/me/cost-allocations','GET',undefined,401);
  milestone('离职原子结束当前分配取消未来排期且旧待批基线失效');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('成本分配隔离租户清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Cost allocation acceptance failed: ${safe(failure.stack || failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
