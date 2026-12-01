/* Isolated, opt-in local identity governance HTTP acceptance; no existing tenant is changed. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(p => existsSync(path.join(p, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'identity-check-loader.cjs'));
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
const time = async () => (await prisma.$queryRaw`SELECT clock_timestamp() AS now`)[0].now.toISOString();
const plus = (at, ms) => new Date(Date.parse(at) + ms).toISOString();
const unit = (snapshot, id) => { const found = snapshot.units.find(row => row.id === id); assert.ok(found, 'Expected isolated organization in snapshot'); return found; };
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
  const tenant = await prisma.tenant.create({ data: { slug: `identity-check-${stamp}`, name: `主体隔离验证 ${stamp}` } }); tenantIds.push(tenant.id);
  const foreign = await prisma.tenant.create({ data: { slug: `identity-foreign-${stamp}`, name: `跨租户验证 ${stamp}` } }); tenantIds.push(foreign.id);
  const codes = (await prisma.permission.findMany({ select: { code: true } })).map(row => row.code);
  const adminRole = await prisma.role.create({ data: { tenantId: tenant.id, code: 'identity_admin', name: 'Identity admin', dataScope: 'TENANT' } });
  await prisma.rolePermission.createMany({ data: codes.map(permissionCode => ({ tenantId: tenant.id, roleId: adminRole.id, permissionCode })) });
  const reviewerRole = await prisma.role.create({ data: { tenantId: tenant.id, code: 'identity_reviewer', name: 'Approval only', dataScope: 'TENANT' } });
  await prisma.rolePermission.create({ data: { tenantId: tenant.id, roleId: reviewerRole.id, permissionCode: 'organization.changes.approve' } });
  const disabledRole = await prisma.role.create({ data: { tenantId: tenant.id, code: 'identity_disabled_reviewer', name: 'Disabled reviewer', dataScope: 'TENANT', active: false } });
  await prisma.rolePermission.create({ data: { tenantId: tenant.id, roleId: disabledRole.id, permissionCode: 'organization.changes.approve' } });
  const salt = randomBytes(16).toString('hex'), passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  assert.ok(process.env.JWT_ACCESS_SECRET, 'Local signing configuration is required');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '20m' } });
  const user = async (name, role) => {
    const row = await prisma.user.create({ data: { tenantId: tenant.id, email: `${name}-${stamp}@identity-fixture.local`, displayName: name, passwordHash } });
    if (role) await prisma.userRole.create({ data: { tenantId: tenant.id, userId: row.id, roleId: role.id } });
    const token = await jwt.signAsync({ sub: row.id, tenantId: tenant.id }); secrets.push(token); return { id: row.id, token };
  };
  const admin = await user('admin', adminRole), reviewer = await user('reviewer', reviewerRole), disabledReviewer = await user('disabled-reviewer', disabledRole);
  const request = admin.token;
  const createIdentity = (kind, code, name = code) => api(request, '/organization/identities', 'POST', { kind, code, name, reason: 'Isolated identity registration' });
  const legal = await createIdentity('LEGAL_ENTITY', 'LEGAL', 'Legal original'), operating = await createIdentity('OPERATING_UNIT', 'OPS', 'Operations original');
  assert.equal(legal.kind, 'LEGAL_ENTITY'); assert.equal(operating.kind, 'OPERATING_UNIT');
  const list = await api(request, '/organization/identities?kind=LEGAL_ENTITY');
  assert.ok(list.items.some(row => row.id === legal.id && row.effectiveVersion.name === 'Legal original'));
  assert.ok(!list.items.some(row => row.id === operating.id));
  const foreignIdentity = await prisma.organizationIdentity.create({ data: { tenantId: foreign.id, kind: 'LEGAL_ENTITY', code: 'FOREIGN' } });
  await prisma.organizationIdentityVersion.create({ data: { tenantId: foreign.id, identityId: foreignIdentity.id, versionNo: 1, name: 'Foreign identity', validFrom: new Date('2020-01-01'), reason: 'Foreign fixture' } });
  await api(request, `/organization/identities/${foreignIdentity.id}/versions`, 'GET', undefined, 404);
  const short = await prisma.organizationIdentity.create({ data: { tenantId: tenant.id, kind: 'LEGAL_ENTITY', code: 'FINITE' } });
  await prisma.organizationIdentityVersion.create({ data: { tenantId: tenant.id, identityId: short.id, versionNo: 1, name: 'Finite future coverage', validFrom: new Date('2020-01-01'), validTo: new Date('2099-01-01'), reason: 'Coverage fixture' } });
  const orgInput = (code, extra = {}) => ({ code, name: code, type: 'COMPANY', ...extra });
  const references = { legalEntityId: legal.id, operatingUnitId: operating.id };
  const counts = async () => ({ units: await prisma.orgUnit.count({ where: { tenantId: tenant.id } }), versions: await prisma.orgUnitVersion.count({ where: { tenantId: tenant.id } }), audits: await prisma.auditLog.count({ where: { tenantId: tenant.id } }) });
  for (const [code, id, expected] of [['WRONG-KIND', operating.id, 400], ['FOREIGN', foreignIdentity.id, 400], ['FINITE', short.id, 409]]) {
    const before = await counts();
    await api(request, '/org-units', 'POST', orgInput(code, { legalEntityId: id }), expected);
    assert.deepEqual(await counts(), before, 'Invalid assignment must write no unit, version or audit');
  }
  const parent = await api(request, '/org-units', 'POST', orgInput('IDENTITY-PARENT', references));
  const direct = await api(request, '/org-units', 'POST', orgInput('IDENTITY-DIRECT', { parentId: parent.id, ...references }));
  const department = await api(request, '/organization/departments', 'POST', { code: 'IDENTITY-DEPT', name: 'Identity department', type: 'DEPARTMENT', parentId: parent.id, ...references, reason: 'Department assignment' });
  const imported = await api(request, '/organization/departments/import', 'POST', { reason: 'Import assignment', rows: [{ code: 'IDENTITY-IMPORTED', name: 'Imported identity', type: 'DEPARTMENT', parentCode: 'IDENTITY-PARENT', ...references }] });
  const unknown = await api(request, '/org-units', 'POST', orgInput('IDENTITY-UNKNOWN', { parentId: parent.id, type: 'DEPARTMENT' }));
  for (const id of [parent.id, direct.id, department.id, imported.items[0].id]) {
    const master = await prisma.orgUnit.findUnique({ where: { id } });
    const version = await prisma.orgUnitVersion.findFirst({ where: { tenantId: tenant.id, orgUnitId: id, recordedTo: null } });
    for (const row of [master, version]) { assert.equal(row.legalEntityId, legal.id); assert.equal(row.operatingUnitId, operating.id); }
  }
  assert.equal(unknown.legalEntityId, null); assert.equal(unknown.operatingUnitId, null);
  milestone('独立双主体、创建导入持久归属、未知不继承及非法引用三表零写入');

  const saveChange = (kind, resourceId, payload, effectiveAt, token = request) => api(token, '/organization/changes', 'POST', { kind, resourceId, payload, reason: 'Isolated independent publication', ...(effectiveAt ? { effectiveAt } : {}) });
  const submit = (change, token = request) => api(token, `/organization/changes/${change.id}/submit`, 'POST', { expectedVersion: change.version }, 200);
  const approve = (change, token = reviewer.token, expected = 200) => api(token, `/organization/changes/${change.id}/approve`, 'POST', { expectedVersion: change.version }, expected);
  const publish = async (kind, resourceId, payload, effectiveAt) => approve(await submit(await saveChange(kind, resourceId, payload, effectiveAt)));
  await publish('ORG', unknown.id, references);
  await publish('ORG', direct.id, { name: 'Renamed with preserved identity' });
  const originalOrg = await prisma.orgUnitVersion.findMany({ where: { tenantId: tenant.id, orgUnitId: direct.id } });
  assert.ok(originalOrg.length >= 3);
  for (const version of originalOrg) { assert.equal(version.legalEntityId, legal.id); assert.equal(version.operatingUnitId, operating.id); }
  const createPlan = operations => api(request, '/organization/plans', 'POST', { name: 'Identity plan', reason: 'Existing subject planning', operations });
  let create = await createPlan([{ kind: 'ORG_CREATE', payload: { code: 'IDENTITY-PLANNED', name: 'Planned identity', type: 'COMPANY', parentOrgUnitId: parent.id, ...references } }]);
  create = await api(request, `/organization/plans/${create.id}/submit`, 'POST', { expectedVersion: create.version });
  create = await api(reviewer.token, `/organization/plans/${create.id}/approve`, 'POST', { expectedVersion: create.version });
  assert.equal(create.status, 'PUBLISHED');
  const planned = await prisma.orgUnit.findFirst({ where: { tenantId: tenant.id, code: 'IDENTITY-PLANNED' } });
  assert.equal(planned.legalEntityId, legal.id); assert.equal(planned.operatingUnitId, operating.id);
  assert.equal((await prisma.orgUnitVersion.findFirst({ where: { orgUnitId: planned.id, recordedTo: null } })).legalEntityId, legal.id);
  milestone('ORG归属审批、仅改名克隆保归属与独立reviewer规划创建');

  const narrowRole = await prisma.role.create({ data: { tenantId: tenant.id, code: 'identity_scoped', name: 'Scoped organization maintainer', dataScope: 'ORG_SUBTREE' } });
  await prisma.rolePermission.createMany({ data: ['organization.read', 'organization.update', 'organization.create'].map(permissionCode => ({ tenantId: tenant.id, roleId: narrowRole.id, permissionCode })) });
  await prisma.roleOrgScope.create({ data: { tenantId: tenant.id, roleId: narrowRole.id, orgUnitId: department.id } });
  const scoped = await user('scoped', narrowRole);
  const scopedSnapshot = await api(scoped.token, '/organization/snapshot');
  assert.equal(unit(scopedSnapshot, department.id).legalEntity.name, 'Legal original');
  const ancestor = unit(scopedSnapshot, parent.id); assert.equal(ancestor.contextOnly, true);
  for (const field of ['legalEntityId', 'operatingUnitId', 'legalEntity', 'operatingUnit']) assert.equal(ancestor[field], null);
  await api(scoped.token, '/organization/identities', 'GET', undefined, 403);
  await api(scoped.token, `/organization/identities/${legal.id}/versions`, 'GET', undefined, 403);
  const narrowChange = await submit(await saveChange('ORG', department.id, { name: 'Scoped unchanged identity', ...references }, undefined, scoped.token), scoped.token);
  await approve(narrowChange);
  assert.equal((await prisma.orgUnit.findUnique({ where: { id: department.id } })).legalEntityId, legal.id);
  await api(scoped.token, '/organization/changes', 'POST', { kind: 'ORG', resourceId: department.id, payload: { legalEntityId: null }, reason: 'Scoped reassign denied' }, 403);
  await api(scoped.token, '/organization/changes', 'POST', { kind: 'ORG', resourceId: department.id, payload: { operatingUnitId: null }, reason: 'Scoped reassign denied' }, 403);
  await api(scoped.token, '/org-units', 'POST', orgInput('SCOPED-IDENTITY', { type: 'TEAM', parentId: department.id, ...references }), 403);
  milestone('窄域归属可读、祖先四字段脱敏、全局列表拒绝与保留归属维护');

  const pastAt = await time();
  let first = await submit(await saveChange('ORG_IDENTITY', legal.id, { name: 'Legal current' }));
  let stale = await submit(await saveChange('ORG_IDENTITY', legal.id, { name: 'Stale alternative' }));
  assert.equal(await prisma.notification.count({ where: { tenantId: tenant.id, businessId: first.id, eventType: 'ORGANIZATION_REVIEW_REQUIRED', recipientUserId: reviewer.id } }), 1);
  assert.equal(await prisma.notification.count({ where: { tenantId: tenant.id, businessId: first.id, eventType: 'ORGANIZATION_REVIEW_REQUIRED', recipientUserId: disabledReviewer.id } }), 0);
  await approve(first, request, 403);
  await approve(first);
  await approve(stale, reviewer.token, 409);
  assert.equal((await prisma.organizationChange.findUnique({ where: { id: stale.id } })).status, 'PENDING');
  let disable = await submit(await saveChange('ORG_IDENTITY', legal.id, { active: false }));
  const beforeDisable = { identity: await prisma.organizationIdentity.findUnique({ where: { id: legal.id } }), versions: await prisma.organizationIdentityVersion.findMany({ where: { identityId: legal.id }, orderBy: { id: 'asc' } }), change: await prisma.organizationChange.findUnique({ where: { id: disable.id } }), audits: await prisma.auditLog.count({ where: { tenantId: tenant.id } }) };
  await approve(disable, reviewer.token, 409);
  assert.deepEqual({ identity: await prisma.organizationIdentity.findUnique({ where: { id: legal.id } }), versions: await prisma.organizationIdentityVersion.findMany({ where: { identityId: legal.id }, orderBy: { id: 'asc' } }), change: await prisma.organizationChange.findUnique({ where: { id: disable.id } }), audits: await prisma.auditLog.count({ where: { tenantId: tenant.id } }) }, beforeDisable);
  milestone('主体自审拒绝、仅审核角色独立发布、stale基线与引用停用原子拒绝');

  const planOperations = [{ kind: 'ORG_UPDATE', resourceId: direct.id, payload: { name: 'Plan after identity baseline' } }];
  const draftPlan = await createPlan(planOperations);
  let pendingPlan = await createPlan(planOperations);
  pendingPlan = await api(request, `/organization/plans/${pendingPlan.id}/submit`, 'POST', { expectedVersion: pendingPlan.version });
  const beforeFuture = await time(), futureAt = plus(beforeFuture, 86400000);
  const previous = await prisma.organizationIdentityVersion.findFirst({ where: { identityId: legal.id, recordedTo: null }, orderBy: { validFrom: 'desc' } });
  await publish('ORG_IDENTITY', legal.id, { name: 'Legal future' }, futureAt);
  const snapshot = (asOf, knownAt) => api(request, `/organization/snapshot?${new URLSearchParams({ asOf, ...(knownAt ? { knownAt } : {}) })}`);
  const nowSnapshot = await snapshot(await time()), futureSnapshot = await snapshot(plus(futureAt, 1000)), knownSnapshot = await snapshot(plus(futureAt, 1000), beforeFuture), pastSnapshot = await snapshot(pastAt);
  assert.equal(unit(nowSnapshot, direct.id).legalEntity.name, 'Legal current');
  assert.equal(unit(futureSnapshot, direct.id).legalEntity.name, 'Legal future');
  assert.equal(unit(knownSnapshot, direct.id).legalEntity.name, 'Legal current');
  assert.equal(unit(pastSnapshot, direct.id).legalEntity.name, 'Legal original');
  const history = await api(request, `/organization/identities/${legal.id}/versions`);
  const original = history.versions.find(row => row.id === legal.effectiveVersion.id);
  assert.ok(original.recordedTo); assert.equal(original.name, legal.effectiveVersion.name); assert.equal(original.validFrom, legal.effectiveVersion.validFrom); assert.equal(original.validTo, legal.effectiveVersion.validTo);
  const closed = await prisma.organizationIdentityVersion.findUnique({ where: { id: previous.id } });
  assert.ok(closed.recordedTo);
  const { recordedTo: oldKnowledgeEnd, ...previousContent } = previous, { recordedTo: newKnowledgeEnd, ...closedContent } = closed;
  assert.deepEqual(closedContent, previousContent, 'Existing identity business history must be immutable');
  assert.ok(history.versions.some(row => row.name === 'Legal current' && row.validTo === futureAt && row.recordedTo === null));
  const historicalList = await api(request, `/organization/identities?${new URLSearchParams({ kind: 'LEGAL_ENTITY', asOf: plus(futureAt, 1000), knownAt: beforeFuture })}`);
  assert.equal(historicalList.items.find(row => row.id === legal.id).effectiveVersion.name, 'Legal current');
  milestone('未来与knownAt主体标签、过去业务标签及原版本只关闭知识段不改业务历史');

  const beforePlans = await counts();
  await api(request, `/organization/plans/${draftPlan.id}/preview`, 'POST', { expectedVersion: draftPlan.version }, 409);
  await api(request, `/organization/plans/${draftPlan.id}/submit`, 'POST', { expectedVersion: draftPlan.version }, 409);
  await api(reviewer.token, `/organization/plans/${pendingPlan.id}/approve`, 'POST', { expectedVersion: pendingPlan.version }, 409);
  assert.deepEqual(await counts(), beforePlans);
  const stillPending = await prisma.organizationPlan.findUnique({ where: { id: pendingPlan.id } });
  assert.equal(stillPending.status, 'PENDING'); assert.equal(stillPending.version, pendingPlan.version);
  milestone('关联主体版本变更使旧规划preview-submit-approve拒绝且PENDING不变');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('主体验收全部随机租户DMMF清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Organization identity acceptance failed: ${safe(failure.stack || failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
