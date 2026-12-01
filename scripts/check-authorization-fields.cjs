/* Opt-in, isolated local HTTP + PostgreSQL acceptance. Existing tenants are never mutated. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(p => existsSync(path.join(p, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'authorization-fields-loader.cjs'));
runtimeRequire('dotenv').config({ path: path.join(root, '.env'), quiet: true });
assert.equal(process.env.ALLOW_LOCAL_HTTP_TESTS, 'yes', 'Set ALLOW_LOCAL_HTTP_TESTS=yes for isolated local fixtures');
const databaseUrl = process.env.HR_FOUNDATION_TEST_DATABASE_URL || process.env.DATABASE_URL;
const parsed = new URL(databaseUrl);
assert.ok(['postgres:', 'postgresql:'].includes(parsed.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) && parsed.port === '55432', 'Only loopback PostgreSQL55432 is allowed');
const apiUrl = new URL(process.env.HR_FOUNDATION_TEST_API_URL || 'http://127.0.0.1:4000/api/v1');
assert.ok(apiUrl.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(apiUrl.hostname) && apiUrl.port === '4000' && apiUrl.pathname === '/api/v1', 'Only loopback API4000 /api/v1 is allowed');
const { PrismaClient, Prisma } = runtimeRequire('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const tenantIds = [];
const secrets = [databaseUrl, process.env.JWT_ACCESS_SECRET];
const stamp = randomUUID().slice(0, 8);
const password = randomBytes(24).toString('base64url');
secrets.push(password);
const milestone = label => console.log(`MILESTONE: ${label} PASS`);
function safe(message) {
  let result = String(message);
  for (const secret of secrets) if (secret) result = result.split(secret).join('[redacted]');
  return result.replace(/postgres(?:ql)?:\/\/[^\s]+/g, '[database redacted]').replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token redacted]').slice(0, 1600);
}
async function api(token, route, method = 'GET', body, expected) {
  const response = await fetch(apiUrl.href.replace(/\/$/, '') + route, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000) });
  let data;
  try { const text = await response.text(); data = text ? JSON.parse(text) : null; } catch { throw Error(`${method} ${route} returned non-JSON HTTP ${response.status}`); }
  const wanted = expected ?? (method === 'POST' ? 201 : 200);
  // Do not print response bodies: even a regression may contain private data.
  assert.equal(response.status, wanted, `${method} ${route}: unexpected HTTP status`);
  return data;
}
const policies = (readMode = 'HIDDEN', editable = false) => ['email', 'phone'].map(field => ({ resource: 'employee', field, readMode, editable }));
const ordered = fields => [...fields].sort((a, b) => a.field.localeCompare(b.field));
function noContacts(value) {
  assert.equal('email' in value, false, 'Work response unexpectedly contains email');
  assert.equal('phone' in value, false, 'Work response unexpectedly contains phone');
}
function noRaw(value, contacts) {
  const serialized = JSON.stringify(value);
  for (const contact of contacts) assert.ok(!serialized.includes(contact), 'Unexpected raw synthetic contact in response');
}
function noSummary(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    assert.ok(!['summary', 'rawSummary', 'email', 'phone', 'passwordHash'].includes(key), 'Event projection contains a non-whitelisted field');
    noSummary(child);
  }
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
  const tenant = await prisma.tenant.create({ data: { slug: `fields-check-${stamp}`, name: `字段隔离验证 ${stamp}` } });
  tenantIds.push(tenant.id);
  const foreign = await prisma.tenant.create({ data: { slug: `fields-foreign-${stamp}`, name: `字段跨租户验证 ${stamp}` } });
  tenantIds.push(foreign.id);
  const permissionCodes = (await prisma.permission.findMany({ select: { code: true } })).map(item => item.code);
  for (const code of ['employees.create', 'employees.read_private', 'rbac.users.read', 'rbac.roles.update']) assert.ok(permissionCodes.includes(code), 'Required authorization permission must exist');
  const adminRole = await prisma.role.create({ data: { tenantId: tenant.id, code: 'fields_admin', name: '隔离管理员', dataScope: 'TENANT', fieldPolicies: { create: policies('FULL', true) } } });
  await prisma.rolePermission.createMany({ data: permissionCodes.map(permissionCode => ({ tenantId: tenant.id, roleId: adminRole.id, permissionCode })) });
  const salt = randomBytes(16).toString('hex');
  const passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  assert.ok(process.env.JWT_ACCESS_SECRET, 'Local signing configuration is required');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '15m' } });
  const createUser = async (name, tenantId = tenant.id) => {
    const user = await prisma.user.create({ data: { tenantId, email: `${name}-${stamp}@fields-fixture.local`, displayName: name, passwordHash } });
    const token = await jwt.signAsync({ sub: user.id, tenantId }); secrets.push(token);
    return { id: user.id, token };
  };
  const admin = await createUser('admin'), reader = await createUser('reader'), subject = await createUser('subject'), writer = await createUser('writer'), foreignUser = await createUser('foreign', foreign.id);
  await prisma.userRole.create({ data: { tenantId: tenant.id, userId: admin.id, roleId: adminRole.id } });
  const request = admin.token;
  assert.equal((await api(request, '/me/authorization')).availability.available, true);
  await api(request, '/users/not-a-uuid/authorization', 'GET', undefined, 400);
  await api(request, '/users/not-a-uuid/authorization-events', 'GET', undefined, 400);
  const createRole = (code, permissions, fields = policies(), dataScope = 'TENANT', orgUnitIds = []) => api(request, '/roles', 'POST', { code, name: code, dataScope, permissionCodes: permissions, orgUnitIds, ...(fields === undefined ? {} : { fieldPolicies: fields }) });
  const updateRole = (role, fields, extra = {}) => api(request, `/roles/${role.id}`, 'PUT', { name: role.name, dataScope: role.dataScope, permissionCodes: role.permissionCodes, orgUnitIds: role.orgUnitIds, expectedVersion: role.version, ...(fields !== undefined ? { fieldPolicies: fields } : {}), ...extra });
  const assign = async (user, roles) => {
    const current = await api(request, `/users/${user.id}/roles`);
    return api(request, `/users/${user.id}/roles`, 'PUT', { roleIds: roles.map(role => role.id), expectedVersion: current.version });
  };
  const makeOrg = (code, parentId, type) => api(request, '/org-units', 'POST', { code, name: code, type, ...(parentId ? { parentId } : {}) });
  const company = await makeOrg('FIELDS-COMPANY', undefined, 'COMPANY');
  const a = await makeOrg('FIELDS-A', company.id, 'BUSINESS_UNIT'), b = await makeOrg('FIELDS-B', company.id, 'BUSINESS_UNIT');
  const makePosition = (code, org) => api(request, '/positions', 'POST', { code, title: code, orgUnitId: org.id, approvedHc: 10, approvedFte: 10, allowMultipleHolders: true });
  const pA = await makePosition('FIELDS-PA', a), pB = await makePosition('FIELDS-PB', b);
  const input = (number, position) => {
    const email = `${number.toLowerCase()}-${stamp}@contact-fixture.local`, phone = `139${randomBytes(4).readUInt32BE().toString().padStart(8, '0').slice(-8)}`;
    secrets.push(email, phone);
    return { employeeNo: number, fullName: number, orgUnitId: position.orgUnitId, positionId: position.id, email, phone };
  };
  const dataA = input('FIELDS-EA', pA), dataB = input('FIELDS-EB', pB);
  const employeeA = await api(request, '/employees', 'POST', dataA), employeeB = await api(request, '/employees', 'POST', dataB);
  for (const employee of [employeeA, employeeB]) {
    noContacts(employee);
    noContacts(await api(request, `/employees/${employee.id}/confirm-arrival`, 'POST', undefined, 200));
  }
  await prisma.employee.update({ where: { id: employeeA.id }, data: { userId: subject.id } });
  const baseRead = await createRole('fields_base_read', ['employees.read']);
  let privateRole = await createRole('fields_private', ['employees.read_private'], policies('FULL'));
  await assign(reader, [baseRead, privateRole]);
  await assign(subject, [baseRead]);
  milestone('隔离双租户、两BU、有效任职及最小读角色');

  assert.deepEqual(ordered(privateRole.fieldPolicies), ordered(policies('FULL')));
  assert.equal(await prisma.roleFieldPolicy.count({ where: { tenantId: tenant.id, roleId: privateRole.id } }), 2);
  privateRole = await updateRole(privateRole, undefined, { name: 'fields_private_preserved' });
  assert.deepEqual(ordered(privateRole.fieldPolicies), ordered(policies('FULL')));
  await api(request, `/roles/${privateRole.id}`, 'PUT', { name: privateRole.name, dataScope: privateRole.dataScope, permissionCodes: privateRole.permissionCodes, orgUnitIds: [], expectedVersion: privateRole.version, fieldPolicies: [] }, 400);
  assert.equal((await api(request, `/roles/${privateRole.id}`)).version, privateRole.version);
  const initialized = await api(request, '/roles', 'POST', { code: 'fields_initial', name: 'fields_initial', dataScope: 'TENANT', permissionCodes: ['employees.read_private'] });
  assert.deepEqual(ordered(initialized.fieldPolicies), ordered(policies('FULL')));
  milestone('策略双字段保存、省略保留、空数组拒绝与显式初始化');

  let detail = await api(reader.token, `/employees/${employeeB.id}`);
  assert.equal(detail.email, dataB.email); assert.equal(detail.phone, dataB.phone);
  assert.equal(detail.fieldAccess.email.source, 'FIELD_POLICY');
  privateRole = await updateRole(privateRole, policies('MASKED'));
  detail = await api(reader.token, `/employees/${employeeB.id}`);
  assert.equal(detail.email, '***@***'); assert.equal(detail.phone, '***');
  noRaw(detail, [dataB.email, dataB.phone]);
  const explanation = await api(reader.token, '/me/authorization');
  const grant = explanation.grants.find(grant => grant.roleId === privateRole.id);
  assert.ok(grant); assert.equal(grant.source, 'DIRECT'); assert.equal(grant.sourceId, privateRole.id);
  assert.equal(grant.roleVersion, privateRole.version); assert.deepEqual(ordered(grant.fieldPolicies), ordered(policies('MASKED')));
  assert.equal(explanation.historicalReconstruction, false);
  assert.equal(explanation.approvalEligibility, 'DETERMINED_BY_WORKFLOW_ROUTING_AND_TASK');
  privateRole = await updateRole(privateRole, policies('HIDDEN'));
  detail = await api(reader.token, `/employees/${employeeB.id}`); noContacts(detail); noRaw(detail, [dataB.email, dataB.phone]);
  const self = await api(subject.token, `/employees/${employeeA.id}`);
  assert.equal(self.email, dataA.email); assert.equal(self.fieldAccess.email.source, 'SELF');
  assert.equal((await api(subject.token, '/me/authorization')).user.id, subject.id);
  await api(subject.token, `/users/${reader.id}/authorization`, 'GET', undefined, 403);
  await api(subject.token, `/users/${reader.id}/authorization-events`, 'GET', undefined, 403);
  milestone('同JWT即时FULL-MASKED-HIDDEN、本人FULL与同源角色版本解释');

  privateRole = await updateRole(privateRole, policies('FULL'), { dataScope: 'SELECTED_ORGS', orgUnitIds: [a.id] });
  const unrelated = await createRole('fields_unrelated_tenant', ['directory.read'], policies('FULL', true));
  await assign(reader, [baseRead, privateRole, unrelated]);
  assert.equal((await api(reader.token, `/employees/${employeeA.id}`)).email, dataA.email);
  const outside = await api(reader.token, `/employees/${employeeB.id}`); noContacts(outside); noRaw(outside, [dataB.email, dataB.phone]);
  await api(request, `/users/${foreignUser.id}/authorization`, 'GET', undefined, 404);
  await api(request, `/users/${foreignUser.id}/authorization-events`, 'GET', undefined, 404);
  await api(foreignUser.token, `/employees/${employeeA.id}`, 'GET', undefined, 403);
  milestone('跨角色不借TENANT字段范围、跨BU隐藏与跨租户解释404');

  let writerRole = await createRole('fields_writer', ['employees.create'], policies('HIDDEN', false));
  await assign(writer, [writerRole, unrelated]);
  const counts = async () => ({ employees: await prisma.employee.count({ where: { tenantId: tenant.id } }), assignments: await prisma.employmentAssignment.count({ where: { tenantId: tenant.id } }), reservations: await prisma.positionReservation.count({ where: { tenantId: tenant.id } }) });
  const before = await counts();
  const rejectedInput = input('FIELDS-DENIED', pA);
  await api(writer.token, '/employees', 'POST', rejectedInput, 403);
  await api(writer.token, '/employees', 'POST', { ...rejectedInput, email: null }, 403);
  assert.deepEqual(await counts(), before, 'Denied contact creation must write no employees, assignments or reservations');
  writerRole = await updateRole(writerRole, policies('HIDDEN', true));
  await api(writer.token, '/employees', 'POST', { ...rejectedInput, employeeNo: 'FIELDS-NULL', email: null }, 403);
  assert.deepEqual(await counts(), before);
  const permittedInput = input('FIELDS-PERMITTED', pA);
  const created = await api(writer.token, '/employees', 'POST', permittedInput);
  noContacts(created); noRaw(created, [permittedInput.email, permittedInput.phone]);
  assert.equal(created.fieldAccess.email.writeSource, 'FIELD_POLICY');
  const persisted = await prisma.employee.findUnique({ where: { id: created.id }, select: { email: true, phone: true } });
  assert.equal(persisted.email, permittedInput.email); assert.equal(persisted.phone, permittedInput.phone);
  assert.equal(await prisma.employmentAssignment.count({ where: { tenantId: tenant.id, employeeId: created.id } }), 1);
  assert.equal(await prisma.positionReservation.count({ where: { tenantId: tenant.id, employeeId: created.id } }), 1);
  milestone('contact写权限独立、null拒绝、三表零写入与允许写入不回传原值');

  await prisma.auditLog.create({ data: { tenantId: tenant.id, actorUserId: admin.id, action: 'role.update', resourceType: 'role', resourceId: privateRole.id, summary: `legacy private record ${dataA.email} ${dataA.phone}` } });
  await prisma.auditLog.create({ data: { tenantId: tenant.id, actorUserId: admin.id, action: 'role.update', resourceType: 'role', resourceId: privateRole.id, summary: JSON.stringify({ after: { version: privateRole.version, permissionCodes: privateRole.permissionCodes, dataScope: privateRole.dataScope, orgUnitIds: privateRole.orgUnitIds, fieldPolicies: policies('FULL'), email: dataA.email, phone: dataA.phone }, reason: dataB.email }) } });
  const malformedLegacy = await prisma.auditLog.create({ data: { tenantId: tenant.id, actorUserId: admin.id, action: 'user.roles.assign', resourceType: 'user', resourceId: reader.id, summary: JSON.stringify({ before: ['legacy_hr_code'], after: [], version: 1 }) } });
  let events = await api(request, `/users/${reader.id}/authorization-events?pageSize=100`);
  assert.equal(events.coverage, 'UNKNOWN'); assert.equal(events.historicalReconstruction, false);
  const legacyEvent = events.items.find(item => item.id === malformedLegacy.id);
  assert.equal(legacyEvent.verification, 'LEGACY_UNVERIFIED'); assert.ok(!('details' in legacyEvent));
  assert.ok(events.items.some(item => item.verification === 'LEGACY_UNVERIFIED'));
  assert.ok(events.items.some(item => item.verification === 'STRUCTURED_EVENT'));
  noRaw(events, [dataA.email, dataA.phone, dataB.email, dataB.phone]); noSummary(events);
  assert.equal((await api(subject.token, '/me/authorization-events')).coverage, 'UNKNOWN');
  milestone('授权事件白名单、原始摘要不输出、旧事件未验证与历史覆盖UNKNOWN');

  const impact = await api(request, `/roles/${privateRole.id}/impact`);
  await api(request, `/roles/${privateRole.id}/state`, 'POST', { active: false, expectedVersion: impact.version, impactToken: impact.impactToken, reason: '隔离字段授权撤销' });
  noContacts(await api(reader.token, `/employees/${employeeA.id}`));
  assert.ok(!(await api(reader.token, '/me/authorization')).grants.some(grant => grant.roleId === privateRole.id));
  const unavailable = await createUser('inactive');
  await assign(unavailable, [baseRead]);
  await prisma.user.update({ where: { id: unavailable.id }, data: { status: 'DISABLED' } });
  const unavailableAuthorization = await api(request, `/users/${unavailable.id}/authorization`);
  assert.equal(unavailableAuthorization.availability.available, false);
  assert.equal(unavailableAuthorization.availability.reason, 'ACCOUNT_INACTIVE');
  assert.deepEqual(unavailableAuthorization.grants, []);
  assert.deepEqual(unavailableAuthorization.permissionCodes, []);
  events = await api(request, `/users/${unavailable.id}/authorization-events`);
  assert.equal(events.coverage, 'UNKNOWN'); assert.ok(events.items.some(item => item.action === 'user.roles.assign'));
  await api(unavailable.token, '/me/authorization', 'GET', undefined, 401);
  milestone('禁用角色即时撤销字段权、停用账号current不可用但events仍可审阅');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('字段验收全部隔离租户DMMF清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Authorization field integration failed: ${safe(failure.stack || failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
