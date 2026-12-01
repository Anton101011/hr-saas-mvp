/* Isolated, opt-in local audit-query HTTP acceptance; only fixture tenants are changed. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(directory => existsSync(path.join(directory, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'audit-query-loader.cjs'));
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
  const canary = `PRIVATE_AUDIT_SUMMARY_${randomUUID()}`;secrets.push(canary);
  async function tenant(label) { const row = await prisma.tenant.create({ data: { slug: `audit-query-${stamp}-${label}`, name: 'Audit query acceptance fixture' } });tenantIds.push(row.id);return row; }
  async function role(tenantId, label, permissions, dataScope = 'TENANT') {
    const row = await prisma.role.create({ data: { tenantId, code: label, name: label, dataScope } });
    await prisma.rolePermission.createMany({ data: permissions.map(permissionCode => ({ tenantId, roleId: row.id, permissionCode })) });return row;
  }
  async function user(tenantId, label, assignedRole) {
    const row = await prisma.user.create({ data: { tenantId, email: `${label}@audit-fixture.invalid`, displayName: label, passwordHash } });
    if (assignedRole) await prisma.userRole.create({ data: { tenantId, userId: row.id, roleId: assignedRole.id } });
    const token = await jwt.signAsync({ sub: row.id, tenantId });secrets.push(token);return { ...row, token };
  }
  const home = await tenant('home'), foreign = await tenant('foreign');
  const reader = await user(home.id, 'reader', await role(home.id, 'reader', ['audit.read']));
  const second = await user(home.id, 'second', await role(home.id, 'second', ['audit.read']));
  const outsider = await user(foreign.id, 'outsider', await role(foreign.id, 'reader', ['audit.read']));
  const denied = await user(home.id, 'denied');
  const narrow = await user(home.id, 'narrow', await role(home.id, 'narrow', ['audit.read'], 'SELF'));
  await prisma.userRole.create({ data: { tenantId: home.id, userId: narrow.id, roleId: (await role(home.id, 'unrelated_tenant', ['employees.read'])).id } });
  const resourceId = randomUUID(), otherResource = randomUUID();
  const rowData = [
    [reader.id, 'employee.create', 'employee', resourceId, '2026-01-03T00:00:00Z'],
    [second.id, 'employee.update', 'employee', otherResource, '2026-01-03T00:00:00Z'],
    [reader.id, 'leave.create', 'leave_request', otherResource, '2026-01-02T00:00:00Z'],
    [second.id, 'employee.create', 'employee', otherResource, '2026-01-01T00:00:00Z'],
    [reader.id, 'role.update', 'role', otherResource, '2025-12-31T00:00:00Z'],
  ];
  const ownRows = rowData.map(([actorUserId, action, resourceType, linkedResource, createdAt]) => ({ id: randomUUID(), tenantId: home.id, actorUserId, action, resourceType, resourceId: linkedResource, summary: `${canary} private employment and salary snapshot`, ipAddress: '192.0.2.99', createdAt: new Date(createdAt) }));
  await prisma.auditLog.createMany({ data: ownRows });
  const foreignLog = await prisma.auditLog.create({ data: { tenantId: foreign.id, actorUserId: outsider.id, action: 'employee.create', resourceType: 'employee', resourceId, summary: canary } });
  const snapshot = () => prisma.auditLog.findMany({ where: { tenantId: { in: tenantIds } }, orderBy: { id: 'asc' } });
  const modelCounts = async () => {
    const counts = {};
    for (const model of Prisma.dmmf.datamodel.models.filter(model => model.fields.some(field => field.name === 'tenantId' && field.kind === 'scalar'))) counts[model.name] = await prisma[model.name[0].toLowerCase() + model.name.slice(1)].count({ where: { tenantId: { in: tenantIds } } });
    return counts;
  };
  const before = await snapshot(), beforeCounts = await modelCounts();
  const expectedIds = [...ownRows].sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id)).map(row => row.id);
  function checkProjection(item) {
    assert.deepEqual(Object.keys(item).sort(), ['id', 'actor', 'action', 'resourceType', 'resourceId', 'createdAt'].sort());
    assert.deepEqual(Object.keys(item.actor).sort(), ['id', 'displayName'].sort());
    const encoded = JSON.stringify(item);assert.ok(!encoded.includes(canary) && !encoded.includes('192.0.2.99') && !encoded.includes('@audit-fixture.invalid'));
    assert.equal(new Date(item.createdAt).toISOString(), item.createdAt);
  }
  const all = await api(reader.token, '/audit-logs');assert.deepEqual(Object.keys(all).sort(), ['items', 'page', 'pageSize', 'total'].sort());assert.equal(all.page, 1);assert.equal(all.pageSize, 20);assert.equal(all.total, 5);assert.deepEqual(all.items.map(item => item.id), expectedIds);all.items.forEach(checkProjection);
  const first = await api(reader.token, '/audit-logs?page=1&pageSize=2'), last = await api(reader.token, '/audit-logs?page=3&pageSize=2');
  assert.deepEqual(first.items.map(item => item.id), expectedIds.slice(0, 2));assert.deepEqual(last.items.map(item => item.id), expectedIds.slice(4));assert.equal(last.total, 5);
  assert.deepEqual((await api(reader.token, '/audit-logs?page=9&pageSize=2')).items, []);
  assert.deepEqual((await api(reader.token, '/audit-logs?page=1&pageSize=2')).items, first.items);
  const checkIds = async (query, rows) => { const result = await api(reader.token, `/audit-logs?${query}`);assert.equal(result.total, rows.length);assert.deepEqual(result.items.map(item => item.id).sort(), rows.map(row => row.id).sort());result.items.forEach(checkProjection); };
  await checkIds(`actorUserId=${reader.id}`, ownRows.filter(row => row.actorUserId === reader.id));
  await checkIds('resourceType=employee', ownRows.filter(row => row.resourceType === 'employee'));
  await checkIds(`resourceId=${resourceId}`, [ownRows[0]]);
  await checkIds('action=employee.create', ownRows.filter(row => row.action === 'employee.create'));
  await checkIds(`actorUserId=${reader.id}&resourceType=employee&resourceId=${resourceId}&action=employee.create`, [ownRows[0]]);
  await checkIds('from=2026-01-02T08%3A00%3A00%2B08%3A00&to=2026-01-03T08%3A00%3A00%2B08%3A00', [ownRows[2]]);
  await checkIds('from=2026-01-03T00%3A00%3A00Z', ownRows.slice(0, 2));
  await checkIds('to=2026-01-01T00%3A00%3A00Z', [ownRows[4]]);
  await checkIds(`action=${encodeURIComponent("' OR 1=1 --")}`, []);
  await checkIds(`action=${'a'.repeat(100)}&resourceType=${'r'.repeat(100)}`, []);
  milestone('审计安全元数据白名单、含首不含尾偏移时间过滤、组合检索及同时间稳定分页');

  await api(undefined, '/audit-logs', 'GET', undefined, 401);
  await api(denied.token, '/audit-logs', 'GET', undefined, 403);
  await api(narrow.token, '/audit-logs', 'GET', undefined, 403);
  const other = await api(outsider.token, '/audit-logs');assert.equal(other.total, 1);assert.equal(other.items[0].id, foreignLog.id);checkProjection(other.items[0]);
  await checkIds(`actorUserId=${outsider.id}`, []);
  assert.ok(!(await api(second.token, '/audit-logs')).items.some(item => item.id === foreignLog.id));
  for (const query of ['page=0', 'page=-1', 'page=1.5', 'pageSize=101', 'actorUserId=not-a-uuid', 'resourceId=not-a-uuid', `action=${'x'.repeat(101)}`, `resourceType=${'x'.repeat(101)}`, 'from=2026-02-30T00:00:00Z', 'from=2026-01-01T00:00:00', 'from=2026-01-02T00:00:00Z&to=2026-01-01T00:00:00Z', 'from=2026-01-01T00:00:00Z&to=2026-01-01T00:00:00Z', 'summary=private', 'search=private', `tenantId=${foreign.id}`, 'action=one&action=two']) await api(reader.token, `/audit-logs?${query}`, 'GET', undefined, 400);
  await api(reader.token, '/audit-logs', 'POST', {}, 404);
  await api(reader.token, `/audit-logs/${ownRows[0].id}`, 'PATCH', { summary: 'Rejected mutation' }, 404);
  await api(reader.token, `/audit-logs/${ownRows[0].id}`, 'DELETE', undefined, 404);
  assert.deepEqual(await snapshot(), before, 'Audit queries and rejected requests must leave every fixture audit row unchanged');
  assert.deepEqual(await modelCounts(), beforeCounts, 'Audit reads must not recursively write audits or any other business model');
  milestone('audit.read同grant总部限制、跨租户拒绝、非法和额外query拒绝及全模型零写入');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('审计查询自建隔离租户清理'); }
  catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Audit query acceptance failed: ${safe(failure.stack || failure.message)}`);process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message));process.exitCode = 1; });
