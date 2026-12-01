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
  const tenant = await prisma.tenant.create({ data: { slug: `project-allocation-${stamp}`, name: 'Project allocation acceptance' } }); tenantIds.push(tenant.id);
  const codes = (await prisma.permission.findMany({ select: { code: true } })).map(row => row.code);
  const role = await prisma.role.create({ data: { tenantId: tenant.id, code: 'project_hr', name: 'Project HR', dataScope: 'TENANT' } });
  await prisma.rolePermission.createMany({ data: codes.map(permissionCode => ({ tenantId: tenant.id, roleId: role.id, permissionCode })) });
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '20m' } });
  const salt = randomBytes(16).toString('hex'), passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  async function user(name, admin = false) {
    const row = await prisma.user.create({ data: { tenantId: tenant.id, email: `${name}@project-allocation-fixture.local`, displayName: name, passwordHash } });
    if (admin) await prisma.userRole.create({ data: { tenantId: tenant.id, userId: row.id, roleId: role.id } });
    const token = await jwt.signAsync({ sub: row.id, tenantId: tenant.id }); secrets.push(token); return { ...row, token };
  }
  const admin = await user('admin', true), reviewer = await user('reviewer', true), subject = await user('subject');
  const token = admin.token;
  const org = await api(token, '/org-units', 'POST', { code: 'PROJECT-COMPANY', name: 'Project company', type: 'COMPANY' });
  const position = await api(token, '/positions', 'POST', { code: 'PROJECT-POS', title: 'Contributor', orgUnitId: org.id, approvedHc: 10, approvedFte: 10, allowMultipleHolders: true });
  const target = await api(token, '/positions', 'POST', { code: 'PROJECT-TARGET', title: 'Transferred contributor', orgUnitId: org.id, approvedHc: 10, approvedFte: 10, allowMultipleHolders: true });
  async function employee(code, fte, linked) {
    const row = await api(token, '/employees', 'POST', { employeeNo: code, fullName: code, orgUnitId: org.id, positionId: position.id, workloadFte: fte });
    await api(token, `/employees/${row.id}/confirm-arrival`, 'POST', undefined, 200);
    if (linked) await prisma.employee.update({ where: { id: row.id }, data: { userId: linked.id } });
    return row;
  }
  const person = await employee('PROJECT-E1', 0.5, subject);
  const concurrent = await employee('PROJECT-E2', 1);
  const project = (code, type = 'PROJECT') => api(token, '/organization/catalog/virtual-orgs', 'POST', { code, name: code, type });
  const first = await project('PROJECT-A'), second = await project('PROJECT-B'), committee = await project('COMMITTEE', 'COMMITTEE');
  const member = (project, employee, extra = {}) => api(token, `/organization/virtual-orgs/${project.id}/members`, 'POST', { employeeId: employee.id, memberRole: 'Contributor', validFrom: new Date(Date.now() - 60000).toISOString(), reason: 'Project assignment fixture', ...extra });
  let a = await member(first, person), b = await member(second, person);const committeeMember = await member(committee, person);
  const allocate = (membership, plannedFte, extra = {}, expected = 201) => api(token, `/organization/virtual-memberships/${membership.id}/allocation`, 'POST', { expectedVersion: membership.version, plannedFte, reason: 'Plan contribution', ...extra }, expected);
  const memberList = await api(token, `/organization/virtual-orgs/${first.id}/members`);
  assert.equal(memberList[0].employee.employeeNo, 'PROJECT-E1');
  assert.equal('email' in memberList[0].employee, false);assert.equal('phone' in memberList[0].employee, false);
  const before = await prisma.employmentAssignment.findMany({ where: { tenantId: tenant.id }, orderBy: { id: 'asc' } });
  const beforeCapacity = await prisma.positionCapacity.findMany({ where: { tenantId: tenant.id }, orderBy: { id: 'asc' } });
  const initial = await api(subject.token, '/me/virtual-organizations');
  assert.equal(initial.allocation.primaryFte, 0.5);assert.equal(initial.allocation.unknownProjectCount, 2);assert.equal(initial.allocation.availableFte, null);
  a = await allocate(a, 0.3);
  const partial = await api(subject.token, '/me/virtual-organizations');assert.equal(partial.allocation.status, 'UNKNOWN');assert.equal(partial.allocation.knownProjectFte, 0.3);
  const countBeforeRejected = await prisma.virtualOrgMembership.count({ where: { tenantId: tenant.id } });
  await allocate(b, 0.3, {}, 409);
  assert.equal(await prisma.virtualOrgMembership.count({ where: { tenantId: tenant.id } }), countBeforeRejected);
  assert.equal((await prisma.virtualOrgMembership.findUnique({ where: { id: b.id } })).version, 1);
  b = await allocate(b, 0.2);
  const full = await api(subject.token, '/me/virtual-organizations');assert.equal(full.allocation.status, 'FULL');assert.equal(full.allocation.knownProjectFte, 0.5);assert.equal(full.allocation.availableFte, 0);
  assert.deepEqual(await prisma.employmentAssignment.findMany({ where: { tenantId: tenant.id }, orderBy: { id: 'asc' } }), before);
  assert.deepEqual(await prisma.positionCapacity.findMany({ where: { tenantId: tenant.id }, orderBy: { id: 'asc' } }), beforeCapacity);
  milestone('部分工时跨项目投入、未知覆盖、超额零写入及HC任职不变');

  await allocate(committeeMember, 0.1, {}, 400);
  await allocate(a, 0.1, { expectedVersion: 99 }, 409);
  await allocate(a, 0.1, { effectiveAt: '2020-01-01T00:00:00Z' }, 400);
  await api(subject.token, `/organization/virtual-memberships/${a.id}/allocation`, 'POST', { expectedVersion: a.version, plannedFte: 0, reason: 'No elevated rights' }, 403);
  for (const invalid of [{ plannedFte: 1.1 }, { plannedFte: -0.1 }, { plannedFte: 0.1234 }, { expectedVersion: 0 }, { effectiveAt: null }, { employeeId: person.id }]) {
    await allocate(a, 0.1, invalid, 400);
  }
  const foreign = await prisma.tenant.create({ data: { slug: `project-foreign-${stamp}`, name: 'Foreign project fixture' } });tenantIds.push(foreign.id);
  const foreignOrg = await prisma.orgUnit.create({ data: { tenantId: foreign.id, code: 'F', name: 'Foreign', type: 'COMPANY' } });
  const foreignPosition = await prisma.position.create({ data: { tenantId: foreign.id, orgUnitId: foreignOrg.id, code: 'F', title: 'Foreign' } });
  const foreignEmployee = await prisma.employee.create({ data: { tenantId: foreign.id, employeeNo: 'F', fullName: 'Foreign', orgUnitId: foreignOrg.id, positionId: foreignPosition.id } });
  const foreignProject = await prisma.virtualOrg.create({ data: { tenantId: foreign.id, code: 'F', name: 'Foreign', type: 'PROJECT' } });
  const foreignMember = await prisma.virtualOrgMembership.create({ data: { tenantId: foreign.id, employeeId: foreignEmployee.id, virtualOrgId: foreignProject.id, memberRole: 'Foreign', validFrom: new Date(), reason: 'Foreign fixture' } });
  await allocate(foreignMember, 0.1, {}, 404);
  milestone('投入角色类型、时间精度、版本和跨租户隔离');

  const boundary = new Date('2090-01-01T00:00:00Z');
  const future = await allocate(a, 0.1, { effectiveAt: boundary.toISOString() });
  const old = await prisma.virtualOrgMembership.findUnique({ where: { id: a.id } });
  assert.equal(old.validTo.toISOString(), boundary.toISOString());assert.equal(Number(old.plannedFte), 0.3);assert.equal(future.seriesId, a.seriesId || a.id);
  const atBoundary = await prisma.virtualOrgMembership.findMany({ where: { tenantId: tenant.id, employeeId: person.id, virtualOrgId: first.id, cancelledAt: null, validFrom: { lte: boundary }, OR: [{ validTo: null }, { validTo: { gt: boundary } }] } });
  assert.equal(atBoundary.length, 1);assert.equal(atBoundary[0].id, future.id);
  const current = await api(subject.token, '/me/virtual-organizations');assert.equal(current.items.find(item => item.id === a.id).plannedFte, 0.3);
  await api(token, `/organization/virtual-memberships/${a.id}/end`, 'POST', {}, 201);
  assert.ok((await prisma.virtualOrgMembership.findUnique({ where: { id: future.id } })).cancelledAt);
  await allocate(future, 0.1, {}, 409);
  milestone('生效日期半开分段、历史保留及结束关系收回未来投入');

  const concurrentA = await member(first, concurrent), concurrentB = await member(second, concurrent);
  const outcomes = await Promise.all([concurrentA, concurrentB].map(async membership => {
    const response = await fetch(`${apiUrl.href}/organization/virtual-memberships/${membership.id}/allocation`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedVersion: 1, plannedFte: 0.7, reason: 'Concurrent project planning' }) });
    assert.ok([201, 409].includes(response.status));return response.status;
  }));
  assert.equal(outcomes.filter(status => status === 201).length, 1);
  const configured = await prisma.virtualOrgMembership.findMany({ where: { tenantId: tenant.id, employeeId: concurrent.id, cancelledAt: null, validTo: null, plannedFte: { not: null } } });
  assert.equal(configured.length, 1);assert.equal(Number(configured[0].plannedFte), 0.7);
  milestone('跨项目并发配置同一员工只允许一笔超额竞争成功');

  await api(token, `/employees/${person.id}/transfers`, 'POST', { targetPositionId: target.id, workloadFte: 0.1, reason: 'Insufficient transfer capacity' }, 409);
  assert.equal((await prisma.employee.findUnique({ where: { id: person.id } })).positionId, position.id);
  await api(token, '/workflow-templates', 'PUT', { businessType: 'EMPLOYEE_TRANSFER', name: 'Independent transfer review', expectedVersion: 0, steps: [{ name: 'Review', stepOrder: 1, approverUserId: reviewer.id }] });
  const transfer = await api(token, `/employees/${person.id}/change-requests`, 'POST', { type: 'TRANSFER', targetPositionId: target.id, workloadFte: 0.2, reason: 'Pending transfer budget' });
  b = await allocate(b, 0.4);
  const task = (await api(reviewer.token, '/workflow-tasks')).find(task => task.instance.businessId === transfer.id);assert.ok(task);
  const assignmentsBeforeApproval = await prisma.employmentAssignment.findMany({ where: { tenantId: tenant.id, employeeId: person.id }, orderBy: { id: 'asc' } });
  await api(reviewer.token, `/workflow-tasks/${task.id}/decision`, 'POST', { decision: 'APPROVED' }, 409);
  assert.deepEqual(await prisma.employmentAssignment.findMany({ where: { tenantId: tenant.id, employeeId: person.id }, orderBy: { id: 'asc' } }), assignmentsBeforeApproval);
  assert.equal((await prisma.workflowInstance.findUnique({ where: { id: transfer.workflowId } })).status, 'PENDING');
  b = await allocate(b, 0.2);
  await api(reviewer.token, `/workflow-tasks/${task.id}/decision`, 'POST', { decision: 'APPROVED' }, 200);
  assert.equal((await api(subject.token, '/me/virtual-organizations')).allocation.primaryFte, 0.2);
  milestone('直接转岗降FTE阻断、待批期间投入变化使批准原子回滚及修复后批准');

  await api(token, '/workflow-templates', 'PUT', { businessType: 'EMPLOYEE_SEPARATION', name: 'Independent separation review', expectedVersion: 0, steps: [{ name: 'Review', stepOrder: 1, approverUserId: reviewer.id }] });
  const scheduled = await member(first, person, { validFrom: new Date('2095-01-01').toISOString() });
  const separation = await api(token, `/employees/${person.id}/change-requests`, 'POST', { type: 'SEPARATION', separationType: 'VOLUNTARY', reason: 'Project membership release' });
  const separationTask = (await api(reviewer.token, '/workflow-tasks')).find(task => task.instance.businessId === separation.id);
  await api(reviewer.token, `/workflow-tasks/${separationTask.id}/decision`, 'POST', { decision: 'APPROVED' }, 200);
  assert.equal(await prisma.virtualOrgMembership.count({ where: { tenantId: tenant.id, employeeId: person.id, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } }), 0);
  assert.ok((await prisma.virtualOrgMembership.findUnique({ where: { id: scheduled.id } })).cancelledAt);
  await api(token, `/organization/virtual-orgs/${second.id}/members`, 'POST', { employeeId: person.id, memberRole: 'Former contributor', validFrom: new Date().toISOString(), reason: 'Attempt to rejoin after separation' }, 409);
  await api(subject.token, '/me/virtual-organizations', 'GET', undefined, 401);
  milestone('批准离职收回当前及未来协作关系并禁止离职后重新加入');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('项目投入隔离租户清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Project allocation acceptance failed: ${safe(failure.stack || failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
