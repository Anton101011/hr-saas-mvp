/* Isolated, opt-in HTTP + PostgreSQL integration checks. No existing tenant is mutated. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(p => existsSync(path.join(p, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Install local Prisma runtime dependencies first');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'integration-loader.cjs'));
runtimeRequire('dotenv').config({ path: path.join(root, '.env'), quiet: true });
assert.equal(process.env.ALLOW_LOCAL_HTTP_TESTS, 'yes', 'Set ALLOW_LOCAL_HTTP_TESTS=yes to authorize isolated local fixture writes');
const databaseUrl = process.env.HR_ORG_TEST_DATABASE_URL || process.env.DATABASE_URL;
const parsed = new URL(databaseUrl);
assert.ok(['postgres:', 'postgresql:'].includes(parsed.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) && parsed.port === '55432', 'Organization checks require loopback PostgreSQL on port 55432');
const apiUrl = new URL(process.env.HR_ORG_TEST_API_URL || 'http://127.0.0.1:4000/api/v1');
assert.ok(apiUrl.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(apiUrl.hostname) && apiUrl.port === '4000' && apiUrl.pathname === '/api/v1', 'Organization checks require loopback API4000 /api/v1');
const { PrismaClient, Prisma } = runtimeRequire('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const tenantIds = [];
const secrets = [databaseUrl];
const password = randomBytes(24).toString('base64url'); secrets.push(password);
const stamp = randomUUID().slice(0, 8);
const milestone = text => console.log(`MILESTONE: ${text} PASS`);
function safe(message) {
  let result = String(message);
  for (const secret of secrets) if (secret) result = result.split(secret).join('[redacted]');
  return result.replace(/(?:postgres(?:ql)?:\/\/)[^\s]+/g, '[database redacted]').replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token redacted]').slice(0, 1200);
}
async function api(token, route, method = 'GET', body, expected) {
  const response = await fetch(apiUrl.href.replace(/\/$/, '') + route, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000) });
  const text = await response.text(); let data;
  try { data = text ? JSON.parse(text) : null; } catch { throw Error(`${method} ${route}: expected JSON (HTTP ${response.status})`); }
  const wanted = expected ?? (method === 'POST' ? 201 : 200);
  assert.equal(response.status, wanted, safe(`${method} ${route}: expected ${wanted}, received ${response.status}: ${JSON.stringify(data?.message ?? data?.error ?? '')}`));
  return data;
}
const time = async () => (await prisma.$queryRaw`SELECT clock_timestamp() AS now`)[0].now.toISOString();
const plus = (value, milliseconds) => new Date(new Date(value).getTime() + milliseconds).toISOString();
const row = (snapshot, collection, id) => { const found = snapshot[collection].find(item => item.id === id); assert.ok(found, `Missing ${collection} fixture`); return found; };
async function cleanup() {
  for (const tenantId of [...tenantIds].reverse()) {
    // Restrict every deletion to an ID created by this process. Retry FK dependents
    // rather than disabling constraints or deleting any global permission records.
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
      if (retry.length === pending.length) throw Error(`Cleanup unresolved FK dependencies: ${retry.map(m => m.name).join(',')}`);
      pending = retry;
    }
    await prisma.tenant.delete({ where: { id: tenantId } });
    assert.equal(await prisma.tenant.count({ where: { id: tenantId } }), 0);
  }
}
async function main() {
  const tenant = await prisma.tenant.create({ data: { slug: `org-check-${stamp}`, name: `组织模块隔离验证 ${stamp}` } }); tenantIds.push(tenant.id);
  const other = await prisma.tenant.create({ data: { slug: `org-check-other-${stamp}`, name: '隔离边界验证' } }); tenantIds.push(other.id);
  const permissionCodes = (await prisma.permission.findMany({ select: { code: true } })).map(p => p.code);
  assert.ok(permissionCodes.includes('organization.changes.approve'), 'Runtime permissions must include organization.changes.approve');
  const role = await prisma.role.create({ data: { tenantId: tenant.id, code: 'integration_tenant_admin', name: '隔离租户测试角色', dataScope: 'TENANT' } });
  await prisma.rolePermission.createMany({ data: permissionCodes.map(permissionCode => ({ tenantId: tenant.id, roleId: role.id, permissionCode })) });
  const salt = randomBytes(16).toString('hex');
  const passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  const users = {};
  for (const name of ['requester', 'reviewer']) {
    users[name] = await prisma.user.create({ data: { tenantId: tenant.id, email: `${name}@org-check.local`, displayName: name, passwordHash } });
    await prisma.userRole.create({ data: { tenantId: tenant.id, userId: users[name].id, roleId: role.id } });
  }
  // Public login deliberately accepts only the configured local tenant. Sign
  // isolated fixture tokens with the same local test runtime secret instead.
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  assert.ok(process.env.JWT_ACCESS_SECRET, 'Local JWT signing secret must be configured');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '15m' } });
  const sign = async user => { const token = await jwt.signAsync({ sub: user.id, tenantId: tenant.id }); secrets.push(token); return token; };
  const tokens = {};
  for (const name of Object.keys(users)) tokens[name] = await sign(users[name]);
  assert.equal((await api(tokens.requester, '/me')).user.id, users.requester.id);
  const request = tokens.requester, review = tokens.reviewer;
  const snapshot = (at, knownAt) => api(request, `/organization/snapshot${at || knownAt ? '?' + new URLSearchParams({ ...(at ? { asOf: at } : {}), ...(knownAt ? { knownAt } : {}) }) : ''}`);
  async function change(kind, resourceId, payload, effectiveAt, options = {}) {
    let item = await api(request, '/organization/changes', 'POST', { kind, resourceId, payload, reason: '隔离集成验证', ...(effectiveAt ? { effectiveAt } : {}) });
    if (options.stale) {
      const body = { kind, resourceId, payload, reason: '隔离集成更新', expectedVersion: item.version, ...(effectiveAt ? { effectiveAt } : {}) };
      item = await api(request, `/organization/changes/${item.id}`, 'PATCH', body);
      await api(request, `/organization/changes/${item.id}`, 'PATCH', body, 409);
    }
    item = await api(request, `/organization/changes/${item.id}/submit`, 'POST', { expectedVersion: item.version }, 200);
    if (options.self) await api(request, `/organization/changes/${item.id}/approve`, 'POST', { expectedVersion: item.version }, 403);
    return api(review, `/organization/changes/${item.id}/approve`, 'POST', { expectedVersion: item.version, note: '独立复核' }, options.status ?? 200);
  }
  const makeOrg = (code, parentId) => api(request, '/org-units', 'POST', { code, name: code, type: parentId ? 'DEPARTMENT' : 'COMPANY', ...(parentId ? { parentId } : {}) });
  const company = await makeOrg('ORG-COMPANY'); const a = await makeOrg('ORG-A', company.id); const b = await makeOrg('ORG-B', company.id);
  const managed=await api(request,'/organization/departments','POST',{code:'MANAGED',name:'抽屉新建部门',type:'DEPARTMENT',parentId:company.id,reason:'新部门接口验证'});
  assert.equal(managed.parentId,company.id);
  const imported=await api(request,'/organization/departments/import','POST',{reason:'整批事务导入验证',rows:[{code:'IMPORT-CHILD',name:'导入子部门',type:'TEAM',parentCode:'IMPORT-PARENT'},{code:'IMPORT-PARENT',name:'导入父部门',type:'DEPARTMENT',parentCode:company.code}]});
  assert.equal(imported.createdCount,2);
  const importParent=await prisma.orgUnit.findFirst({where:{tenantId:tenant.id,code:'IMPORT-PARENT'}}),importChild=await prisma.orgUnit.findFirst({where:{tenantId:tenant.id,code:'IMPORT-CHILD'}});
  assert.equal(importChild.parentId,importParent.id);
  await api(request,'/organization/departments/import','POST',{reason:'失败不应写入任何行',rows:[{code:'NEVER-WRITTEN',name:'不得部分写入',type:'TEAM'},{code:'BAD-PARENT',name:'上级不存在',type:'TEAM',parentCode:'MISSING'}]},400);
  assert.equal(await prisma.orgUnit.count({where:{tenantId:tenant.id,code:{in:['NEVER-WRITTEN','BAD-PARENT']}}}),0);
  milestone('部门新增、Excel拓扑整批导入及失败零写入');
  const makePosition = (code, org, cap = 1) => api(request, '/positions', 'POST', { code, title: code, orgUnitId: org.id, approvedHc: cap, approvedFte: cap, allowMultipleHolders: cap > 1 });
  const leader = await makePosition('ORG-LEADER', a); const empty = await makePosition('ORG-MOVABLE', a); const hcPosition = await makePosition('ORG-HC', b);
  const legacyDraft=await api(request,`/positions/${empty.id}/versions`,'POST',{title:'仅生成草稿的岗位名称',reason:'旧入口禁止绕过审批'});
  assert.equal(legacyDraft.status,'DRAFT');
  const legacyCapDraft=await api(request,`/positions/${empty.id}/capacities`,'POST',{approvedHc:9,approvedFte:9,reason:'旧编制入口仅草稿'});
  assert.equal(legacyCapDraft.status,'DRAFT');
  await change('ORG',managed.id,{name:'维护后部门',primaryPositionId:leader.id,actingPositionId:empty.id,actingValidTo:new Date(Date.now()+86400000).toISOString()});
  const managedSnapshot=row(await snapshot(),'units',managed.id);
  assert.equal(managedSnapshot.name,'维护后部门');assert.equal(managedSnapshot.leadership.find(l=>l.kind==='PRIMARY').positionId,leader.id);assert.equal(managedSnapshot.leadership.find(l=>l.kind==='ACTING').positionId,empty.id);
  await change('ORG',managed.id,{primaryPositionId:null,actingPositionId:null});
  assert.equal(row(await snapshot(),'units',managed.id).leadership.length,0);
  const baseAt = await time(); const initial = await snapshot(baseAt);
  assert.equal(row(initial,'positions',empty.id).title,'ORG-MOVABLE');
  assert.equal(row(initial,'positions',empty.id).approvedHc,1);
  await change('POSITION',empty.id,{approvedHc:2,approvedFte:2});
  assert.equal(row(await snapshot(),'positions',empty.id).approvedHc,2);
  assert.equal(row(initial, 'units', a.id).parentId, company.id); assert.equal(row(initial, 'positions', empty.id).staffingStatus, 'UNDER');
  milestone('独立租户、双人权限、组织岗位创建');
  const family = await api(request, '/organization/catalog/families', 'POST', { code: 'ENG', name: '工程族' });
  const category = await api(request, '/organization/catalog/categories', 'POST', { code: 'SWE', name: '软件类', familyId: family.id });
  const sequence = await api(request, '/organization/catalog/sequences', 'POST', { code: 'IC', name: '专业序列' });
  const grade = await api(request, '/organization/catalog/grades', 'POST', { code: 'G5', name: '五级', rank: 5, sequenceId: sequence.id });
  const jd = await api(request, '/organization/catalog/jds', 'POST', { code: 'JD-LEAD', name: '负责人职责' });
  async function publishJD(jdId, content) {
    const draft = await api(request, '/organization/jd-drafts', 'POST', { jdId, content, reason: '集成验证岗位职责发布' });
    const submitted = await api(request, `/organization/jd-drafts/${draft.id}/submit`, 'POST', { expectedVersion: draft.version });
    const published = await api(review, `/organization/jd-drafts/${draft.id}/decision`, 'POST', { expectedVersion: submitted.version, decision: 'APPROVED' });
    const versions = await api(request, `/organization/jds/${jdId}/versions`);
    const version = versions.find(item => item.id === published.publishedVersionId);
    assert.ok(version, 'Independent review must create a published JD version');
    return version;
  }
  await api(request, `/organization/jds/${jd.id}/versions`, 'POST', { content: '禁止绕过独立审核' }, 400);
  const v1 = await publishJD(jd.id, '版本一：团队职责');
  const v2 = await publishJD(jd.id, '版本二：治理职责');
  assert.equal(v2.versionNo, v1.versionNo + 1);
  assert.equal((await api(request, `/organization/jds/${jd.id}/versions`)).length, 2);
  const jdAt = await time(); await api(request, `/organization/positions/${leader.id}/jds`, 'POST', { jdVersionId: v2.id, validFrom: jdAt, reason: '生效职责版本' });
  assert.equal((await api(request, `/organization/positions/${leader.id}/jds`))[0].jdVersionId, v2.id);
  const secondJD=await api(request,'/organization/catalog/jds','POST',{code:'JD-SECOND',name:'第二份岗位职责'});
  const secondJDVersion=await publishJD(secondJD.id, '可同时关联的独立说明书');
  await api(request,`/organization/positions/${leader.id}/jds`,'POST',{jdVersionId:secondJDVersion.id,validFrom:jdAt,reason:'多份JD同时生效'});
  assert.equal((await api(request,`/organization/positions/${leader.id}/jds`)).length,2);
  await api(request,`/organization/positions/${leader.id}/jds`,'POST',{jdVersionId:v1.id,validFrom:jdAt,reason:'同一JD不同版本禁止重叠'},409);
  await api(request, '/organization/catalog/salary-bands', 'POST', { gradeId: grade.id, currency: 'CNY', minAmount: 10000, maxAmount: 20000, validFrom: jdAt, reason: '薪酬带验证' });
  const foreignFamily = await prisma.jobFamily.create({ data: { tenantId: other.id, code: 'FOREIGN', name: '其他租户' } });
  await api(request, '/organization/catalog/categories', 'POST', { code: 'BAD', name: '跨租户禁止', familyId: foreignFamily.id }, 400);
  await api(request, `/organization/catalog/families/${family.id}`, 'PATCH', { active: false }, 409);
  const catalog = await api(request, '/organization/catalog');
  assert.ok(catalog.categories.some(c => c.id === category.id)); assert.ok(catalog.grades.some(g => g.id === grade.id)); assert.ok(!catalog.families.some(f => f.id === foreignFamily.id));
  milestone('主数据、JD不可变版本、薪酬带与租户隔离');
  const employee1 = await prisma.employee.create({ data: { tenantId: tenant.id, employeeNo: 'E-OLD', fullName: '原任负责人', orgUnitId: a.id, positionId: leader.id, status: 'ACTIVE' } });
  const assignedAt = await time();
  const assignment1 = await prisma.employmentAssignment.create({ data: { tenantId: tenant.id, employeeId: employee1.id, positionId: leader.id, kind: 'PRIMARY', validFrom: assignedAt, reason: '原任负责人任职' } });
  assert.equal(await prisma.employeeStatusPeriod.count({ where: { tenantId: tenant.id, employeeId: employee1.id, status: 'ACTIVE' } }), 1, 'Status period trigger must run');
  await api(request, `/organization/org-units/${a.id}/leaders`, 'POST', { positionId: leader.id, kind: 'PRIMARY', selection: 'PRIMARY_HOLDER', validFrom: assignedAt, reason: '岗位锚定负责人' });
  const beforeSwap = await time();
  assert.equal(row(await snapshot(beforeSwap), 'positions', leader.id).actualCount, 1);
  const employee2 = await prisma.employee.create({ data: { tenantId: tenant.id, employeeNo: 'E-NEW', fullName: '新任负责人', orgUnitId: a.id, positionId: leader.id, status: 'ACTIVE' } });
  const swappedAt = await time();
  await prisma.$transaction(async tx => {
    await tx.employmentAssignment.update({ where: { id: assignment1.id }, data: { validTo: swappedAt } });
    await tx.employmentAssignment.create({ data: { tenantId: tenant.id, employeeId: employee2.id, positionId: leader.id, kind: 'PRIMARY', validFrom: swappedAt, reason: '新任负责人任职' } });
    await tx.employee.update({ where: { id: employee1.id }, data: { status: 'SEPARATED' } });
  });
  const leadersAt = at => api(request, `/organization/org-units/${a.id}/leaders?${new URLSearchParams({ asOf: at })}`);
  assert.deepEqual((await leadersAt(beforeSwap))[0].holders.map(h => h.id), [employee1.id]);
  assert.deepEqual((await leadersAt(await time()))[0].holders.map(h => h.id), [employee2.id]);
  assert.equal(row(await snapshot(beforeSwap), 'units', a.id).directCount, 1);
  await prisma.employee.update({ where: { id: employee2.id }, data: { status: 'SUSPENDED' } });
  const suspendedAt = await time(); const suspended = row(await snapshot(suspendedAt), 'units', a.id);
  assert.equal(suspended.directCount, 1); assert.equal(suspended.suspendedCount, 1); assert.equal(suspended.leadership[0].vacant, false); assert.equal(suspended.leadership[0].holders[0].status,'SUSPENDED'); assert.equal(suspended.leadership[0].holders[0].available,false);
  const virtual = await api(request, '/organization/catalog/virtual-orgs', 'POST', { code: 'PROJECT', name: '虚拟项目组', type: 'PROJECT' });
  const membership = await api(request, `/organization/virtual-orgs/${virtual.id}/members`, 'POST', { employeeId: employee2.id, memberRole: '项目成员', validFrom: suspendedAt, reason: '项目参与' });
  assert.equal((await api(request, `/organization/virtual-orgs/${virtual.id}/members`))[0].id, membership.id);
  assert.equal(row(await snapshot(), 'units', a.id).directCount, 1, 'Virtual memberships do not double-count staffing');
  milestone('岗位负责人换任、历史状态、停职口径与虚拟成员');
  const center = await api(request, '/cost-centers', 'POST', { code: 'ORG-CC', name: '岗位成本中心' });
  const job = await api(request, '/jobs', 'POST', { code: 'ORG-JOB', title: '专业职务模板' });
  const jobVersion = await api(request, `/jobs/${job.id}/versions`, 'POST', { title: '专业职务模板', familyId: family.id, categoryId: category.id, sequenceId: sequence.id, reason: '职务字典关联' });
  assert.equal(jobVersion.categoryId, category.id);
  const foreignOrg = await prisma.orgUnit.create({ data: { tenantId: other.id, code: 'FOREIGN-ORG', name: '其他租户组织', type: 'COMPANY' } });
  await api(request, '/organization/changes', 'POST', { kind: 'ORG', resourceId: foreignOrg.id, payload: { name: '禁止跨租户' }, reason: '边界验证' }, 404);
  assert.equal((await api(request, `/organization/org-units/${foreignOrg.id}/versions`)).length, 0);
  const moveAt = plus(await time(), 86400000);
  await change('POSITION', empty.id, { orgUnitId: b.id, jobId: job.id, gradeId: grade.id, costCenterId: center.id }, moveAt, { stale: true, self: true });
  assert.equal(row(await snapshot(baseAt), 'positions', empty.id).orgUnitId, a.id);
  const futurePosition = row(await snapshot(plus(moveAt, 1000)), 'positions', empty.id); assert.equal(futurePosition.orgUnitId, b.id); assert.equal(futurePosition.gradeId, grade.id); assert.equal(futurePosition.jobId, job.id); assert.equal(futurePosition.costCenterId, center.id); assert.equal(futurePosition.costCenterSource, 'POSITION');
  await change('ORG', a.id, { name: '调整后部门', parentOrgUnitId: b.id }, moveAt);
  assert.equal(row(await snapshot(baseAt), 'units', a.id).parentId, company.id);
  assert.equal(row(await snapshot(plus(moveAt, 1000)), 'units', a.id).parentId, b.id);
  await change('ORG', company.id, { parentOrgUnitId: a.id }, plus(moveAt, 1000), { status: 409 });
  const history = await api(request, `/organization/org-units/${a.id}/versions`);
  const originalVersion = history.find(v => !v.recordedTo && new Date(v.validFrom) <= new Date(baseAt)); assert.ok(originalVersion);
  const knownBefore = await time();
  await change('ORG', a.id, { correctVersionId: originalVersion.id, name: '历史名称更正' });
  assert.equal(row(await snapshot(baseAt, knownBefore), 'units', a.id).name, 'ORG-A');
  assert.equal(row(await snapshot(baseAt), 'units', a.id).name, '历史名称更正');
  const revised = await api(request, `/organization/org-units/${a.id}/versions`); assert.ok(revised.some(v => v.recordedTo));
  milestone('双人审批、防自审、版本冲突、定时迁移、周期及双时态更正');
  await change('ORG_CAPACITY', a.id, { scope: 'DIRECT', approvedHc: 2, approvedFte: 2 });
  const capacity = row(await snapshot(), 'units', a.id).capacity.direct;
  assert.equal(capacity.approvedHc, 2); assert.equal(capacity.actualCount, 1); assert.equal(capacity.availableHc, 1);
  const over = await makePosition('ORG-OVER', b, 1);
  for (let i = 0; i < 2; i++) {
    const employee = await prisma.employee.create({ data: { tenantId: tenant.id, employeeNo: `OVER-${i}`, fullName: `超编验证${i}`, orgUnitId: b.id, positionId: over.id, status: 'ACTIVE' } });
    await prisma.employmentAssignment.create({ data: { tenantId: tenant.id, employeeId: employee.id, positionId: over.id, kind: 'PRIMARY', validFrom: await time(), reason: '仅隔离租户超编口径夹具' } });
  }
  const overState = row(await snapshot(), 'positions', over.id); assert.equal(overState.staffingStatus, 'OVER'); assert.equal(overState.overHc, 1); assert.equal(overState.availableHc, 0);
  milestone('组织编制发布、剩余HC、空缺及超编统计');
  const routingAnchor = await makePosition('ROUTING-PRIMARY', b);
  const actingAnchor = await makePosition('ROUTING-ACTING', b);
  const upperAnchor = await makePosition('ROUTING-UPPER', company);
  const approvalRole = await prisma.role.create({ data: { tenantId: tenant.id, code: 'routing_approval', name: '组织子树HC复核', dataScope: 'ORG_SUBTREE' } });
  await prisma.rolePermission.createMany({ data: ['hc.approve', 'workflows.tasks.read_self', 'workflows.tasks.decide'].map(permissionCode => ({ tenantId: tenant.id, roleId: approvalRole.id, permissionCode })) });
  await prisma.roleOrgScope.create({ data: { tenantId: tenant.id, roleId: approvalRole.id, orgUnitId: company.id } });
  const routing = {};
  for (const [name, position] of [['old', routingAnchor], ['new', routingAnchor], ['acting', actingAnchor], ['upper', upperAnchor]]) {
    const user = await prisma.user.create({ data: { tenantId: tenant.id, email: `${name}-holder@org-check.local`, displayName: `${name} holder`, passwordHash } });
    const employee = await prisma.employee.create({ data: { tenantId: tenant.id, employeeNo: `ROUTING-${name}`, fullName: `${name} 负责人`, orgUnitId: position.orgUnitId, positionId: position.id, status: 'ACTIVE', userId: user.id } });
    await prisma.userRole.create({ data: { tenantId: tenant.id, userId: user.id, roleId: approvalRole.id } });
    const assignment = name === 'new' ? null : await prisma.employmentAssignment.create({ data: { tenantId: tenant.id, employeeId: employee.id, positionId: position.id, kind: 'PRIMARY', validFrom: await time(), reason: '组织审批岗位任职夹具' } });
    routing[name] = { user, employee, assignment, token: await sign(user) };
  }
  const bindAt = await time();
  await api(request, `/organization/org-units/${b.id}/leaders`, 'POST', { positionId: routingAnchor.id, kind: 'PRIMARY', selection: 'PRIMARY_HOLDER', validFrom: bindAt, reason: '组织主要负责人审批锚点' });
  const actingBinding = await api(request, `/organization/org-units/${b.id}/leaders`, 'POST', { positionId: actingAnchor.id, kind: 'ACTING', selection: 'ANY_ONE', validFrom: bindAt, validTo: plus(bindAt, 3600000), reason: '临时代理优先级验证' });
  const upperBinding = await api(request, `/organization/org-units/${company.id}/leaders`, 'POST', { positionId: upperAnchor.id, kind: 'PRIMARY', selection: 'PRIMARY_HOLDER', validFrom: bindAt, reason: '上级组织后备负责人' });
  const template = await api(request, '/workflow-templates', 'PUT', { businessType: 'HC_REQUEST', name: '组织岗位负责人审批', expectedVersion: 0, steps: [{ name: '有效负责人复核', stepOrder: 1, approverOrgLeader: true }] });
  assert.equal(template.steps[0].approverOrgLeader, true);
  const fiscalYear = new Date().getUTCFullYear();
  const concurrentOrg=await makeOrg('ORG-CONCURRENT',company.id);
  const concurrentA=await makePosition('CONCURRENT-A',concurrentOrg),concurrentB=await makePosition('CONCURRENT-B',concurrentOrg);
  await change('ORG_CAPACITY',concurrentOrg.id,{scope:'DIRECT',approvedHc:1,approvedFte:1});
  const concurrentRequests=[];
  for(const position of [concurrentA,concurrentB]){
    const budget=await api(request,'/hc-budgets','PUT',{orgUnitId:concurrentOrg.id,positionId:position.id,fiscalYear,plannedCount:1});
    concurrentRequests.push(await api(request,'/hc-requests','POST',{budgetId:budget.id,orgUnitId:concurrentOrg.id,positionId:position.id,requestedCount:1,neededBy:`${fiscalYear}-12-28`,reason:'同组织不同岗位并发申请'}));
  }
  const concurrentResponses=await Promise.all(concurrentRequests.map(hc=>fetch(apiUrl.href.replace(/\/$/,'')+`/hc-requests/${hc.id}/submit`,{method:'POST',headers:{Authorization:`Bearer ${request}`},signal:AbortSignal.timeout(20000)})));
  assert.deepEqual(concurrentResponses.map(r=>r.status).sort(),[200,409],'Serializable org capacity must admit exactly one competing submission');
  assert.equal(row(await snapshot(),'units',concurrentOrg.id).capacity.direct.pendingHc,1);
  milestone('跨岗位并发申请不突破组织HC或FTE');

  const budget = await api(request, '/hc-budgets', 'PUT', { orgUnitId: b.id, positionId: hcPosition.id, fiscalYear, plannedCount: 1 });
  const hcBody = { budgetId: budget.id, orgUnitId: b.id, positionId: hcPosition.id, requestedCount: 1, neededBy: `${fiscalYear}-12-28`, reason: '隔离HC占用验证' };
  const hc = await api(request, '/hc-requests', 'POST', hcBody);
  await api(request, `/hc-requests/${hc.id}/submit`, 'POST', undefined, 200);
  await api(request, '/hc-requests', 'POST', hcBody, 409);
  const nextYearBudget=await api(request,'/hc-budgets','PUT',{orgUnitId:b.id,positionId:hcPosition.id,fiscalYear:fiscalYear+1,plannedCount:1});
  await api(request,'/hc-requests','POST',{...hcBody,budgetId:nextYearBudget.id,neededBy:`${fiscalYear+1}-06-01`},409);
  const hcSnapshot = row(await snapshot(), 'positions', hcPosition.id); assert.equal(hcSnapshot.pendingHc, 1); assert.equal(hcSnapshot.availableHc, 0);
  const taskFor = async name => (await api(routing[name].token, '/workflow-tasks')).find(task => task.instance.businessId === hc.id);
  const actingTask = await taskFor('acting'); assert.ok(actingTask, 'ACTING must route before PRIMARY');
  assert.equal(await taskFor('old'), undefined);
  // Advance only this isolated binding to an already elapsed validTo boundary.
  // The resolver must use effective periods, without a cron or explicit reroute.
  await prisma.orgLeadershipBinding.update({ where: { id: actingBinding.id }, data: { validTo: await time() } });
  const oldTask = await taskFor('old'); assert.ok(oldTask, 'Expired ACTING must fall back to current PRIMARY');
  assert.equal((await prisma.workflowTask.findUnique({ where: { id: actingTask.id } })).status, 'SKIPPED');
  const holderSwitchAt = await time();
  await prisma.$transaction(async tx => {
    await tx.employmentAssignment.update({ where: { id: routing.old.assignment.id }, data: { validTo: holderSwitchAt } });
    await tx.employmentAssignment.create({ data: { tenantId: tenant.id, employeeId: routing.new.employee.id, positionId: routingAnchor.id, kind: 'PRIMARY', validFrom: holderSwitchAt, reason: '待办未决期间负责人换任' } });
  });
  const newTask = await taskFor('new'); assert.ok(newTask, 'New holder list must refresh existing pending routing');
  assert.equal((await prisma.workflowTask.findUnique({ where: { id: oldTask.id } })).status, 'SKIPPED');
  await api(routing.old.token, `/workflow-tasks/${oldTask.id}`, 'GET', undefined, 403);
  await api(routing.old.token, `/workflow-tasks/${oldTask.id}/decision`, 'POST', { decision: 'APPROVED', comment: '旧任职禁止继续审批' }, 409);
  milestone('真实HC占用、代理优先与过期、未决待办岗位换任及旧人拒绝');
  await prisma.employee.update({ where: { id: routing.new.employee.id }, data: { status: 'SUSPENDED' } });
  const upperTask = await taskFor('upper'); assert.ok(upperTask, 'Suspension must route pending approval to effective ancestor leader');
  assert.equal((await prisma.workflowTask.findUnique({ where: { id: newTask.id } })).status, 'SKIPPED');
  await prisma.orgLeadershipBinding.update({ where: { id: upperBinding.id }, data: { validTo: await time() } });
  assert.equal(await taskFor('upper'), undefined);
  assert.equal((await prisma.workflowInstance.findUnique({ where: { id: upperTask.instanceId } })).status, 'PENDING');
  assert.equal(await prisma.organizationEvent.count({ where: { tenantId: tenant.id, resourceId: upperTask.instanceId, type: 'APPROVAL_ROUTING_BLOCKED' } }), 1);
  await taskFor('upper');
  assert.equal(await prisma.organizationEvent.count({ where: { tenantId: tenant.id, resourceId: upperTask.instanceId, type: 'APPROVAL_ROUTING_BLOCKED' } }), 1, 'Unchanged blocked routing must not duplicate events');
  await prisma.employee.update({ where: { id: routing.new.employee.id }, data: { status: 'ACTIVE' } });
  const recoveredTask = await taskFor('new'); assert.ok(recoveredTask, 'Restored holder must receive a recovered pending task');
  await api(routing.new.token, `/workflow-tasks/${recoveredTask.id}/decision`, 'POST', { decision: 'APPROVED', comment: '恢复后有效负责人实际审批' }, 200);
  assert.equal((await prisma.hCRequest.findUnique({ where: { id: hc.id } })).status, 'APPROVED');
  assert.equal((await prisma.workflowInstance.findUnique({ where: { id: recoveredTask.instanceId } })).status, 'APPROVED');
  assert.ok(await prisma.organizationEvent.count({ where: { tenantId: tenant.id, resourceId: recoveredTask.instanceId, type: 'ROUTING_UPDATED' } }) >= 3);
  milestone('停职上溯、无负责人阻断去重、恢复重路由及有效新负责人审批');

  // Keep chart fixtures after the workflow/capacity checks so their new staff
  // and deliberately missing capacity cannot change earlier expectations.
  const chart = (at, rootId, capacityMode = 'ORG_APPROVED_SUBTREE', maxDepartmentDepth, token = request) => api(token, `/organization/chart?${new URLSearchParams({ asOf: at, ...(rootId ? { rootId } : {}), capacityMode, ...(maxDepartmentDepth ? { maxDepartmentDepth: String(maxDepartmentDepth) } : {}) })}`);
  const oldChart = await chart(beforeSwap, a.id);
  assert.equal(oldChart.asOf, beforeSwap); assert.equal(oldChart.scopeRootId, a.id);
  assert.equal(row(oldChart, 'nodes', a.id).onPostCount, 1);
  const suspendedChart = await chart(suspendedAt, a.id);
  assert.equal(row(suspendedChart, 'nodes', a.id).onPostCount, 0);
  assert.equal(row(suspendedChart, 'nodes', a.id).occupiedHc, 1, 'Suspension still occupies HC');
  assert.equal(row(suspendedChart, 'nodes', a.id).departmentDepth, 1);
  const movedChart = await chart(plus(moveAt, 1000), a.id, 'POSITION_ROLLUP', 1);
  const movedNode = row(movedChart, 'nodes', a.id);
  assert.equal(movedNode.departmentDepth, 2, 'Selecting a D2 root must not relabel it D1');
  assert.equal(movedNode.parentId, b.id); assert.equal(movedNode.hierarchyLabel, '二级部门');
  assert.equal(row(movedChart, 'nodes', b.id).contextOnly, true);
  for (const node of movedChart.nodes.filter(n => n.contextOnly)) assert.deepEqual([node.approvedHc, node.onPostCount, node.occupiedHc], [null, null, null]);

  const chartRoot = await makeOrg('CHART-ROOT', company.id);
  const chartChild = await makeOrg('CHART-CHILD', chartRoot.id);
  const chartZero = await makeOrg('CHART-ZERO', chartRoot.id);
  const chartStaff = await makePosition('CHART-STAFF', chartChild, 8);
  const zeroPosition = await makePosition('CHART-ZERO-POSITION', chartZero, 0);
  const chartSecondary = await makePosition('CHART-SECONDARY', chartRoot);
  const incompletePosition = await makePosition('CHART-MISSING-CAPACITY', chartRoot);
  await change('ORG_CAPACITY', chartRoot.id, { scope: 'DIRECT', approvedHc: 50, approvedFte: 50 });
  await change('ORG_CAPACITY', chartRoot.id, { scope: 'SUBTREE', approvedHc: 10, approvedFte: 10 });
  await prisma.positionCapacity.deleteMany({ where: { tenantId: tenant.id, positionId: incompletePosition.id } });
  for (const status of ['ACTIVE', 'PENDING_EXIT', 'SUSPENDED']) {
    const employee = await prisma.employee.create({ data: { tenantId: tenant.id, employeeNo: `CHART-${status}`, fullName: `不得出现在组织图-${status}`, orgUnitId: chartChild.id, positionId: chartStaff.id, status } });
    await prisma.employmentAssignment.create({ data: { tenantId: tenant.id, employeeId: employee.id, positionId: chartStaff.id, kind: 'PRIMARY', hcUnits: 1, validFrom: await time(), reason: '组织图在岗与占编独立验证' } });
    if (status === 'ACTIVE') await prisma.employmentAssignment.create({ data: { tenantId: tenant.id, employeeId: employee.id, positionId: chartSecondary.id, kind: 'SECONDARY', hcUnits: 1, validFrom: await time(), reason: '兼岗不重复人头但保留占编' } });
  }
  const chartAt = await time();
  const approvedChart = await chart(chartAt, chartRoot.id);
  assert.equal(approvedChart.asOf, chartAt); assert.equal(approvedChart.capacityMode, 'ORG_APPROVED_SUBTREE');
  assert.deepEqual(approvedChart.summary, { approvedHc: 10, onPostCount: 2, occupiedHc: 4, reservedHc: 0, pendingHc: 0, overHc: 0, budgetOverHc: 0 });
  assert.equal(row(approvedChart, 'nodes', chartRoot.id).approvedHc, 10, 'DIRECT must not mix into SUBTREE capacity');
  assert.equal(row(approvedChart, 'nodes', chartChild.id).approvedHc, null, 'Missing organization approval is unknown');
  const rollupChart = await chart(chartAt, chartRoot.id, 'POSITION_ROLLUP');
  assert.deepEqual(rollupChart.summary, { approvedHc: null, onPostCount: 2, occupiedHc: 4, reservedHc: 0, pendingHc: 0, overHc: null, budgetOverHc: null });
  assert.equal(row(rollupChart, 'nodes', chartChild.id).approvedHc, 8);
  assert.equal(row(rollupChart, 'nodes', chartZero.id).approvedHc, 0, 'Explicit zero capacity must remain known zero');
  assert.equal(row(await chart(chartAt, chartZero.id, 'POSITION_ROLLUP'), 'nodes', chartZero.id).approvedHc, 0);
  assert.equal(await prisma.positionCapacity.count({ where: { tenantId: tenant.id, positionId: zeroPosition.id, approvedHc: 0 } }), 1);
  const truncatedChart = await chart(chartAt, chartRoot.id, 'ORG_APPROVED_SUBTREE', 1);
  assert.ok(!truncatedChart.nodes.some(n => n.id === chartChild.id));
  assert.equal(row(truncatedChart, 'nodes', chartRoot.id).hasChildren, true);
  assert.deepEqual(truncatedChart.summary, approvedChart.summary, 'Truncation must not change full-subtree metrics');
  assert.equal(approvedChart.nodes.filter(n => !n.contextOnly).reduce((n, item) => n + item.onPostCount, 0) > approvedChart.summary.onPostCount, true, 'Summary is not a sum across hierarchy levels');
  assert.deepEqual(Object.keys(approvedChart).sort(), ['asOf', 'capacityMode', 'historyStartsAt', 'nodes', 'positions', 'scopeRootId', 'summary', 'warnings']);
  const allowedNodeFields = new Set(['id', 'parentId', 'name', 'code', 'orgType', 'treeDepth', 'departmentDepth', 'departmentBandDepth', 'hierarchyLabel', 'approvedHc', 'onPostCount', 'occupiedHc', 'hasChildren', 'contextOnly', 'costCenterId', 'costCenterCode', 'costCenterName', 'reservedHc', 'pendingHc', 'overHc', 'budgetOverHc', 'gradeSummary', 'ungradedPositionCount']);
  for (const node of approvedChart.nodes) assert.ok(Object.keys(node).every(key => allowedNodeFields.has(key)), 'Chart exposes graph fields only');
  assert.ok(!JSON.stringify(approvedChart).includes('不得出现在组织图'));
  await api(request, `/organization/chart?${new URLSearchParams({ asOf: chartAt, rootId: foreignOrg.id })}`, 'GET', undefined, 404);
  await api(request, `/organization/chart?${new URLSearchParams({ asOf: chartAt, rootId: randomUUID() })}`, 'GET', undefined, 404);
  await api(request, '/organization/chart?maxDepartmentDepth=0', 'GET', undefined, 400);
  const beforeBaseline = await chart(plus(approvedChart.historyStartsAt, -1000));
  assert.deepEqual(beforeBaseline.nodes, []); assert.deepEqual(beforeBaseline.summary, { approvedHc: null, onPostCount: null, occupiedHc: null, reservedHc: null, pendingHc: null, overHc: null, budgetOverHc: null }); assert.ok(beforeBaseline.warnings.length);
  // A narrow grant for this exact action cannot borrow a tenant-wide grant
  // for an unrelated action from a second role.
  const narrowRole = await prisma.role.create({ data: { tenantId: tenant.id, code: 'chart_narrow_read', name: '组织图窄范围读取验证', dataScope: 'ORG_SUBTREE' } });
  const unrelatedRole = await prisma.role.create({ data: { tenantId: tenant.id, code: 'chart_unrelated_tenant', name: '非组织租户权限验证', dataScope: 'TENANT' } });
  await prisma.rolePermission.createMany({ data: [{ tenantId: tenant.id, roleId: narrowRole.id, permissionCode: 'organization.read' }, { tenantId: tenant.id, roleId: unrelatedRole.id, permissionCode: 'employees.read' }] });
  await prisma.roleOrgScope.create({ data: { tenantId: tenant.id, roleId: narrowRole.id, orgUnitId: chartRoot.id } });
  const narrowUser = await prisma.user.create({ data: { tenantId: tenant.id, email: 'chart-narrow@org-check.local', displayName: 'chart narrow', passwordHash } });
  await prisma.userRole.createMany({ data: [narrowRole, unrelatedRole].map(r => ({ tenantId: tenant.id, userId: narrowUser.id, roleId: r.id })) });
  const narrowToken = await sign(narrowUser);
  const narrowChart = await api(narrowToken, `/organization/chart?${new URLSearchParams({ asOf: chartAt, rootId: chartRoot.id })}`);
  assert.ok(narrowChart.nodes.some(n => n.id === chartRoot.id && !n.contextOnly));
  assert.ok(!narrowChart.nodes.some(n => n.id === b.id));
  await api(narrowToken, `/organization/chart?${new URLSearchParams({ asOf: chartAt, rootId: b.id })}`, 'GET', undefined, 403);
  milestone('组织图同一时点、真实级次、双编制口径、在岗占编、路径脱敏及租户权限');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('隔离测试租户全部清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Organization integration failed: ${safe(failure.stack||failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
