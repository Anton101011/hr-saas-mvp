/* Isolated, opt-in Offer cancellation affiliation HTTP acceptance; no existing tenant is changed. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(p => existsSync(path.join(p, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'offer-affiliation-loader.cjs'));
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
  const tenant = await prisma.tenant.create({ data: { slug: `offer-affiliation-${stamp}`, name: 'Offer affiliation cancellation fixture' } });tenantIds.push(tenant.id);
  const codes = (await prisma.permission.findMany({ select: { code: true } })).map(row => row.code);
  const adminRole = await prisma.role.create({ data: { tenantId: tenant.id, code: 'offer_admin', name: 'Offer fixture administrator', dataScope: 'TENANT' } });
  await prisma.rolePermission.createMany({ data: codes.map(permissionCode => ({ tenantId: tenant.id, roleId: adminRole.id, permissionCode })) });
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '30m' } });
  const salt = randomBytes(16).toString('hex'), passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  async function user(name, admin = false) {
    const row = await prisma.user.create({ data: { tenantId: tenant.id, email: `${name}@offer-affiliation-fixture.local`, displayName: name, passwordHash } });
    if (admin) await prisma.userRole.create({ data: { tenantId: tenant.id, userId: row.id, roleId: adminRole.id } });
    const token = await jwt.signAsync({ sub: row.id, tenantId: tenant.id });secrets.push(token);return { ...row, token };
  }
  const admin = await user('admin', true), reviewer = await user('reviewer', true), subject = await user('subject');
  const token = admin.token, today = new Date().toISOString().slice(0,10), year = Number(today.slice(0,4));
  const org = await api(token, '/org-units', 'POST', { code: 'OFFER-COMPANY', name: 'Offer cancellation company', type: 'COMPANY' });
  const position = await api(token, '/positions', 'POST', { code: 'OFFER-POS', title: 'Offer contributor', orgUnitId: org.id, approvedHc: 5, approvedFte: 5, allowMultipleHolders: true });
  const budget = await api(token, '/hc-budgets', 'PUT', { orgUnitId: org.id, positionId: position.id, fiscalYear: year, plannedCount: 5 });
  // Approved-HC fixture seam only; candidate, Offer, cost approval and cancellation use real APIs.
  const hc = await prisma.hCRequest.create({ data: { tenantId: tenant.id, requestNo: `HC-AFFILIATION-${stamp}`, budgetId: budget.id, orgUnitId: org.id, positionId: position.id, requesterUserId: admin.id, requestedCount: 2, neededBy: new Date(`${today}T00:00:00.000Z`), status: 'APPROVED', reason: 'Isolated approved HC for Offer cancellation acceptance' } });
  async function acceptedOffer(label) {
    const candidate = await api(token, '/candidates', 'POST', { hcRequestId: hc.id, fullName: label, email: `${label}@candidate-fixture.local` });
    const offer = await api(token, '/offers', 'POST', { candidateId: candidate.id, hcRequestId: hc.id, plannedHireDate: today, employmentType: 'FULL_TIME', workLocation: 'Fixture office' });
    await api(token, `/offers/${offer.id}/status`, 'PATCH', { status: 'SENT' });
    return api(token, `/offers/${offer.id}/status`, 'PATCH', { status: 'ACCEPTED' });
  }
  const offer = await acceptedOffer('withdrawing'), employeeId = offer.employeeId;assert.ok(employeeId);
  await prisma.employee.update({ where: { id: employeeId }, data: { userId: subject.id } });
  assert.equal((await prisma.employee.findUnique({ where: { id: employeeId } })).status, 'PRE_ONBOARDING');
  const center = await api(token, '/cost-centers', 'POST', { code: 'OFFER-CC', name: 'Offer cost center' });
  async function pending(effectiveAt) {
    const draft = await api(token, '/organization/changes', 'POST', { kind: 'COST_ALLOCATION', resourceId: employeeId, reason: 'Pending hire complete allocation', ...(effectiveAt ? { effectiveAt } : {}), payload: { items: [{ costCenterId: center.id, basisPoints: 10000 }] } });
    return api(token, `/organization/changes/${draft.id}/submit`, 'POST', { expectedVersion: draft.version }, 200);
  }
  async function publish(effectiveAt) {
    const change = await pending(effectiveAt);
    return api(reviewer.token, `/organization/changes/${change.id}/approve`, 'POST', { expectedVersion: change.version }, 200);
  }
  const currentCost = await publish(), futureAt = '2090-01-01T00:00:00.000Z';await publish(futureAt);
  const project = await api(token, '/organization/catalog/virtual-orgs', 'POST', { code: 'OFFER-PROJECT', name: 'Offer project', type: 'PROJECT' });
  const currentMember = await api(token, `/organization/virtual-orgs/${project.id}/members`, 'POST', { employeeId, memberRole: 'Contributor', validFrom: new Date(Date.now()-60000).toISOString(), validTo: futureAt, reason: 'Pending hire current project' });
  const futureMember = await api(token, `/organization/virtual-orgs/${project.id}/members`, 'POST', { employeeId, memberRole: 'Contributor', validFrom: futureAt, reason: 'Pending hire future project' });
  const stale = await pending();
  const before = await prisma.employeeCostAllocationProfile.findUnique({ where: { tenantId_employeeId: { tenantId: tenant.id, employeeId } } });
  assert.equal(before.revision, 2);
  assert.equal((await api(subject.token, '/me/cost-allocations')).state, 'CONFIGURED');
  const beforePersonnel = await prisma.employmentAssignment.findMany({ where: { tenantId: tenant.id, employeeId } });assert.ok(beforePersonnel.length);
  assert.equal(await prisma.positionReservation.count({ where: { tenantId: tenant.id, employeeId, status: 'RESERVED' } }),1);
  milestone('真实Offer接受产生待入职、独立审批发布当前未来成本及当前未来项目');

  await api(token, `/offers/${offer.id}/status`, 'PATCH', { status: 'CANCELLED', reason: 'Candidate withdrew before joining' });
  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });assert.equal(employee.status,'CANCELLED');
  assert.equal((await prisma.offer.findUnique({ where: { id: offer.id } })).status,'CANCELLED');
  assert.equal((await prisma.user.findUnique({ where: { id: subject.id } })).status,'DISABLED');
  const members = await prisma.virtualOrgMembership.findMany({ where: { tenantId: tenant.id, employeeId } });
  const endedMember = members.find(row => row.id === currentMember.id), cancelledMember = members.find(row => row.id === futureMember.id);
  assert.ok(endedMember.validTo instanceof Date);assert.equal(endedMember.cancelledAt,null);assert.equal(endedMember.version,currentMember.version+1);
  assert.ok(cancelledMember.cancelledAt instanceof Date);assert.equal(cancelledMember.version,futureMember.version+1);
  assert.equal(endedMember.validTo.getTime(),cancelledMember.cancelledAt.getTime());
  assert.equal(await prisma.virtualOrgMembership.count({ where: { tenantId: tenant.id, employeeId, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } }),0);
  const costs = await prisma.employeeCostAllocation.findMany({ where: { tenantId: tenant.id, employeeId }, include: { lines: true } });
  assert.equal(costs.length,2);
  const endedCost = costs.find(row => row.validFrom.toISOString() === currentCost.effectiveAt), cancelledCost = costs.find(row => row.validFrom.toISOString() === futureAt);
  assert.ok(endedCost && endedCost.validTo instanceof Date);assert.equal(endedCost.cancelledAt,null);
  assert.ok(cancelledCost && cancelledCost.cancelledAt instanceof Date);assert.equal(cancelledCost.validTo,null);
  assert.equal(endedCost.validTo.getTime(),cancelledCost.cancelledAt.getTime());assert.equal(endedCost.validTo.getTime(),endedMember.validTo.getTime());
  assert.ok(costs.every(row => row.lines.length===1 && row.lines[0].basisPoints===10000 && row.lines[0].nameSnapshot==='Offer cost center'));
  assert.equal((await prisma.employeeCostAllocationProfile.findUnique({ where: { id: before.id } })).revision,before.revision+1);
  assert.equal(await prisma.employeeCostAllocation.count({ where: { tenantId: tenant.id, employeeId, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } }),0);
  assert.equal((await api(token, `/organization/employees/${employeeId}/cost-allocations`)).state,'UNCONFIGURED');
  assert.equal(await prisma.employmentAssignment.count({ where: { tenantId: tenant.id, employeeId, cancelledAt: null } }),0);
  assert.equal(await prisma.positionReservation.count({ where: { tenantId: tenant.id, employeeId, status: 'RESERVED' } }),0);
  assert.equal(await prisma.positionReservation.count({ where: { tenantId: tenant.id, employeeId, status: 'RELEASED' } }),1);
  await api(subject.token, '/me/cost-allocations', 'GET', undefined, 401);
  milestone('撤销Offer同事务结束当前成员与成本、取消未来关系、推进版本并释放任职预留');

  const afterCancel = await prisma.employeeCostAllocationProfile.findUnique({ where: { id: before.id } });
  await api(reviewer.token, `/organization/changes/${stale.id}/approve`, 'POST', { expectedVersion: stale.version }, 409);
  assert.equal((await prisma.organizationChange.findUnique({ where: { id: stale.id } })).status,'PENDING');
  assert.equal((await prisma.employeeCostAllocationProfile.findUnique({ where: { id: before.id } })).revision,afterCancel.revision);
  assert.equal(await prisma.employeeCostAllocation.count({ where: { tenantId: tenant.id, employeeId } }),costs.length);
  const arrivedOffer = await acceptedOffer('arriving');
  await api(token, `/employees/${arrivedOffer.employeeId}/confirm-arrival`, 'POST', undefined, 200);
  await api(token, `/offers/${arrivedOffer.id}/status`, 'PATCH', { status: 'CANCELLED', reason: 'Cannot cancel after arrival' },409);
  assert.equal((await prisma.offer.findUnique({ where: { id: arrivedOffer.id } })).status,'ACCEPTED');
  assert.equal((await prisma.employee.findUnique({ where: { id: arrivedOffer.employeeId } })).status,'ACTIVE');
  milestone('旧待批基线拒绝且到岗后Offer仍不可撤销');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('Offer关联撤销隔离租户清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Offer affiliation cancellation acceptance failed: ${safe(failure.stack || failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
