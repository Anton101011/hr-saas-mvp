/* Isolated, opt-in local blacklist HTTP acceptance; only fixture tenants are changed. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(directory => existsSync(path.join(directory, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'blacklist-loader.cjs'));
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
  const codes = (await prisma.permission.findMany({ select: { code: true } })).map(row => row.code);
  async function tenant(label) { const row = await prisma.tenant.create({ data: { slug: `blacklist-${stamp}-${label}`, name: 'Blacklist acceptance fixture', businessTimeZone: 'Asia/Shanghai' } });tenantIds.push(row.id);return row; }
  async function role(tenantId, label, permissions, dataScope = 'TENANT') {
    const row = await prisma.role.create({ data: { tenantId, code: label, name: label, dataScope } });
    await prisma.rolePermission.createMany({ data: permissions.map(permissionCode => ({ tenantId, roleId: row.id, permissionCode })) });return row;
  }
  async function user(tenantId, label, assignedRole) {
    const row = await prisma.user.create({ data: { tenantId, email: `${label}@blacklist-fixture.invalid`, displayName: label, passwordHash } });
    if (assignedRole) await prisma.userRole.create({ data: { tenantId, userId: row.id, roleId: assignedRole.id } });
    const token = await jwt.signAsync({ sub: row.id, tenantId });secrets.push(token);return { ...row, token };
  }
  const home = await tenant('home'), foreign = await tenant('foreign');
  const admin = await user(home.id, 'admin', await role(home.id, 'admin', codes)), otherAdmin = await user(foreign.id, 'admin', await role(foreign.id, 'admin', codes));
  const reader = await user(home.id, 'reader', await role(home.id, 'reader', ['blacklist.read']));
  const manager = await user(home.id, 'manager', await role(home.id, 'manager', ['blacklist.manage']));
  const scoped = await user(home.id, 'scoped', await role(home.id, 'scoped', ['blacklist.read', 'blacklist.manage'], 'ORG_SUBTREE'));
  await prisma.userRole.create({ data: { tenantId: home.id, userId: scoped.id, roleId: (await role(home.id, 'unrelated_tenant', ['hc.read'])).id } });
  const body = (email, extra = {}) => ({ fullName: 'Explicit fixture contact', email, subjectType: 'CANDIDATE', reason: 'Private fixture exclusion reason', ...extra });
  const create = (email, extra) => api(admin.token, '/blacklist', 'POST', body(email, extra));
  const revoke = entry => api(admin.token, `/blacklist/${entry.id}/revoke`, 'POST', { expectedVersion: entry.version }, 200);
  await api(undefined, '/blacklist', 'GET', undefined, 401);
  await api(scoped.token, '/blacklist', 'GET', undefined, 403);await api(scoped.token, '/blacklist', 'POST', body('scope@example.invalid'), 403);
  await api(manager.token, '/blacklist', 'GET', undefined, 403);await api(reader.token, '/blacklist', 'POST', body('reader@example.invalid'), 403);
  const managed = await api(manager.token, '/blacklist', 'POST', body('managed@example.invalid'));assert.equal(managed.version, 1);
  assert.equal((await api(reader.token, '/blacklist')).total, 1);
  const normal = await create(' Mixed.Case@Example.Invalid ', { fullName: ' Trimmed name ', phone: '+55 (11) 1234-5678', reason: ' Trimmed reason ', expiresOn: null });
  assert.equal(normal.fullName, 'Trimmed name');assert.equal(normal.email, 'mixed.case@example.invalid');assert.equal(normal.phone, '+551112345678');assert.equal(normal.reason, 'Trimmed reason');assert.equal(normal.effective, true);
  assert.deepEqual(Object.keys(normal).sort(), ['id', 'fullName', 'phone', 'email', 'subjectType', 'reason', 'status', 'expiresOn', 'createdAt', 'revokedAt', 'version', 'effective'].sort());
  const foreignEntry = await api(otherAdmin.token, '/blacklist', 'POST', body('foreign-only@example.invalid'));
  assert.equal((await api(admin.token, '/blacklist?search=Mixed.Case')).items[0].id, normal.id);
  assert.equal((await api(admin.token, '/blacklist?search=%2B55%20(11)%201234')).items[0].id, normal.id);
  assert.equal((await api(admin.token, '/blacklist?search=foreign-only')).total, 0);
  const firstPage = await api(admin.token, '/blacklist?page=1&pageSize=1'), secondPage = await api(admin.token, '/blacklist?page=2&pageSize=1');assert.equal(firstPage.total, 2);assert.notEqual(firstPage.items[0].id, secondPage.items[0].id);
  await api(admin.token, `/blacklist/${foreignEntry.id}/revoke`, 'POST', { expectedVersion: 1 }, 409);
  await api(reader.token, `/blacklist/${normal.id}/revoke`, 'POST', { expectedVersion: 1 }, 403);
  for (const invalid of [{ email: null, phone: null }, { email: 'bad-email' }, { email: null, phone: '12abc' }, { email: null, phone: '1' + ' '.repeat(62) + '23' }, { fullName: ' ' }, { reason: ' ' }, { expiresOn: '2026-02-30' }]) await api(admin.token, '/blacklist', 'POST', body('valid@example.invalid', invalid), 400);
  for (const query of ['page=0', 'pageSize=101', 'status=EXPIRED', 'page=1.1', `search=${'a'.repeat(101)}`]) await api(admin.token, `/blacklist?${query}`, 'GET', undefined, 400);
  await api(admin.token, '/blacklist/not-uuid/revoke', 'POST', { expectedVersion: 1 }, 400);
  await api(admin.token, `/blacklist/${normal.id}/revoke`, 'POST', { expectedVersion: 2 }, 409);
  const revoked = await revoke(normal);assert.equal(revoked.status, 'REVOKED');assert.equal(revoked.version, 2);assert.equal(revoked.reason, normal.reason);assert.equal(revoked.effective, false);assert.ok(revoked.revokedAt);
  await api(admin.token, `/blacklist/${normal.id}/revoke`, 'POST', { expectedVersion: 2 }, 409);
  assert.ok((await api(admin.token, '/blacklist?status=REVOKED')).items.some(row => row.id === normal.id));
  const versioned = await create('concurrent@example.invalid');
  const results = await Promise.allSettled([1, 2].map(async () => {
    const response = await fetch(`${apiUrl.href}/blacklist/${versioned.id}/revoke`, { method: 'POST', headers: { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedVersion: 1 }), signal: AbortSignal.timeout(30000) });
    assert.ok([200, 409].includes(response.status), `Concurrent revoke returned HTTP ${response.status}`);return response.status;
  }));
  for (const result of results) if (result.status === 'rejected') throw result.reason;
  assert.equal(results.filter(row => row.value === 200).length, 1);assert.equal(results.filter(row => row.value === 409).length, 1);
  milestone('黑名单HQ同权限授权、跨租户隔离、联系规范化白名单、严格校验和撤销版本并发');

  const org = await api(admin.token, '/org-units', 'POST', { code: 'BLACKLIST-CO', name: 'Blacklist company', type: 'COMPANY' });
  const position = await api(admin.token, '/positions', 'POST', { code: 'BLACKLIST-P', title: 'Contributor', orgUnitId: org.id, approvedHc: 30, approvedFte: 30, allowMultipleHolders: true });
  const today = new Date().toISOString().slice(0, 10), year = Number(today.slice(0, 4));
  const budget = await api(admin.token, '/hc-budgets', 'PUT', { orgUnitId: org.id, positionId: position.id, fiscalYear: year, plannedCount: 30 });
  const hc = await prisma.hCRequest.create({ data: { tenantId: home.id, requestNo: `HC-BL-${stamp}`, budgetId: budget.id, orgUnitId: org.id, positionId: position.id, requesterUserId: admin.id, requestedCount: 10, neededBy: new Date(`${today}T00:00:00.000Z`), status: 'APPROVED', reason: 'Isolated approved HC fixture' } });
  const candidate = (email, extra = {}, expected) => api(admin.token, '/candidates', 'POST', { hcRequestId: hc.id, fullName: 'Explicit fixture contact', email, ...extra }, expected);
  const countWrites = async () => Promise.all(['candidate', 'employee', 'employmentAssignment', 'positionReservation', 'auditLog'].map(model => prisma[model].count({ where: { tenantId: home.id } })));
  const blocked = await create('BLOCKED@EXAMPLE.INVALID', { phone: '+55 (11) 7654-3210' });
  const beforeBlock = await countWrites();
  const conflict = await candidate('blocked@example.invalid', {}, 409);assert.ok(!JSON.stringify(conflict).includes('Private fixture exclusion reason'));assert.deepEqual(await countWrites(), beforeBlock);
  await candidate(undefined, { phone: '+55 11 7654 3210' }, 409);assert.deepEqual(await countWrites(), beforeBlock);
  await revoke(blocked);const recovered = await candidate('blocked@example.invalid');assert.ok(recovered.id);
  const foreignAllowed = await candidate('foreign-only@example.invalid');assert.ok(foreignAllowed.id);
  const byNameOnly = await candidate('different-person@example.invalid');assert.ok(byNameOnly.id);
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });
  const parts = formatter.formatToParts(new Date()), companyToday = ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-');
  const companyYesterday = new Date(Date.parse(`${companyToday}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const expiring = await create('expiry-today@example.invalid', { expiresOn: companyToday });assert.equal(expiring.effective, true);await candidate('expiry-today@example.invalid', {}, 409);
  const expired = await create('expiry-past@example.invalid', { expiresOn: companyYesterday });assert.equal(expired.effective, false);assert.equal(expired.status, 'ACTIVE');await candidate('expiry-past@example.invalid');
  milestone('招聘联系匹配原子阻断与撤销恢复、不按姓名判断、租户隔离及公司日包含到期日');

  const offerSubject = await candidate('offer-check@example.invalid');
  const offer = await api(admin.token, '/offers', 'POST', { candidateId: offerSubject.id, hcRequestId: hc.id, plannedHireDate: today, employmentType: 'FULL_TIME', workLocation: 'Fixture office' });
  const sendBlock = await create('offer-check@example.invalid');
  await api(admin.token, `/offers/${offer.id}/status`, 'PATCH', { status: 'SENT' }, 409);assert.equal((await prisma.offer.findUnique({ where: { id: offer.id } })).status, 'DRAFT');
  await revoke(sendBlock);await api(admin.token, `/offers/${offer.id}/status`, 'PATCH', { status: 'SENT' });
  const acceptBlock = await create('offer-check@example.invalid'), beforeAccept = await countWrites();
  await api(admin.token, `/offers/${offer.id}/status`, 'PATCH', { status: 'ACCEPTED' }, 409);assert.deepEqual(await countWrites(), beforeAccept);assert.equal((await prisma.offer.findUnique({ where: { id: offer.id } })).status, 'SENT');
  await revoke(acceptBlock);assert.ok((await api(admin.token, `/offers/${offer.id}/status`, 'PATCH', { status: 'ACCEPTED' })).employeeId);
  const manualBlock = await create('manual-check@example.invalid');
  const employeeBody = { employeeNo: 'BL-MANUAL', fullName: 'Manual fixture', email: 'manual-check@example.invalid', orgUnitId: org.id, positionId: position.id };
  const beforeEmployee = await countWrites();await api(admin.token, '/employees', 'POST', employeeBody, 409);assert.deepEqual(await countWrites(), beforeEmployee);
  await revoke(manualBlock);const manual = await api(admin.token, '/employees', 'POST', employeeBody);assert.ok(manual.id);
  const scopedReadable = await api(reader.token, '/blacklist?search=manual-check');assert.equal(scopedReadable.total, 1);
  assert.equal(await prisma.auditLog.count({ where: { tenantId: home.id, action: 'blacklist.create' } }) > 0, true);
  assert.equal(await prisma.auditLog.count({ where: { tenantId: home.id, action: 'blacklist.revoke' } }) > 0, true);
  milestone('Offer发送接受同事务复查、建档阻断零部分写入及撤销恢复、操作审计');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('黑名单自建隔离租户清理'); }
  catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Blacklist acceptance failed: ${safe(failure.stack || failure.message)}`);process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message));process.exitCode = 1; });
