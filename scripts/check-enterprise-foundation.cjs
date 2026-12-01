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
const databaseUrl = process.env.HR_FOUNDATION_TEST_DATABASE_URL || process.env.DATABASE_URL;
const parsed = new URL(databaseUrl);
assert.ok(['postgres:', 'postgresql:'].includes(parsed.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) && parsed.port === '55432', 'Foundation checks require loopback PostgreSQL on port 55432');
const apiUrl = new URL(process.env.HR_FOUNDATION_TEST_API_URL || 'http://127.0.0.1:4000/api/v1');
assert.ok(apiUrl.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(apiUrl.hostname) && apiUrl.port === '4000' && apiUrl.pathname === '/api/v1', 'Foundation checks require loopback API4000 /api/v1');
const { PrismaClient, Prisma } = runtimeRequire('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const tenantIds = [];
const secrets = [databaseUrl, process.env.JWT_ACCESS_SECRET];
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
  const tenant = await prisma.tenant.create({ data: { slug: `foundation-check-${stamp}`, name: `企业闭环隔离验证 ${stamp}` } }); tenantIds.push(tenant.id);
  const permissionCodes = (await prisma.permission.findMany({ select: { code: true } })).map(item => item.code);
  for (const code of ['employees.transfer','employees.separate','rbac.roles.update']) assert.ok(permissionCodes.includes(code), 'Required foundation permission exists');
  const adminRole = await prisma.role.create({ data: { tenantId: tenant.id, code: 'foundation_admin', name: '隔离测试管理员', dataScope: 'TENANT' } });
  await prisma.rolePermission.createMany({ data: permissionCodes.map(permissionCode => ({ tenantId: tenant.id, roleId: adminRole.id, permissionCode })) });
  const salt = randomBytes(16).toString('hex'), passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  assert.ok(process.env.JWT_ACCESS_SECRET, 'Local JWT secret must be configured');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '15m' } });
  const sign = async user => { const token = await jwt.signAsync({ sub: user.id, tenantId: tenant.id }); secrets.push(token); return token; };
  const createUser = async (name, role) => {
    const user = await prisma.user.create({ data: { tenantId: tenant.id, email: `${name}@foundation-check.local`, displayName: name, passwordHash } });
    if (role) await prisma.userRole.create({ data: { tenantId: tenant.id, userId: user.id, roleId: role.id } });
    return { ...user, token: await sign(user) };
  };
  const requester = await createUser('requester', adminRole), reviewer = await createUser('reviewer', adminRole), subject = await createUser('subject'), replacement = await createUser('replacement');
  const request = requester.token, review = reviewer.token;
  assert.equal((await api(request, '/me')).user.id, requester.id);
  const makeOrg = (code, parentId) => api(request, '/org-units', 'POST', { code, name: code, type: parentId ? 'DEPARTMENT' : 'COMPANY', ...(parentId ? { parentId } : {}) });
  const company = await makeOrg('FOUNDATION-COMPANY'), a = await makeOrg('FOUNDATION-A', company.id), b = await makeOrg('FOUNDATION-B', company.id);
  const makePosition = (code, org) => api(request, '/positions', 'POST', { code, title: code, orgUnitId: org.id, approvedHc: 1, approvedFte: 1, allowMultipleHolders: false });
  const source = await makePosition('FOUNDATION-SOURCE', a), target = await makePosition('FOUNDATION-TARGET', b), limited = await makePosition('FOUNDATION-LIMITED', b);
  const makeEmployee = async (employeeNo, position, user) => {
    const privateEmail = `${employeeNo.toLowerCase()}@fixture.local`;
    const employee = await api(request, '/employees', 'POST', { employeeNo, fullName: `隔离员工${employeeNo}`, email: privateEmail, phone: '13800000001', orgUnitId: position.orgUnitId, positionId: position.id });
    assert.ok(!('email' in employee) && !('phone' in employee), 'Creation response must contain work fields only');
    const arrived = await api(request, `/employees/${employee.id}/confirm-arrival`, 'POST', undefined, 200);
    assert.ok(!('email' in arrived) && !('phone' in arrived), 'Arrival response must not bypass private-field access');
    const arrivalAudits = await prisma.auditLog.findMany({ where: { tenantId: tenant.id, resourceId: employee.id } });
    assert.ok(!JSON.stringify(arrivalAudits).includes(privateEmail), 'Work mutation audits must not copy contact values');
    if (user) await prisma.employee.update({ where: { id: employee.id }, data: { userId: user.id } });
    return employee;
  };
  const employee = await makeEmployee('FOUNDATION-E01', source, subject);
  assert.equal(await prisma.employeeStatusPeriod.count({ where: { tenantId: tenant.id, employeeId: employee.id, status: 'ACTIVE' } }), 1, 'Employee status trigger must capture arrival');
  const initialPrimary = await prisma.employmentAssignment.findFirst({ where: { tenantId: tenant.id, employeeId: employee.id, kind: 'PRIMARY', cancelledAt: null, validTo: null } });
  assert.ok(initialPrimary);
  milestone('隔离租户、双人账号、真实组织岗位及到岗任职');

  const customRole = await api(request, '/roles', 'POST', { code: 'foundation_business_reader', name: '业务读取隔离角色', dataScope: 'TENANT', permissionCodes: ['employees.read'], orgUnitIds: [] });
  await api(request, `/users/${subject.id}/roles`, 'PUT', { roleIds: [customRole.id], expectedVersion: 1 });
  await api(subject.token, '/employees');
  let impact = await api(request, `/roles/${customRole.id}/impact`);
  assert.ok(impact.directUsers.some(user => user.userId === subject.id && user.employeeNo === employee.employeeNo));
  await prisma.$transaction(async tx => {
    await tx.userRole.deleteMany({ where: { tenantId: tenant.id, roleId: customRole.id, userId: subject.id } });
    await tx.userRole.create({ data: { tenantId: tenant.id, roleId: customRole.id, userId: replacement.id } });
  });
  const swapped = await api(request, `/roles/${customRole.id}/impact`);
  assert.equal(swapped.directUsers.length, impact.directUsers.length);
  await api(request, `/roles/${customRole.id}/state`, 'POST', { active: false, expectedVersion: impact.version, impactToken: impact.impactToken, reason: '相同人数换人必须刷新' }, 409);
  assert.equal((await prisma.role.findUnique({ where: { id: customRole.id } })).active, true);
  await prisma.$transaction(async tx => {
    await tx.userRole.deleteMany({ where: { tenantId: tenant.id, roleId: customRole.id, userId: replacement.id } });
    await tx.userRole.create({ data: { tenantId: tenant.id, roleId: customRole.id, userId: subject.id } });
  });
  impact = await api(request, `/roles/${customRole.id}/impact`);
  const inactive = await api(request, `/roles/${customRole.id}/state`, 'POST', { active: false, expectedVersion: impact.version, impactToken: impact.impactToken, reason: '真实JWT权限撤销验证' });
  assert.equal(inactive.active, false);
  assert.equal(await prisma.userRole.count({ where: { tenantId: tenant.id, roleId: customRole.id } }), 1, 'Disable retains role links');
  await api(subject.token, '/employees', 'GET', undefined, 403);
  await api(request, `/users/${replacement.id}/roles`, 'PUT', { roleIds: [customRole.id], expectedVersion: 1 }, 400);
  await api(request, `/positions/${source.id}/role-mappings`, 'POST', { roleId: customRole.id, validFrom: await time(), reason: '停用角色不可新映射' }, 400);
  impact = await api(request, `/roles/${customRole.id}/impact`);
  const enabled = await api(request, `/roles/${customRole.id}/state`, 'POST', { active: true, expectedVersion: impact.version, impactToken: impact.impactToken, reason: '恢复有效授权' });
  assert.equal(enabled.active, true); await api(subject.token, '/employees');
  assert.equal(await prisma.auditLog.count({ where: { tenantId: tenant.id, resourceId: customRole.id, action: { in: ['role.disable','role.enable'] } } }), 2);
  milestone('角色身份影响签名、禁用保历史、同JWT即时失权及启用恢复');

  const publishTemplate = (businessType, approverUserId, expectedVersion) => api(request, '/workflow-templates', 'PUT', { businessType, name: '独立人事复核', expectedVersion, steps: [{ name: 'HR复核', stepOrder: 1, approverUserId }] });
  await publishTemplate('EMPLOYEE_TRANSFER', requester.id, 0);
  const transferBody = { type: 'TRANSFER', targetPositionId: target.id, reason: '隔离跨组织转岗申请' };
  const changeCount = await prisma.employeeChange.count({ where: { tenantId: tenant.id } });
  await api(request, `/employees/${employee.id}/change-requests`, 'POST', transferBody, 400);
  assert.equal(await prisma.employeeChange.count({ where: { tenantId: tenant.id } }), changeCount, 'Self-approver submission must rollback its request');
  await publishTemplate('EMPLOYEE_TRANSFER', reviewer.id, 1);
  await publishTemplate('EMPLOYEE_SEPARATION', reviewer.id, 0);
  const taskFor = async change => {
    const task = (await api(review, '/workflow-tasks')).find(item => item.instance.businessId === change.id);
    assert.ok(task, 'A different HR must receive the employee-change task'); return task;
  };
  const submit = body => api(request, `/employees/${employee.id}/change-requests`, 'POST', body);
  const assertSourceUnchanged = async () => {
    const current = await prisma.employee.findUnique({ where: { id: employee.id } });
    assert.equal(current.positionId, source.id); assert.equal(current.orgUnitId, a.id); assert.equal(current.status, 'ACTIVE');
    assert.equal((await prisma.employmentAssignment.findUnique({ where: { id: initialPrimary.id } })).validTo, null);
    assert.equal(await prisma.employmentAssignment.count({ where: { tenantId: tenant.id, employeeId: employee.id } }), 1);
  };
  let change = await submit(transferBody); await assertSourceUnchanged();
  let task = await taskFor(change);
  const detail = await api(review, `/workflow-tasks/${task.id}`);
  assert.equal(detail.business.after.targetPositionId, target.id); assert.equal(detail.business.employee.employeeNo, employee.employeeNo);
  await api(review, `/workflow-tasks/${task.id}/decision`, 'POST', { decision: 'REJECTED', comment: '隔离拒绝验证' }, 200);
  await assertSourceUnchanged();
  assert.equal((await prisma.employeeChange.findUnique({ where: { id: change.id } })).after.status, 'REJECTED');
  change = await submit(transferBody); await assertSourceUnchanged(); task = await taskFor(change);
  await api(review, `/workflow-tasks/${task.id}/decision`, 'POST', { decision: 'APPROVED', comment: '隔离独立批准' }, 200);
  const transferred = await prisma.employee.findUnique({ where: { id: employee.id } });
  assert.equal(transferred.positionId, target.id); assert.equal(transferred.orgUnitId, b.id);
  const transferAudits = await prisma.auditLog.findMany({ where: { tenantId: tenant.id, resourceId: employee.id } });
  assert.ok(!JSON.stringify(transferAudits).includes(transferred.email), 'Approved transfer audit must not contain private contacts');
  const ended = await prisma.employmentAssignment.findUnique({ where: { id: initialPrimary.id } });
  const newPrimary = await prisma.employmentAssignment.findFirst({ where: { tenantId: tenant.id, employeeId: employee.id, kind: 'PRIMARY', cancelledAt: null, validTo: null } });
  assert.equal(ended.validTo.getTime(), newPrimary.validFrom.getTime()); assert.equal(newPrimary.positionId, target.id);
  await api(review, `/workflow-tasks/${task.id}/decision`, 'POST', { decision: 'APPROVED' }, 409);
  const listed = await api(request, '/employee-change-requests');
  assert.ok(listed.some(item => item.id === change.id && item.after.status === 'APPROVED' && item.workflow.status === 'APPROVED' && item.employee.employeeNo === employee.employeeNo));
  milestone('异动申请零正式变更、自审回滚、另人拒绝不执行及最终批准原子迁岗');

  const capacityChange = await submit({ ...transferBody, targetPositionId: limited.id, reason: '待审批期间容量竞争' });
  const capacityTask = await taskFor(capacityChange);
  const occupant = await makeEmployee('FOUNDATION-OCCUPANT', limited);
  await api(review, `/workflow-tasks/${capacityTask.id}/decision`, 'POST', { decision: 'APPROVED' }, 409);
  assert.equal((await prisma.workflowInstance.findUnique({ where: { id: capacityTask.instanceId } })).status, 'PENDING');
  assert.equal((await prisma.workflowTask.findUnique({ where: { id: capacityTask.id } })).status, 'PENDING');
  assert.equal((await prisma.employee.findUnique({ where: { id: employee.id } })).positionId, target.id);
  assert.equal((await prisma.employmentAssignment.findUnique({ where: { id: newPrimary.id } })).validTo, null);
  await api(review, `/workflow-tasks/${capacityTask.id}/decision`, 'POST', { decision: 'REJECTED' }, 200);
  milestone('容量期间被录用占用返回409且工作流、员工与任职均回滚');

  const narrowRole = await prisma.role.create({ data: { tenantId: tenant.id, code: 'foundation_scoped', name: '组织范围隔离验证', dataScope: 'ORG_SUBTREE' } });
  await prisma.rolePermission.createMany({ data: ['organization.read','employees.read'].map(permissionCode => ({ tenantId: tenant.id, roleId: narrowRole.id, permissionCode })) });
  await prisma.roleOrgScope.create({ data: { tenantId: tenant.id, roleId: narrowRole.id, orgUnitId: a.id } });
  const narrow = await createUser('scoped', narrowRole);
  const scopedSnapshot = await api(narrow.token, '/organization/snapshot');
  assert.ok(scopedSnapshot.units.some(unit => unit.id === a.id));
  assert.ok(!scopedSnapshot.units.some(unit => unit.id === b.id));
  assert.ok(!scopedSnapshot.positions.some(position => position.orgUnitId === b.id));
  const ancestor = scopedSnapshot.units.find(unit => unit.id === company.id);
  assert.ok(ancestor?.contextOnly); assert.equal(ancestor.directCount, null);
  await api(narrow.token, `/organization/chart?rootId=${b.id}`, 'GET', undefined, 403);
  await api(narrow.token, `/employees/${occupant.id}`, 'GET', undefined, 404);
  assert.ok(!JSON.stringify(await api(narrow.token, `/employees?q=${encodeURIComponent(occupant.employeeNo)}`)).includes(occupant.employeeNo));
  milestone('同租户组织域外根拒绝、明细搜索不漏及祖先仅路径');

  const currentAt = await time(), futureAt = plus(currentAt, 86400000);
  const secondary = await prisma.employmentAssignment.create({ data: { tenantId: tenant.id, employeeId: employee.id, positionId: source.id, kind: 'SECONDARY', workloadFte: 0.1, hcUnits: 0, validFrom: currentAt, validTo: futureAt, reason: '离职兼岗清理夹具' } });
  const future = await prisma.employmentAssignment.create({ data: { tenantId: tenant.id, employeeId: employee.id, positionId: source.id, kind: 'SECONDARY', workloadFte: 0.1, hcUnits: 0, validFrom: futureAt, reason: '离职未来任岗清理夹具' } });
  const reservation = await prisma.positionReservation.create({ data: { tenantId: tenant.id, employeeId: employee.id, positionId: source.id, plannedAssignmentId: future.id, reservedHc: 0, reservedFte: 0.1, validFrom: futureAt, reason: '离职未来预留夹具' } });
  const override = await prisma.assignmentReportingOverride.create({ data: { tenantId: tenant.id, sourceAssignmentId: secondary.id, targetPositionId: limited.id, type: 'DOTTED', mode: 'ADD', validFrom: currentAt, reason: '离职个人汇报覆盖夹具' } });
  const beforeSeparation = await time(); await api(subject.token, '/me');
  const separation = await submit({ type: 'SEPARATION', separationType: 'VOLUNTARY', reason: '隔离主动离职原因验证' });
  assert.equal((await prisma.employee.findUnique({ where: { id: employee.id } })).status, 'ACTIVE');
  const separationTask = await taskFor(separation);
  await api(review, `/workflow-tasks/${separationTask.id}/decision`, 'POST', { decision: 'APPROVED', comment: '独立人事离职批准' }, 200);
  assert.equal((await prisma.employee.findUnique({ where: { id: employee.id } })).status, 'SEPARATED');
  const separationRecord = await prisma.employeeChange.findUnique({ where: { id: separation.id } });
  assert.equal(separationRecord.separationType, 'VOLUNTARY'); assert.equal(separationRecord.reason, '隔离主动离职原因验证'); assert.equal(separationRecord.after.status, 'APPROVED');
  assert.equal(await prisma.employmentAssignment.count({ where: { tenantId: tenant.id, employeeId: employee.id, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } }), 0);
  assert.ok((await prisma.employmentAssignment.findUnique({ where: { id: future.id } })).cancelledAt);
  assert.equal((await prisma.positionReservation.findUnique({ where: { id: reservation.id } })).status, 'RELEASED');
  assert.ok((await prisma.assignmentReportingOverride.findUnique({ where: { id: override.id } })).validTo);
  const periods = await prisma.employeeStatusPeriod.findMany({ where: { tenantId: tenant.id, employeeId: employee.id } });
  assert.ok(periods.some(period => period.status === 'ACTIVE' && period.validTo)); assert.ok(periods.some(period => period.status === 'SEPARATED' && !period.validTo));
  assert.ok(periods.some(period => period.status === 'ACTIVE' && period.validFrom <= new Date(beforeSeparation) && period.validTo > new Date(beforeSeparation)));
  await api(subject.token, '/me', 'GET', undefined, 401);
  const finalSnapshot = await api(request, '/organization/snapshot');
  assert.equal(row(finalSnapshot, 'positions', target.id).actualCount, 0);
  assert.equal(row(finalSnapshot, 'positions', target.id).occupancyHc, 0);
  assert.equal(await prisma.userRole.count({ where: { tenantId: tenant.id, userId: subject.id, roleId: customRole.id } }), 1, 'Separation invalidates employment without deleting role history');
  milestone('批准离职类型原因、主兼未来任职和预留释放、历史状态及原JWT失效');
  const lastAdminRole = await api(request, '/roles', 'POST', {code:'custom_last_admin',name:'唯一自定义管理员验证',dataScope:'TENANT',permissionCodes,orgUnitIds:[]});
  const actingAdmin = await api(request, '/me');
  await prisma.userRole.deleteMany({where:{tenantId:tenant.id}});
  await prisma.userRole.create({data:{tenantId:tenant.id,userId:actingAdmin.user.id,roleId:lastAdminRole.id}});
  const currentGrants = await api(request, `/users/${actingAdmin.user.id}/roles`);
  await api(request, `/users/${actingAdmin.user.id}/roles`, 'PUT', {roleIds:[],expectedVersion:currentGrants.version},409);
  await api(request, `/roles/${lastAdminRole.id}`, 'PUT', {name:'移除全部管理权限',dataScope:'SELF',permissionCodes:[],orgUnitIds:[],expectedVersion:lastAdminRole.version},409);
  assert.equal((await api(request, '/me')).permissionCodes.includes('rbac.users.assign_roles'),true);
  milestone('自定义最后管理员解绑和角色降权被阻止且原授权保留');

}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('隔离测试租户全部清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Foundation integration failed: ${safe(failure.stack || failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
