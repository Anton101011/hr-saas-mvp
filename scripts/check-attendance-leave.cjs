/* Isolated, opt-in local attendance/leave HTTP acceptance; only fixture tenants are changed. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(directory => existsSync(path.join(directory, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'attendance-loader.cjs'));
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
    if (await prisma.leaveBalanceEntry.count({ where: { tenantId } })) {
      // PostgreSQL holds the table lock through commit. A rollback restores the trigger.
      await prisma.$transaction(async tx => {
        await tx.$executeRaw`ALTER TABLE "LeaveBalanceEntry" DISABLE TRIGGER "LeaveBalanceEntry_immutable"`;
        await tx.leaveBalanceEntry.deleteMany({ where: { tenantId } });
        await tx.$executeRaw`ALTER TABLE "LeaveBalanceEntry" ENABLE TRIGGER "LeaveBalanceEntry_immutable"`;
      });
    }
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
  const codes = (await prisma.permission.findMany({ select: { code: true } })).map(row => row.code);
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '30m' } });
  const salt = randomBytes(16).toString('hex'), passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  async function tenant(label) { const row = await prisma.tenant.create({ data: { slug: `attendance-${stamp}-${label}`, name: 'Attendance acceptance fixture' } });tenantIds.push(row.id);return row; }
  async function role(tenantId, code, permissions, dataScope = 'TENANT') {
    const row = await prisma.role.create({ data: { tenantId, code, name: code, dataScope } });
    await prisma.rolePermission.createMany({ data: permissions.map(permissionCode => ({ tenantId, roleId: row.id, permissionCode })) });return row;
  }
  async function user(tenantId, label, assignedRole) {
    const row = await prisma.user.create({ data: { tenantId, email: `${label}@attendance-fixture.invalid`, displayName: label, passwordHash } });
    if (assignedRole) await prisma.userRole.create({ data: { tenantId, userId: row.id, roleId: assignedRole.id } });
    const token = await jwt.signAsync({ sub: row.id, tenantId });secrets.push(token);return { ...row, token };
  }
  const home = await tenant('home'), foreign = await tenant('foreign');
  const hqRole = await role(home.id, 'hq', codes), foreignHqRole = await role(foreign.id, 'hq', codes);
  const dailyCodes = ['attendance.read', 'attendance.punch', 'attendance.correct', 'leave.read', 'leave.create', 'leave.approve', 'attendance.approve_correction', 'notifications.read_self', 'workflows.tasks.read_self', 'workflows.tasks.decide'];
  const dailyRole = await role(home.id, 'employee', dailyCodes, 'SELF'), foreignDailyRole = await role(foreign.id, 'employee', dailyCodes, 'SELF');
  const reviewCodes = ['workflows.tasks.read_self', 'workflows.tasks.decide', 'leave.approve', 'attendance.approve_correction', 'notifications.read_self'];
  const reviewRole1 = await role(home.id, 'review1', reviewCodes), reviewRole2 = await role(home.id, 'review2', reviewCodes);
  const admin = await user(home.id, 'admin-unlinked', hqRole), otherAdmin = await user(foreign.id, 'admin-unlinked', foreignHqRole);
  const reviewer1 = await user(home.id, 'reviewer1', reviewRole1), reviewer2 = await user(home.id, 'reviewer2', reviewRole2);
  const subject = await user(home.id, 'subject', dailyRole), peer = await user(home.id, 'peer', dailyRole), pre = await user(home.id, 'pre', dailyRole), suspended = await user(home.id, 'suspended', dailyRole), unlinked = await user(home.id, 'unlinked', dailyRole);
  const outsider = await user(foreign.id, 'outsider', foreignDailyRole);
  async function structure(actor) {
    const org = await api(actor.token, '/org-units', 'POST', { code: 'ATT-CO', name: 'Attendance company', type: 'COMPANY' });
    const position = await api(actor.token, '/positions', 'POST', { code: 'ATT-P', title: 'Employee', orgUnitId: org.id, approvedHc: 20, approvedFte: 20, allowMultipleHolders: true });return { org, position };
  }
  await prisma.payrollBatch.createMany({ data: Array.from({ length: 21 }, (_, index) => ({
    tenantId: home.id, uploadedByUserId: admin.id, currency: 'BRL',
    period: `${2028 + Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`,
  })) });
  const firstBatchPage = await api(admin.token, '/payroll-batches?page=1&pageSize=20');
  const secondBatchPage = await api(admin.token, '/payroll-batches?page=2&pageSize=20');
  assert.equal(firstBatchPage.total, 21);
  assert.equal(secondBatchPage.total, 21);
  assert.equal(firstBatchPage.items.length, 20);
  assert.equal(secondBatchPage.items.length, 1);
  assert.equal(secondBatchPage.page, 2);
  assert.equal(new Set([...firstBatchPage.items, ...secondBatchPage.items].map(row => row.id)).size, 21);
  assert.equal((await api(otherAdmin.token, '/payroll-batches?page=1&pageSize=20')).total, 0);
  milestone('真实工资单批次分页及租户隔离');

  const homeStructure = await structure(admin), foreignStructure = await structure(otherAdmin);
  async function employee(actor, structure, account, active = true) {
    const row = await api(actor.token, '/employees', 'POST', { employeeNo: account.displayName, fullName: account.displayName, orgUnitId: structure.org.id, positionId: structure.position.id });
    if (active) await api(actor.token, `/employees/${row.id}/confirm-arrival`, 'POST', undefined, 200);
    await prisma.employee.update({ where: { id: row.id }, data: { userId: account.id } });return row;
  }
  const person = await employee(admin, homeStructure, subject), colleague = await employee(admin, homeStructure, peer);
  await employee(admin, homeStructure, pre, false);const suspendedPerson = await employee(admin, homeStructure, suspended);
  await prisma.employee.update({ where: { id: suspendedPerson.id }, data: { status: 'SUSPENDED' } });
  const foreignPerson = await employee(otherAdmin, foreignStructure, outsider);
  const scopedRole = await role(home.id, 'scoped_settings', ['organization.update'], 'ORG_SUBTREE');
  await prisma.roleOrgScope.create({ data: { tenantId: home.id, roleId: scopedRole.id, orgUnitId: homeStructure.org.id } });
  const unrelatedTenantRole = await role(home.id, 'unrelated_tenant', ['leave.read']);
  const scoped = await user(home.id, 'scoped', scopedRole);
  await prisma.userRole.create({ data: { tenantId: home.id, userId: scoped.id, roleId: unrelatedTenantRole.id } });
  const initialSettings = await api(subject.token, '/attendance/settings');assert.equal(initialSettings.timeZone, 'UTC');
  await api(admin.token, '/attendance/settings', 'PUT', { expectedVersion: initialSettings.version, timeZone: 'Not/AZone' }, 400);
  let settings = await api(admin.token, '/attendance/settings', 'PUT', { expectedVersion: initialSettings.version, timeZone: 'Asia/Shanghai' });assert.equal(settings.version, initialSettings.version + 1);
  await api(admin.token, '/attendance/settings', 'PUT', { expectedVersion: initialSettings.version, timeZone: 'UTC' }, 409);
  await api(scoped.token, '/attendance/settings', 'PUT', { expectedVersion: settings.version, timeZone: 'UTC' }, 403);
  assert.equal((await api(otherAdmin.token, '/attendance/settings')).timeZone, 'UTC');
  const leaveType = await api(admin.token, '/leave-types', 'POST', { code: 'ANNUAL', name: 'Annual original' });
  const otherType = await api(otherAdmin.token, '/leave-types', 'POST', { code: 'ANNUAL', name: 'Foreign annual' });
  assert.deepEqual((await api(subject.token, '/leave-types')).map(row => row.id), [leaveType.id]);
  await api(subject.token, '/leave-types?includeInactive=true', 'GET', undefined, 403);
  await api(scoped.token, '/leave-types', 'POST', { code: 'SCOPED', name: 'Rejected scoped type' }, 403);
  await api(admin.token, `/leave-types/${otherType.id}`, 'PATCH', { expectedVersion: otherType.version, active: false }, 409);
  milestone('业务IANA时区版本并发保护、总部权限不借范围及假别租户隔离');

  const leaveBody = (typeId = leaveType.id) => ({ leaveTypeId: typeId, startAt: '2030-01-02T09:00:00+08:00', endAt: '2030-01-02T18:00:00+08:00', reason: 'Attendance acceptance leave' });
  const correctionBody = (date = '2020-01-02', punchType = 'IN') => ({ workDate: date, punchType, requestedAt: `${date}T09:00:00+08:00`, reason: 'Attendance acceptance correction' });
  const resourceCounts = async () => Promise.all(['leaveRequest', 'attendanceCorrection', 'workflowInstance', 'workflowTask', 'workflowAction', 'notification', 'auditLog'].map(model => prisma[model].count({ where: { tenantId: home.id } })));
  const beforeUnconfigured = await resourceCounts();
  await api(subject.token, '/leave-requests', 'POST', leaveBody(), 400);
  assert.deepEqual(await resourceCounts(), beforeUnconfigured);
  const calendar = await api(admin.token, '/work-calendars', 'POST', {
    code: 'ACCEPTANCE', name: 'Acceptance calendar', effectiveFrom: '2029-01-01',
    timeZone: 'Asia/Shanghai', workWeekDays: [1, 2, 3, 4, 5],
    dayStart: '09:00', dayEnd: '18:00', holidays: [],
  });
  const version = calendar.versions[0];
  const calendarPath = `/work-calendars/${calendar.id}/versions/${version.id}`;
  assert.equal((await api(admin.token, `${calendarPath}/preview`, 'POST', { expectedRevision: version.revision }, 200)).canPublish, true);
  await api(admin.token, `${calendarPath}/publish`, 'POST', { expectedRevision: version.revision });
  const policy = await api(admin.token, '/leave-policy-versions', 'POST', {
    leaveTypeId: leaveType.id, calendarVersionId: version.id, scopeType: 'TENANT',
    effectiveFrom: '2029-01-01', unit: 'WORKDAY', minimumNoticeMinutes: 0,
    allowOverlap: true, requireSufficientBalance: true,
  });
  const policyPath = `/leave-policy-versions/${policy.id}`;
  assert.equal((await api(admin.token, `${policyPath}/preview`, 'POST', { expectedRevision: policy.revision })).canPublish, true);
  await api(admin.token, `${policyPath}/publish`, 'POST', { expectedRevision: policy.revision });
  milestone('管理端工作日历与请假政策草稿预览和发布');
  await api(subject.token, '/leave-requests', 'POST', leaveBody(), 409);
  const adjustment = {
    employeeId: person.id, leaveTypeId: leaveType.id, unit: 'WORKDAY',
    direction: 'CREDIT', amount: 20, idempotencyKey: randomUUID(), reason: 'Acceptance opening balance',
  };
  const credited = await api(admin.token, '/leave-balances/adjustments', 'POST', adjustment);
  assert.equal(credited.balance, 20);
  const replay = await api(admin.token, '/leave-balances/adjustments', 'POST', adjustment);
  assert.equal(replay.entry.id, credited.entry.id);
  assert.equal(replay.balance, 20);
  const openingRows = [person, colleague].map(employee => ({
    employeeNo: employee.employeeNo, leaveTypeCode: leaveType.code, unit: 'HOUR', amount: '7.5',
  }));
  const openingEntries = () => prisma.leaveBalanceEntry.count({ where: { tenantId: home.id, kind: 'OPENING' } });
  const invalidPreview = await api(admin.token, '/leave-balances/import-preview', 'POST', { rows: [openingRows[0], openingRows[0]] }, 200);
  assert.equal(invalidPreview.valid, false);
  assert.ok(invalidPreview.errors.some(error => error.row === 2 && error.code === 'DUPLICATE_ROW'));
  const openingPreview = await api(admin.token, '/leave-balances/import-preview', 'POST', { rows: openingRows }, 200);
  assert.equal(openingPreview.valid, true);
  assert.equal(openingPreview.rowCount, 2);
  await api(admin.token, '/leave-balances/import', 'POST', { rows: openingRows, fingerprint: '0'.repeat(64) }, 409);
  assert.equal(await openingEntries(), 0);
  const openingBatch = { rows: openingRows, fingerprint: openingPreview.fingerprint };
  assert.equal((await api(admin.token, '/leave-balances/import', 'POST', openingBatch)).importedRows, 2);
  const repeatBatch = await api(admin.token, '/leave-balances/import', 'POST', openingBatch);
  assert.equal(repeatBatch.alreadyImported, true);
  assert.equal(repeatBatch.importedRows, 0);
  assert.equal(await openingEntries(), 2);
  const openingAudit = await prisma.auditLog.findMany({
    where: { tenantId: home.id, action: 'attendance.leave-balance.import' },
    select: { actorUserId: true, resourceId: true, summary: true },
  });
  assert.equal(openingAudit.length, 1);
  assert.equal(JSON.parse(openingAudit[0].summary).fingerprint, openingPreview.fingerprint);
  assert.equal(JSON.parse(openingAudit[0].summary).rowCount, 2);
  const importedEntries = await prisma.leaveBalanceEntry.findMany({
    where: { tenantId: home.id, kind: 'OPENING' },
    select: { sourceId: true, unit: true, delta: true, actorUserId: true },
  });
  for (const entry of importedEntries) {
    assert.equal(entry.sourceId, openingAudit[0].resourceId);
    assert.equal(entry.actorUserId, openingAudit[0].actorUserId);
    assert.equal(entry.unit, 'HOUR');
    assert.equal(Number(entry.delta), 7.5);
  }
  milestone('期初余额批量预览校验、指纹保护及重试不重复入账');
  const beforeMissing = await resourceCounts();
  await api(subject.token, '/leave-requests', 'POST', leaveBody(), 400);
  await api(subject.token, '/attendance/corrections', 'POST', correctionBody(), 400);
  assert.deepEqual(await resourceCounts(), beforeMissing);
  for (const [account, status] of [[unlinked, 403], [pre, 403], [suspended, 401]]) {
    await api(account.token, '/attendance/punches', 'POST', { type: 'IN', idempotencyKey: randomUUID() }, status);
    await api(account.token, '/leave-requests', 'POST', leaveBody(), status);
    await api(account.token, '/attendance/corrections', 'POST', correctionBody(), status);
  }
  await api(subject.token, '/leave-requests', 'POST', leaveBody(otherType.id), 400);
  await api(subject.token, '/attendance/punches', 'POST', { type: 'IN', idempotencyKey: randomUUID(), employeeId: colleague.id, occurredAt: '2020-01-01T00:00:00Z' }, 400);
  milestone('无模板申请工作流消息审计零残留、未绑定待入职停职拒绝及写入身份不可覆盖');

  const key = randomUUID(), beforePunch = Date.now();
  const punch = await api(subject.token, '/attendance/punches', 'POST', { type: 'IN', idempotencyKey: key });
  assert.ok(Date.parse(punch.occurredAt) >= beforePunch && Date.parse(punch.occurredAt) <= Date.now());assert.equal(punch.source, 'SELF_SERVICE');assert.equal(punch.businessTimeZone, 'Asia/Shanghai');assert.equal(punch.occurredAt, punch.recordedAt);
  assert.equal((await api(subject.token, '/attendance/punches', 'POST', { type: 'IN', idempotencyKey: key.toUpperCase() })).id, punch.id);
  await api(subject.token, '/attendance/punches', 'POST', { type: 'OUT', idempotencyKey: key }, 409);
  await api(subject.token, '/attendance/punches', 'POST', { type: 'IN', idempotencyKey: randomUUID() }, 409);
  async function outcome(token, route, body) {
    const response = await fetch(`${apiUrl.href}${route}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const data = await response.json();assert.ok([200, 201, 409].includes(response.status), `Concurrent ${route}: ${safe(JSON.stringify({ status: response.status, code: data.code, message: data.message, requestId: data.requestId }))}; expected successful winner or conflict`);return { status: response.status, data };
  }
  async function settledRace(requests) {
    const results = await Promise.allSettled(requests);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    return results.map(result => result.value);
  }
  const punches = await settledRace([1, 2].map(() => outcome(subject.token, '/attendance/punches', { type: 'OUT', idempotencyKey: randomUUID() })));
  assert.equal(punches.filter(result => result.status === 201).length, 1);assert.equal(punches.filter(result => result.status === 409).length, 1);
  await api(peer.token, '/attendance/punches', 'POST', { type: 'IN', idempotencyKey: randomUUID() });
  const ownPunches = await api(subject.token, `/attendance/punches?mine=true&from=${punch.workDate}&to=${punch.workDate}`);assert.equal(ownPunches.total, 2);assert.ok(ownPunches.items.every(row => row.employee.id === person.id));
  assert.equal((await api(subject.token, `/attendance/punches?employeeId=${colleague.id}`)).total, 0);
  const hrView = await api(admin.token, '/attendance/punches?mine=false');assert.equal(hrView.linked, false);assert.equal(hrView.total, 3);
  assert.equal((await api(admin.token, '/attendance/punches?mine=true')).total, 0);
  for (const route of ['/attendance/punches', '/leave-requests', '/attendance/corrections']) {
    await api(subject.token, `${route}?mine=true&employeeId=${colleague.id}`, 'GET', undefined, 400);
    assert.equal((await api(outsider.token, `${route}?employeeId=${person.id}`)).total, 0);
  }
  for (const query of ['from=2026-02-30', 'from=2020-01-01&to=2022-01-01', 'page=0', 'pageSize=101', 'mine=invalid']) await api(subject.token, `/attendance/punches?${query}`, 'GET', undefined, 400);
  assert.deepEqual(Object.keys(punch.employee).sort(), ['fullName', 'id', 'employeeNo'].sort());
  assert.ok(!('tenantId' in punch) && !('idempotencyKey' in punch) && !('phone' in punch.employee));
  milestone('打卡服务器事实UUID重试幂等、日内类型并发一胜、公司日期过滤及员工范围白名单');

  async function template(businessType) {
    return api(admin.token, '/workflow-templates', 'PUT', { businessType, name: `Two-step ${businessType}`, expectedVersion: 0, steps: [{ stepOrder: 1, name: 'First reviewer', approverUserId: reviewer1.id }, { stepOrder: 2, name: 'Final reviewer', approverUserId: reviewer2.id }] });
  }
  const initialLeaveTemplate = await template('LEAVE_REQUEST');await template('ATTENDANCE_CORRECTION');
  const taskFor = async (account, businessId) => { const task = (await api(account.token, '/workflow-tasks')).find(row => row.instance.businessId === businessId);assert.ok(task, 'Assigned pending workflow task must exist');return task; };
  const decide = (account, task, expected = 200) => api(account.token, `/workflow-tasks/${task.id}/decision`, 'POST', { decision: 'APPROVED' }, expected);
  const request = await api(subject.token, '/leave-requests', 'POST', leaveBody());
  const selfTask = await prisma.workflowTask.create({ data: { tenantId: home.id, instanceId: request.workflowId, stepOrder: 1, assigneeUserId: subject.id } });
  await decide(subject, selfTask, 403);
  const firstTask = await taskFor(reviewer1, request.id);await decide(reviewer1, firstTask);
  assert.equal((await prisma.leaveRequest.findUnique({ where: { id: request.id } })).status, 'PENDING');
  const finalTask = await taskFor(reviewer2, request.id);
  const renamedType = await api(admin.token, `/leave-types/${leaveType.id}`, 'PATCH', { expectedVersion: leaveType.version, name: 'Annual renamed' });
  await api(admin.token, `/leave-types/${leaveType.id}`, 'PATCH', { expectedVersion: leaveType.version, name: 'Stale rename' }, 409);
  const detail = await api(reviewer2.token, `/workflow-tasks/${finalTask.id}`);assert.equal(detail.business.leaveType.name, 'Annual original');
  await decide(reviewer2, finalTask);assert.equal((await prisma.leaveRequest.findUnique({ where: { id: request.id } })).status, 'APPROVED');
  const ownLeaves = await api(subject.token, '/leave-requests?mine=true');assert.equal(ownLeaves.items.find(row => row.id === request.id).leaveTypeName, 'Annual original');
  const disabledType = await api(admin.token, `/leave-types/${leaveType.id}`, 'PATCH', { expectedVersion: renamedType.version, active: false });
  await api(subject.token, '/leave-requests', 'POST', leaveBody(), 400);assert.deepEqual(await api(subject.token, '/leave-types'), []);
  await api(admin.token, `/leave-types/${leaveType.id}`, 'PATCH', { expectedVersion: disabledType.version, active: true });
  milestone('真实两级请假末级生效、禁止自审、假别名称快照与停用版本保护');

  const withdraw = await api(subject.token, '/leave-requests', 'POST', leaveBody());
  const balanceForEmployee = async () => Number((await prisma.leaveBalanceEntry.aggregate({
    where: { tenantId: home.id, employeeId: person.id, leaveTypeId: leaveType.id, unit: 'WORKDAY' },
    _sum: { delta: true },
  }))._sum.delta ?? 0);
  assert.equal(await balanceForEmployee(), 18);

  await api(peer.token, `/leave-requests/${withdraw.id}/withdraw`, 'POST', undefined, 404);
  await api(outsider.token, `/leave-requests/${withdraw.id}/withdraw`, 'POST', undefined, 404);
  await api(subject.token, `/leave-requests/${withdraw.id}/withdraw`, 'POST', undefined, 200);
  assert.equal(await balanceForEmployee(), 19);
  milestone('余额不足拒绝、管理端幂等入账、审批扣减及撤回返还');
  assert.equal((await prisma.leaveRequest.findUnique({ where: { id: withdraw.id } })).status, 'WITHDRAWN');
  assert.equal((await prisma.workflowInstance.findUnique({ where: { id: withdraw.workflowId } })).status, 'CANCELLED');
  assert.equal(await prisma.workflowTask.count({ where: { tenantId: home.id, instanceId: withdraw.workflowId, status: 'PENDING' } }), 0);
  assert.equal(await prisma.workflowAction.count({ where: { tenantId: home.id, instanceId: withdraw.workflowId, action: 'WITHDRAWN' } }), 1);
  await api(subject.token, `/leave-requests/${withdraw.id}/withdraw`, 'POST', undefined, 409);
  for (let attempt = 0; attempt < 8; attempt++) {
  const competing = await api(subject.token, '/leave-requests', 'POST', leaveBody());
  await decide(reviewer1, await taskFor(reviewer1, competing.id));
  const competingTask = await taskFor(reviewer2, competing.id);
  const competition = await settledRace([outcome(subject.token, `/leave-requests/${competing.id}/withdraw`, {}), outcome(reviewer2.token, `/workflow-tasks/${competingTask.id}/decision`, { decision: 'APPROVED' })]);
  assert.equal(competition.filter(row => row.status === 200).length, 1);assert.equal(competition.filter(row => row.status === 409).length, 1);
  const competitionBusiness = await prisma.leaveRequest.findUnique({ where: { id: competing.id } }), competitionWorkflow = await prisma.workflowInstance.findUnique({ where: { id: competing.workflowId } });
  assert.ok((competitionBusiness.status === 'APPROVED' && competitionWorkflow.status === 'APPROVED') || (competitionBusiness.status === 'WITHDRAWN' && competitionWorkflow.status === 'CANCELLED'));
  }
  milestone('本人撤回同步业务实例任务动作、跨账号撤回拒绝及末级审批竞争唯一胜者');

  const originalPunches = await prisma.attendancePunch.findMany({ where: { tenantId: home.id }, orderBy: { id: 'asc' } });
  const correction = await api(subject.token, '/attendance/corrections', 'POST', correctionBody('2020-01-03'));
  await decide(reviewer1, await taskFor(reviewer1, correction.id));
  assert.equal(await prisma.attendancePunch.count({ where: { tenantId: home.id, idempotencyKey: `correction:${correction.id}` } }), 0);
  settings = await api(admin.token, '/attendance/settings', 'PUT', { expectedVersion: settings.version, timeZone: 'UTC' });
  const beforeApproval = Date.now();await decide(reviewer2, await taskFor(reviewer2, correction.id));
  const derived = await prisma.attendancePunch.findFirst({ where: { tenantId: home.id, idempotencyKey: `correction:${correction.id}` } });assert.ok(derived);
  assert.equal(derived.source, 'CORRECTION');assert.equal(derived.businessTimeZone, 'Asia/Shanghai');assert.equal(derived.workDate.toISOString().slice(0, 10), '2020-01-03');assert.equal(derived.occurredAt.toISOString(), correction.requestedAt);assert.ok(derived.recordedAt.getTime() >= beforeApproval);
  assert.deepEqual(await prisma.attendancePunch.findMany({ where: { id: { in: originalPunches.map(row => row.id) } }, orderBy: { id: 'asc' } }), originalPunches);
  settings = await api(admin.token, '/attendance/settings', 'PUT', { expectedVersion: settings.version, timeZone: 'Asia/Shanghai' });
  const correctionWithdrawal = await api(subject.token, '/attendance/corrections', 'POST', correctionBody('2020-01-04'));
  await api(subject.token, `/attendance/corrections/${correctionWithdrawal.id}/withdraw`, 'POST', undefined, 200);
  assert.equal((await prisma.attendanceCorrection.findUnique({ where: { id: correctionWithdrawal.id } })).status, 'WITHDRAWN');
  assert.equal(await prisma.attendancePunch.count({ where: { tenantId: home.id, idempotencyKey: `correction:${correctionWithdrawal.id}` } }), 0);
  milestone('补卡两级终审生成显式来源和双时间、保存时区不受设置变更影响且原事实不变');

  const conflict = await api(subject.token, '/attendance/corrections', 'POST', correctionBody('2020-01-05'));
  await decide(reviewer1, await taskFor(reviewer1, conflict.id));const conflictTask = await taskFor(reviewer2, conflict.id);
  const legacy = await prisma.attendancePunch.create({ data: { tenantId: home.id, employeeId: person.id, type: 'IN', occurredAt: new Date('2020-01-05T02:00:00Z'), source: 'LEGACY_FIXTURE', idempotencyKey: randomUUID() } });
  await decide(reviewer2, conflictTask, 409);
  assert.equal((await prisma.workflowTask.findUnique({ where: { id: conflictTask.id } })).status, 'PENDING');assert.equal((await prisma.attendanceCorrection.findUnique({ where: { id: conflict.id } })).status, 'PENDING');
  assert.equal(await prisma.attendancePunch.count({ where: { tenantId: home.id, idempotencyKey: `correction:${conflict.id}` } }), 0);
  assert.deepEqual(await prisma.attendancePunch.findUnique({ where: { id: legacy.id } }), legacy);
  const unavailable = await api(subject.token, '/attendance/corrections', 'POST', correctionBody('2020-01-06'));
  await decide(reviewer1, await taskFor(reviewer1, unavailable.id));const unavailableTask = await taskFor(reviewer2, unavailable.id);
  await prisma.employee.update({ where: { id: person.id }, data: { status: 'SUSPENDED' } });await decide(reviewer2, unavailableTask, 409);
  assert.equal((await prisma.workflowTask.findUnique({ where: { id: unavailableTask.id } })).status, 'PENDING');assert.equal((await prisma.attendanceCorrection.findUnique({ where: { id: unavailable.id } })).status, 'PENDING');
  await prisma.employee.update({ where: { id: person.id }, data: { status: 'ACTIVE' } });
  await prisma.rolePermission.deleteMany({ where: { tenantId: home.id, roleId: reviewRole2.id, permissionCode: 'attendance.approve_correction' } });
  await api(reviewer2.token, `/workflow-tasks/${unavailableTask.id}`, 'GET', undefined, 403);await decide(reviewer2, unavailableTask, 403);
  await prisma.rolePermission.create({ data: { tenantId: home.id, roleId: reviewRole2.id, permissionCode: 'attendance.approve_correction' } });
  const notifications = await api(subject.token, '/notifications?pageSize=100');
  assert.ok(notifications.items.some(row => row.businessId === request.id && row.eventType === 'APPROVAL_FINISHED'));
  assert.ok(notifications.items.some(row => row.businessId === withdraw.id && row.eventType === 'APPROVAL_WITHDRAWN'));
  assert.ok(notifications.items.some(row => row.businessId === correction.id && row.eventType === 'APPROVAL_FINISHED'));
  const foreignMessages = await api(outsider.token, '/notifications');assert.equal(foreignMessages.total, 0);
  assert.equal((await api(subject.token, `/attendance/corrections?employeeId=${foreignPerson.id}`)).total, 0);
  milestone('旧打卡冲突及终审停职整笔回滚、业务权限撤销即时生效、通知本人可见');

  const leadershipTemplate = await api(admin.token, '/workflow-templates', 'PUT', {
    businessType: 'LEAVE_REQUEST', name: 'Leave approval by organization leader',
    expectedVersion: initialLeaveTemplate.version,
    steps: [{ stepOrder: 1, name: 'Organization leader', approverOrgLeader: true }],
  });
  assert.equal(leadershipTemplate.steps[0].approverOrgLeader, true);
  const beforeNoLeader = await resourceCounts();
  await api(subject.token, '/leave-requests', 'POST', leaveBody(), 400);
  assert.deepEqual(await resourceCounts(), beforeNoLeader);
  const leadershipPosition = await api(admin.token, '/positions', 'POST', {
    code: 'ATT-LEAD', title: 'Leave approver', orgUnitId: homeStructure.org.id,
    approvedHc: 1, approvedFte: 1,
  });
  await employee(admin, { ...homeStructure, position: leadershipPosition }, reviewer2);
  await api(admin.token, `/organization/org-units/${homeStructure.org.id}/leaders`, 'POST', {
    positionId: leadershipPosition.id, kind: 'PRIMARY', selection: 'PRIMARY_HOLDER',
    validFrom: new Date().toISOString(), reason: 'Leave routing acceptance',
  });
  const routedLeave = await api(subject.token, '/leave-requests', 'POST', leaveBody());
  const routedTask = await taskFor(reviewer2, routedLeave.id);
  assert.ok(!(await api(reviewer1.token, '/workflow-tasks')).some(task => task.instance.businessId === routedLeave.id));
  await decide(reviewer2, routedTask);
  assert.equal((await prisma.leaveRequest.findUnique({ where: { id: routedLeave.id } })).status, 'APPROVED');
  milestone('发布组织负责人审批、无负责人回滚、请假正确指派和批准');

}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('考勤请假自建隔离租户清理'); }
  catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Attendance/leave acceptance failed: ${safe(failure.stack || failure.message)}`);process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message));process.exitCode = 1; });
