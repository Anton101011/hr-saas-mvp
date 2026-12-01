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
const databaseUrl = process.env.HR_STANDARDS_TEST_DATABASE_URL || process.env.DATABASE_URL;
const parsed = new URL(databaseUrl);
assert.ok(['postgres:', 'postgresql:'].includes(parsed.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) && parsed.port === '55432', 'Standards/planning checks require loopback PostgreSQL on port 55432');
const apiUrl = new URL(process.env.HR_STANDARDS_TEST_API_URL || 'http://127.0.0.1:4000/api/v1');
assert.ok(apiUrl.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(apiUrl.hostname) && apiUrl.port === '4000' && apiUrl.pathname === '/api/v1', 'Standards/planning checks require loopback API4000 /api/v1');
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
  const tenant = await prisma.tenant.create({ data: { slug: `standards-planning-check-${stamp}`, name: `岗位标准与规划隔离验证 ${stamp}` } }); tenantIds.push(tenant.id);
  const permissionCodes = (await prisma.permission.findMany({ select: { code: true } })).map(row => row.code);
  const role = await prisma.role.create({ data: { tenantId: tenant.id, code: 'isolated_planning_hr', name: '隔离人事治理角色', dataScope: 'TENANT' } });
  await prisma.rolePermission.createMany({ data: permissionCodes.map(permissionCode => ({ tenantId: tenant.id, roleId: role.id, permissionCode })) });
  const salt = randomBytes(16).toString('hex'), passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  assert.ok(process.env.JWT_ACCESS_SECRET, 'Local JWT secret must be configured');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '15m' } });
  async function user(name, administrator = false) {
    const item = await prisma.user.create({ data: { tenantId: tenant.id, email: `${name}@standards-check.local`, displayName: name, passwordHash } });
    if (administrator) await prisma.userRole.create({ data: { tenantId: tenant.id, roleId: role.id, userId: item.id } });
    const token = await jwt.signAsync({ sub: item.id, tenantId: tenant.id }); secrets.push(token); return { ...item, token };
  }
  const author = await user('author', true), reviewer = await user('reviewer', true), employeeUser = await user('employee'), otherUser = await user('other-employee');
  const request = author.token, review = reviewer.token;
  const company = await api(request, '/org-units', 'POST', { code: 'STANDARDS-CO', name: '标准与规划公司', type: 'COMPANY' });
  const department = await api(request, '/org-units', 'POST', { code: 'STANDARDS-DEPT', name: '既有部门', type: 'DEPARTMENT', parentId: company.id });
  const position = async code => api(request, '/positions', 'POST', { code, title: code, orgUnitId: department.id, approvedHc: 1, approvedFte: 1, allowMultipleHolders: false });
  const primary = await position('STANDARDS-PRIMARY'), alternate = await position('STANDARDS-ALTERNATE'), closing = await position('STANDARDS-CLOSING');
  const arrive = async (employeeNo, target, account) => {
    const item = await api(request, '/employees', 'POST', { employeeNo, fullName: `隔离员工${employeeNo}`, orgUnitId: target.orgUnitId, positionId: target.id });
    await api(request, `/employees/${item.id}/confirm-arrival`, 'POST', undefined, 200);
    if (account) await prisma.employee.update({ where: { id: item.id }, data: { userId: account.id } });
    return item;
  };
  const employee = await arrive('STANDARDS-E1', primary, employeeUser);
  const sparePosition = await position('STANDARDS-SPARE');
  const otherEmployee = await arrive('STANDARDS-E2', sparePosition, otherUser);
  await api(employeeUser.token, '/organization/plans', 'GET', undefined, 403);
  milestone('隔离租户双人HR、普通员工和真实到岗任职');

  const jd = await api(request, '/organization/catalog/jds', 'POST', { code: 'STANDARDS-JD', name: '固定岗位职责' });
  await api(request, `/organization/jds/${jd.id}/versions`, 'POST', { content: '旧入口不可直接发布' }, 400);
  const content1 = '版本一：岗位职责和任职资格，固定版本不得被后续发布覆盖';
  let draft = await api(request, '/organization/jd-drafts', 'POST', { jdId: jd.id, language: 'zh-CN', content: content1, reason: '岗位职责初次发布' });
  draft = await api(request, `/organization/jd-drafts/${draft.id}/submit`, 'POST', { expectedVersion: draft.version });
  await api(request, `/organization/jd-drafts/${draft.id}/decision`, 'POST', { expectedVersion: draft.version, decision: 'APPROVED' }, 403);
  draft = await api(review, `/organization/jd-drafts/${draft.id}/decision`, 'POST', { expectedVersion: draft.version, decision: 'APPROVED', note: '独立职责复核' });
  assert.equal(draft.state, 'PUBLISHED'); assert.ok(draft.publishedVersionId);
  const jdVersion = await prisma.jDVersion.findUnique({ where: { id: draft.publishedVersionId } }); assert.equal(jdVersion.content, content1);
  await api(request, `/organization/jd-drafts/${draft.id}`, 'PATCH', { expectedVersion: draft.version, content: '禁止改写已发布内容', reason: '不可变验证' }, 409);
  milestone('JD旧入口封闭、起草提交、禁止自审及另人发布固定内容');

  const competency1 = await api(request, '/organization/competencies', 'POST', { code: 'ANALYSIS', name: '分析判断', maxLevel: 5 });
  const competency2 = await api(request, '/organization/competencies', 'POST', { code: 'DELIVERY', name: '交付协作', maxLevel: 5 });
  const profileBody = { code: 'STANDARD-PROFILE', name: '岗位画像一', title: '标准岗位', responsibilities: '负责分析与交付', qualifications: '具备可核查的专业能力', jdVersionId: jdVersion.id, requirements: [{ competencyId: competency1.id, targetLevel: 3, weight: 60, required: true }, { competencyId: competency2.id, targetLevel: 4, weight: 40, required: true }], reason: '固定岗位画像发布' };
  await api(request, '/organization/job-profiles', 'POST', { ...profileBody, code: 'BAD-WEIGHT', requirements: profileBody.requirements.map(row => ({ ...row, weight: 60 })) }, 400);
  let profile = await api(request, '/organization/job-profiles', 'POST', profileBody);
  profile = await api(request, `/organization/job-profiles/${profile.id}/submit`, 'POST', { expectedVersion: profile.version });
  await api(request, `/organization/job-profiles/${profile.id}/decision`, 'POST', { expectedVersion: profile.version, decision: 'APPROVED' }, 403);
  profile = await api(review, `/organization/job-profiles/${profile.id}/decision`, 'POST', { expectedVersion: profile.version, decision: 'APPROVED' });
  const versions = await api(request, `/organization/job-profiles/${profile.id}/versions`); assert.equal(versions.length, 1);
  const profileVersion = versions[0]; assert.equal(profileVersion.requirements.reduce((sum, row) => sum + row.weight, 0), 100);
  const binding = await api(request, `/organization/positions/${primary.id}/profile`, 'POST', { profileVersionId: profileVersion.id, validFrom: await time(), reason: '任职岗位固定版本绑定' });
  let standards = await api(employeeUser.token, '/me/job-standards');
  assert.equal(standards.binding.id, binding.id); assert.equal(standards.binding.profileVersion.id, profileVersion.id); assert.equal(standards.binding.profileVersion.jdVersion.content, content1);
  await api(employeeUser.token, '/organization/job-profiles', 'GET', undefined, 403);
  const evidence = `隔离个人评估证据-${stamp}`;
  const assessment = await api(request, `/employees/${employee.id}/competency-assessments`, 'POST', { competencyId: competency1.id, level: 3, evidence });
  assert.ok((await api(employeeUser.token, '/me/competency-assessments')).some(row => row.id === assessment.id && row.evidence === evidence));
  await api(otherUser.token, `/employees/${employee.id}/competency-assessments`, 'GET', undefined, 403);
  assert.ok(!JSON.stringify(await api(otherUser.token, '/me/competency-assessments')).includes(evidence));
  assert.ok(!JSON.stringify(await api(employeeUser.token, '/me/job-standards')).includes(evidence));
  milestone('双能力权重100、画像另人审核固定绑定、自助岗位标准与个人证据隔离');

  let revision = await api(request, '/organization/jd-drafts', 'POST', { jdId: jd.id, language: 'zh-CN', content: '版本二：新增治理职责', reason: '职责新修订' });
  revision = await api(request, `/organization/jd-drafts/${revision.id}/submit`, 'POST', { expectedVersion: revision.version });
  revision = await api(review, `/organization/jd-drafts/${revision.id}/decision`, 'POST', { expectedVersion: revision.version, decision: 'APPROVED' });
  assert.notEqual(revision.publishedVersionId, jdVersion.id);
  draft = await api(request, `/organization/jd-drafts/${draft.id}/retire`, 'POST', { expectedVersion: draft.version, reason: '隔离废止旧职责版本' }); assert.equal(draft.state, 'RETIRED');
  standards = await api(employeeUser.token, '/me/job-standards'); assert.equal(standards.binding.profileVersion.jdVersion.id, jdVersion.id); assert.equal(standards.binding.profileVersion.jdVersion.content, content1);
  await api(request, `/organization/positions/${alternate.id}/profile`, 'POST', { profileVersionId: profileVersion.id, validFrom: await time(), reason: '废止JD不能形成新绑定' }, 409);
  const visibleVersions = await api(request, `/organization/jds/${jd.id}/versions`);
  assert.equal(visibleVersions.find(row => row.id === jdVersion.id).state, 'RETIRED');
  assert.equal(visibleVersions.find(row => row.id === revision.publishedVersionId).state, 'PUBLISHED');
  assert.equal((await prisma.jDVersion.findUnique({ where: { id: jdVersion.id } })).content, content1);
  milestone('JD修订及废止不改历史绑定、废止版本禁止新绑定');

  const operations = [
    { kind: 'ORG_CREATE', clientKey: 'newDepartment', payload: { code: 'PLAN-NEW-DEPT', name: '规划新部门', type: 'DEPARTMENT', parentOrgUnitId: company.id } },
    { kind: 'POSITION_CREATE', clientKey: 'newPosition', payload: { code: 'PLAN-NEW-POS', title: '规划岗位', orgUnitId: '$newDepartment', approvedHc: 2, approvedFte: 1.5, allowMultipleHolders: true } },
    { kind: 'ORG_CAPACITY', resourceId: '$newDepartment', payload: { scope: 'DIRECT', approvedHc: 2, approvedFte: 1.5 } },
  ];
  let plan = await api(request, '/organization/plans', 'POST', { name: '隔离组织编制方案', reason: '同批规划独立审核', operations });
  const newOrgId = plan.operations.find(op => op.kind === 'ORG_CREATE').resourceId, newPositionId = plan.operations.find(op => op.kind === 'POSITION_CREATE').resourceId;
  const assertNotPublished = async () => {
    assert.equal(await prisma.orgUnit.count({ where: { tenantId: tenant.id, id: newOrgId } }), 0);
    assert.equal(await prisma.orgUnitVersion.count({ where: { tenantId: tenant.id, orgUnitId: newOrgId } }), 0);
    assert.equal(await prisma.position.count({ where: { tenantId: tenant.id, id: newPositionId } }), 0);
    assert.equal(await prisma.positionVersion.count({ where: { tenantId: tenant.id, positionId: newPositionId } }), 0);
    assert.equal(await prisma.orgCapacity.count({ where: { tenantId: tenant.id, orgUnitId: newOrgId } }), 0);
  };
  await assertNotPublished();
  plan = await api(request, `/organization/plans/${plan.id}/preview`, 'POST', { expectedVersion: plan.version });
  assert.equal(plan.preview.valid, true); assert.equal(plan.preview.simulated, true); assert.ok(!plan.preview.publishedVersions);
  assert.ok(plan.preview.after.units.some(row => row.id === newOrgId)); assert.ok(plan.preview.after.positions.some(row => row.id === newPositionId && row.approvedFte === 1.5));
  assert.ok(plan.preview.differences.some(row => row.resourceId === newOrgId && !row.before)); await assertNotPublished();
  plan = await api(request, `/organization/plans/${plan.id}/submit`, 'POST', { expectedVersion: plan.version }); assert.equal(plan.status, 'PENDING'); await assertNotPublished();
  await api(request, `/organization/plans/${plan.id}/approve`, 'POST', { expectedVersion: plan.version }, 403);
  plan = await api(review, `/organization/plans/${plan.id}/approve`, 'POST', { expectedVersion: plan.version, note: '整体结构与编制批准' });
  assert.equal(plan.status, 'PUBLISHED'); assert.equal(plan.preview.simulated, false);
  assert.ok(plan.preview.publishedVersions.some(row => row.resourceId === newOrgId && row.versionId));
  assert.equal(await prisma.orgUnit.count({ where: { tenantId: tenant.id, id: newOrgId } }), 1); assert.equal(await prisma.positionCapacity.count({ where: { tenantId: tenant.id, positionId: newPositionId, approvedHc: 2 } }), 1);
  milestone('规划草案及真实事务预演零正式写入、同批引用、提交不生效、另人原子发布');

  let blocked = await api(request, '/organization/plans', 'POST', { name: '整体回滚方案', reason: '后半项占岗后必须整体拒绝', operations: [{ kind: 'ORG_UPDATE', resourceId: department.id, payload: { name: '不得部分发布的部门名称' } }, { kind: 'POSITION_UPDATE', resourceId: closing.id, payload: { active: false } }] });
  blocked = await api(request, `/organization/plans/${blocked.id}/submit`, 'POST', { expectedVersion: blocked.version });
  await arrive('STANDARDS-LATE', closing);
  const organizationVersions = await prisma.orgUnitVersion.count({ where: { tenantId: tenant.id, orgUnitId: department.id } });
  const positionVersions = await prisma.positionVersion.count({ where: { tenantId: tenant.id, positionId: closing.id } });
  await api(review, `/organization/plans/${blocked.id}/approve`, 'POST', { expectedVersion: blocked.version }, 409);
  const stillBlocked = await prisma.organizationPlan.findUnique({ where: { id: blocked.id } }); assert.equal(stillBlocked.status, 'PENDING'); assert.equal(stillBlocked.version, blocked.version);
  assert.equal(await prisma.orgUnitVersion.count({ where: { tenantId: tenant.id, orgUnitId: department.id } }), organizationVersions);
  assert.equal(await prisma.positionVersion.count({ where: { tenantId: tenant.id, positionId: closing.id } }), positionVersions);
  assert.equal((await prisma.orgUnit.findUnique({ where: { id: department.id } })).name, department.name); assert.equal((await prisma.position.findUnique({ where: { id: closing.id } })).active, true);
  milestone('待批期间实际到岗后关岗失败、前半操作和版本状态全部回滚');

  const stale = await api(request, '/organization/plans', 'POST', { name: '源版本冲突方案', reason: '相关资源变更必须重取基线', operations: [{ kind: 'ORG_UPDATE', resourceId: department.id, payload: { name: '旧基线不可覆盖' } }] });
  let liveChange = await api(request, '/organization/changes', 'POST', { kind: 'ORG', resourceId: department.id, payload: { name: '其他正式审批的新名称' }, reason: '源版本独立变更' });
  liveChange = await api(request, `/organization/changes/${liveChange.id}/submit`, 'POST', { expectedVersion: liveChange.version }, 200);
  await api(review, `/organization/changes/${liveChange.id}/approve`, 'POST', { expectedVersion: liveChange.version }, 200);
  await api(request, `/organization/plans/${stale.id}/submit`, 'POST', { expectedVersion: stale.version }, 409);
  assert.equal((await prisma.organizationPlan.findUnique({ where: { id: stale.id } })).status, 'DRAFT');
  milestone('相关正式版本变更阻断旧规划基线提交');

  const effectiveAt = plus(await time(), 86400000);
  let future = await api(request, '/organization/plans', 'POST', { name: '指定日期组织方案', reason: '已批准未来不能提前生效', effectiveAt, operations: [{ kind: 'ORG_CREATE', clientKey: 'futureOrg', payload: { code: 'PLAN-FUTURE-ORG', name: '未来部门', type: 'DEPARTMENT', parentOrgUnitId: company.id } }, { kind: 'POSITION_CREATE', payload: { code: 'PLAN-FUTURE-POS', title: '未来岗位', orgUnitId: '$futureOrg', approvedHc: 1, approvedFte: 1 } }] });
  const futureOrg = future.operations.find(op => op.kind === 'ORG_CREATE').resourceId, futurePosition = future.operations.find(op => op.kind === 'POSITION_CREATE').resourceId;
  future = await api(request, `/organization/plans/${future.id}/submit`, 'POST', { expectedVersion: future.version });
  future = await api(review, `/organization/plans/${future.id}/approve`, 'POST', { expectedVersion: future.version }); assert.equal(future.status, 'PUBLISHED');
  const current = await api(request, '/organization/snapshot'); assert.ok(!current.units.some(row => row.id === futureOrg)); assert.ok(!current.positions.some(row => row.id === futurePosition));
  const scheduled = await api(request, `/organization/snapshot?${new URLSearchParams({ asOf: plus(effectiveAt, 1000) })}`); assert.ok(scheduled.units.some(row => row.id === futureOrg)); assert.ok(scheduled.positions.some(row => row.id === futurePosition));
  assert.equal((await prisma.orgUnit.findUnique({ where: { id: futureOrg } })).active, false);
  assert.equal((await prisma.position.findUnique({ where: { id: futurePosition } })).active, false);
  milestone('指定日期批量发布当前快照不提前出现、未来快照准确生效');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('隔离岗位标准与规划测试租户全部清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Job standards/planning integration failed: ${safe(failure.stack || failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
