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
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '15m' } });
  const baseline = new Date('2020-01-01T00:00:00Z');
  const future = new Date('2099-01-01T00:00:00Z');
  const past = new Date('2021-01-01T00:00:00Z');
  const salt = randomBytes(16).toString('hex'), passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  async function fixture(code) {
    const tenant = await prisma.tenant.create({ data: { slug: `my-project-${code}-${stamp}`, name: 'Isolated self membership test' } });tenantIds.push(tenant.id);
    const org = await prisma.orgUnit.create({ data: { tenantId: tenant.id, code: 'ORG', name: 'Fixture org', type: 'COMPANY' } });
    const position = await prisma.position.create({ data: { tenantId: tenant.id, orgUnitId: org.id, code: 'POSITION', title: 'Fixture position' } });
    async function account(code, linked) {
      const user = await prisma.user.create({ data: { tenantId: tenant.id, email: `${code}@self-project-fixture.local`, displayName: code, passwordHash } });
      const employee = linked ? await prisma.employee.create({ data: { tenantId: tenant.id, userId: user.id, employeeNo: code, fullName: code, orgUnitId: org.id, positionId: position.id, status: 'ACTIVE' } }) : null;
      const token = await jwt.signAsync({ sub: user.id, tenantId: tenant.id });secrets.push(token);return { user, employee, token };
    }
    return { tenant, self: await account('self', true), other: await account('other', true), unlinked: await account('unlinked', false) };
  }
  const own = await fixture('own'), foreign = await fixture('foreign');
  async function membership(code, options = {}, scope = own) {
    const org = await prisma.virtualOrg.create({ data: { tenantId: scope.tenant.id, code, name: code, type: options.type || 'PROJECT', active: options.active ?? true } });
    return prisma.virtualOrgMembership.create({ data: { tenantId: scope.tenant.id, virtualOrgId: org.id, employeeId: options.employeeId || scope.self.employee.id, memberRole: 'Contributor', reason: 'Confidential membership rationale', validFrom: baseline, ...options.period } });
  }
  const current = await membership('CURRENT');
  const committee = await membership('COMMITTEE', { type: 'COMMITTEE', period: { validTo: future } });
  await membership('FUTURE', { period: { validFrom: future } });
  await membership('ENDED', { period: { validTo: past } });
  await membership('CANCELLED', { period: { cancelledAt: new Date() } });
  await membership('INACTIVE', { active: false });
  await membership('OTHER-EMPLOYEE', { employeeId: own.other.employee.id });
  await membership('FOREIGN', {}, foreign);
  const counts = async () => ({ assignments: await prisma.employmentAssignment.count({where:{tenantId:own.tenant.id}}), positions: await prisma.position.findMany({where:{tenantId:own.tenant.id},select:{id:true,maxOccupants:true},orderBy:{id:'asc'}}), capacities: await prisma.positionCapacity.count({where:{tenantId:own.tenant.id}}), requests: await prisma.hCRequest.count({where:{tenantId:own.tenant.id}}), audits: await prisma.auditLog.count({where:{tenantId:own.tenant.id}}) });
  const before = await counts();
  await api(null, '/me/virtual-organizations', 'GET', undefined, 401);
  const result = await api(own.self.token, '/me/virtual-organizations');
  assert.equal(result.linked, true);assert.equal(result.catalogMetadataScope, 'CURRENT_CATALOG');
  assert.deepEqual(result.items.map(row => row.id).sort(), [current.id, committee.id].sort());
  assert.ok(!JSON.stringify(result).includes('Confidential'));
  for (const row of result.items) { assert.deepEqual(Object.keys(row).sort(), ['id','memberRole','organization','plannedFte','validFrom','validTo']);assert.deepEqual(Object.keys(row.organization).sort(), ['code','id','name','type']); }
  milestone('本人项目无需组织权限、有效期过滤、取消停用过滤和响应白名单');
  const injected = await api(own.self.token, `/me/virtual-organizations?employeeId=${own.other.employee.id}&tenantId=${foreign.tenant.id}&asOf=2099-01-02T00:00:00Z`);
  assert.deepEqual(injected.items, result.items);
  const other = await api(own.other.token, '/me/virtual-organizations');assert.equal(other.items.length, 1);assert.equal(other.items[0].organization.code, 'OTHER-EMPLOYEE');
  const external = await api(foreign.self.token, '/me/virtual-organizations');assert.equal(external.items.length, 1);assert.equal(external.items[0].organization.code, 'FOREIGN');
  const unlinked = await api(own.unlinked.token, '/me/virtual-organizations');assert.equal(unlinked.linked, false);assert.deepEqual(unlinked.items, []);
  await api(own.self.token, '/organization/catalog', 'GET', undefined, 403);
  await api(own.self.token, '/me/virtual-organizations', 'POST', {}, 404);
  assert.deepEqual(await counts(), before);
  milestone('本人跨员工租户隔离、未绑定账号及HC任职和审计零写入');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('本人项目验收随机租户清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Self membership acceptance failed: ${safe(failure.stack || failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
