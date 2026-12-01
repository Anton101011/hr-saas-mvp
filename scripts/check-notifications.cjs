/* Isolated, opt-in local notification HTTP acceptance; only fixture tenants are changed. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(directory => existsSync(path.join(directory, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'notification-loader.cjs'));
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
async function api(token, route, method = 'GET', expected = 200) {
  const response = await fetch(apiUrl.href.replace(/\/$/, '') + route, { method, headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(30000) });
  let data;
  try { const body = await response.text(); data = body ? JSON.parse(body) : null; }
  catch { throw Error(`${method} ${route} returned non-JSON HTTP ${response.status}`); }
  assert.equal(response.status, expected, `${method} ${route}: unexpected HTTP status`);
  return data;
}
function notificationShape(item) {
  assert.deepEqual(Object.keys(item).sort(), ['id', 'eventType', 'title', 'body', 'businessType', 'businessId', 'readAt', 'createdAt'].sort());
  assert.ok(item.readAt === null || new Date(item.readAt).toISOString() === item.readAt);
  assert.equal(new Date(item.createdAt).toISOString(), item.createdAt);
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
  const permission = await prisma.permission.findUnique({ where: { code: 'notifications.read_self' } });
  assert.ok(permission, 'Notification permission must already exist');
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '30m' } });
  const salt = randomBytes(16).toString('hex'), passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  async function tenant(suffix) {
    const row = await prisma.tenant.create({ data: { slug: `notifications-${stamp}-${suffix}`, name: 'Notification acceptance fixture' } });
    tenantIds.push(row.id);return row;
  }
  async function user(tenantId, name, scope) {
    const row = await prisma.user.create({ data: { tenantId, email: `${name}@notification-fixture.invalid`, displayName: name, passwordHash } });
    if (scope) {
      const role = await prisma.role.create({ data: { tenantId, code: name, name, dataScope: scope } });
      await prisma.rolePermission.create({ data: { tenantId, roleId: role.id, permissionCode: 'notifications.read_self' } });
      await prisma.userRole.create({ data: { tenantId, userId: row.id, roleId: role.id } });
    }
    const token = await jwt.signAsync({ sub: row.id, tenantId });secrets.push(token);return { ...row, token };
  }
  const home = await tenant('home'), foreign = await tenant('foreign');
  const owner = await user(home.id, 'unlinked-admin', 'TENANT'), colleague = await user(home.id, 'colleague', 'SELF');
  const denied = await user(home.id, 'no-permission'), outsider = await user(foreign.id, 'outsider', 'SELF');
  assert.equal(await prisma.employee.count({ where: { tenantId: home.id, userId: owner.id } }), 0, 'Admin fixture intentionally has no employee link');
  const sameTime = new Date('2026-01-05T12:00:00.000Z');
  const ownRows = Array.from({ length: 5 }, (_, index) => ({ id: randomUUID(), tenantId: home.id, recipientUserId: owner.id, eventType: 'ACCEPTANCE_FIXTURE', title: `Own notification ${index}`, body: `Own fixture body ${index}`, businessType: index === 0 ? 'FIXTURE' : null, businessId: index === 0 ? randomUUID() : null, readAt: index === 3 ? new Date('2026-01-04T13:00:00.000Z') : null, createdAt: index < 2 ? sameTime : new Date(`2026-01-0${5 - index}T12:00:00.000Z`) }));
  const peerRows = [colleague, colleague, outsider, denied].map((recipient, index) => ({ id: randomUUID(), tenantId: recipient.tenantId, recipientUserId: recipient.id, eventType: 'ACCEPTANCE_FIXTURE', title: `Private notification ${index}`, body: 'Other recipient body', readAt: null, createdAt: sameTime }));
  await prisma.notification.createMany({ data: [...ownRows, ...peerRows] });
  const snapshot = () => prisma.notification.findMany({ where: { tenantId: { in: tenantIds } }, orderBy: { id: 'asc' } });
  const before = await snapshot();
  const expectedIds = [...ownRows].sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id)).map(row => row.id);
  const list = await api(owner.token, '/notifications');
  assert.deepEqual(Object.keys(list).sort(), ['items', 'page', 'pageSize', 'total', 'unreadCount'].sort());
  assert.equal(list.page, 1);assert.equal(list.pageSize, 20);assert.equal(list.total, 5);assert.equal(list.unreadCount, 4);
  assert.deepEqual(list.items.map(row => row.id), expectedIds);list.items.forEach(notificationShape);
  assert.equal(list.items.find(row => row.id === ownRows[0].id).businessId, ownRows[0].businessId);
  assert.ok(list.items.some(row => row.businessId === null && row.businessType === null));
  const pages = await Promise.all([1, 2, 3].map(page => api(owner.token, `/notifications?page=${page}&pageSize=2`)));
  assert.deepEqual(pages.flatMap(page => page.items.map(row => row.id)), expectedIds);
  for (const page of pages) { assert.equal(page.total, 5);assert.equal(page.unreadCount, 4);assert.equal(page.pageSize, 2); }
  assert.deepEqual((await api(owner.token, '/notifications?page=1&pageSize=2')).items.map(row => row.id), expectedIds.slice(0, 2));
  assert.deepEqual((await api(owner.token, '/notifications?page=4&pageSize=2')).items, []);
  const unread = await api(owner.token, '/notifications?unreadOnly=true&pageSize=2');
  assert.equal(unread.total, 4);assert.equal(unread.unreadCount, 4);assert.ok(unread.items.every(row => row.readAt === null));
  assert.equal((await api(owner.token, '/notifications?unreadOnly=false')).total, 5);
  milestone('未关联员工管理员本人消息、稳定同时间排序、分页、未读筛选及字段白名单');

  assert.deepEqual((await api(colleague.token, '/notifications')).items.map(row => row.id).sort(), peerRows.slice(0, 2).map(row => row.id).sort());
  assert.deepEqual((await api(outsider.token, '/notifications')).items.map(row => row.id), [peerRows[2].id]);
  const injected = await api(owner.token, `/notifications?tenantId=${foreign.id}&recipientUserId=${outsider.id}&employeeId=${randomUUID()}`);
  assert.deepEqual(injected.items.map(row => row.id), expectedIds);assert.equal(injected.total, 5);assert.equal(injected.unreadCount, 4);
  await api(undefined, '/notifications', 'GET', 401);
  await api(denied.token, '/notifications', 'GET', 403);
  await api(denied.token, `/notifications/${peerRows[3].id}/read`, 'POST', 403);
  for (const id of [peerRows[0].id, peerRows[2].id, randomUUID()]) await api(owner.token, `/notifications/${id}/read`, 'POST', 404);
  await api(colleague.token, `/notifications/${ownRows[0].id}/read`, 'POST', 404);
  milestone('同租户跨账号和跨租户隔离、无权限拒绝及查询身份注入无效');

  for (const query of ['page=0', 'page=-1', 'page=1.5', 'page=abc', 'pageSize=0', 'pageSize=-1', 'pageSize=1.5', 'pageSize=101', 'unreadOnly=1', 'unreadOnly=yes']) await api(owner.token, `/notifications?${query}`, 'GET', 400);
  await api(owner.token, '/notifications/not-a-uuid/read', 'POST', 400);
  assert.deepEqual(await snapshot(), before, 'Reads and rejected requests must not mutate any fixture notification');
  milestone('非法分页筛选和UUID拒绝且查询拒绝请求零写入');

  const target = ownRows[0];
  const read = await api(owner.token, `/notifications/${target.id}/read`, 'POST');notificationShape(read);assert.ok(read.readAt);assert.equal(read.id, target.id);
  const repeated = await api(owner.token, `/notifications/${target.id}/read`, 'POST');assert.deepEqual(repeated, read, 'Repeated marking must preserve the first timestamp');
  const alreadyRead = ownRows[3];
  assert.equal((await api(owner.token, `/notifications/${alreadyRead.id}/read`, 'POST')).readAt, alreadyRead.readAt.toISOString());
  const after = await snapshot();
  assert.deepEqual(after, before.map(row => row.id === target.id ? { ...row, readAt: new Date(read.readAt) } : row), 'Only the requested recipient notification readAt may change');
  const finalList = await api(owner.token, '/notifications');assert.equal(finalList.total, 5);assert.equal(finalList.unreadCount, 3);
  const finalUnread = await api(owner.token, '/notifications?unreadOnly=true');assert.equal(finalUnread.total, 3);assert.equal(finalUnread.unreadCount, 3);assert.ok(finalUnread.items.every(row => row.id !== target.id && row.readAt === null));
  assert.equal((await api(colleague.token, '/notifications')).unreadCount, 2);assert.equal((await api(outsider.token, '/notifications')).unreadCount, 1);
  milestone('本人已读HTTP200幂等保留首个时间、仅目标行变化及未读数同步');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('消息中心自建隔离租户清理'); }
  catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Notification acceptance failed: ${safe(failure.stack || failure.message)}`);process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message));process.exitCode = 1; });
