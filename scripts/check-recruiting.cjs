/* Isolated, opt-in local recruiting HTTP acceptance; only fixture tenants are changed. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(directory => existsSync(path.join(directory, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'recruiting-loader.cjs'));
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
  const codes = (await prisma.permission.findMany({ select: { code: true } })).map(row => row.code), recruitingCodes = ['recruiting.read', 'recruiting.create', 'recruiting.update', 'recruiting.offer'];
  async function tenant(label) { const row = await prisma.tenant.create({ data: { slug: `recruiting-${stamp}-${label}`, name: 'Recruiting acceptance fixture' } });tenantIds.push(row.id);return row; }
  async function role(tenantId, label, permissions, dataScope = 'TENANT') {
    const row = await prisma.role.create({ data: { tenantId, code: label, name: label, dataScope } });
    await prisma.rolePermission.createMany({ data: permissions.map(permissionCode => ({ tenantId, roleId: row.id, permissionCode })) });return row;
  }
  async function user(tenantId, label, assignedRole) {
    const row = await prisma.user.create({ data: { tenantId, email: `${label}@recruiting-fixture.invalid`, displayName: label, passwordHash } });
    await prisma.userRole.create({ data: { tenantId, userId: row.id, roleId: assignedRole.id } });
    const token = await jwt.signAsync({ sub: row.id, tenantId });secrets.push(token);return { ...row, token };
  }
  const home = await tenant('home'), foreign = await tenant('foreign');
  const admin = await user(home.id, 'admin', await role(home.id, 'admin', codes)), otherAdmin = await user(foreign.id, 'admin', await role(foreign.id, 'admin', codes));
  const recruiter = await user(home.id, 'recruiter', await role(home.id, 'recruiter', recruitingCodes));
  const scoped = await user(home.id, 'scoped', await role(home.id, 'scoped', recruitingCodes, 'ORG_SUBTREE'));
  await prisma.userRole.create({ data: { tenantId: home.id, userId: scoped.id, roleId: (await role(home.id, 'unrelated_tenant', ['hc.read'])).id } });
  const today = new Date().toISOString().slice(0, 10), year = Number(today.slice(0, 4));
  async function hcFixture(actor, tenantId) {
    const org = await api(actor.token, '/org-units', 'POST', { code: 'REC-CO', name: 'Recruiting company', type: 'COMPANY' });
    const position = await api(actor.token, '/positions', 'POST', { code: 'REC-P', title: 'Recruiting position', orgUnitId: org.id, approvedHc: 20, approvedFte: 20, allowMultipleHolders: true });
    const budget = await api(actor.token, '/hc-budgets', 'PUT', { orgUnitId: org.id, positionId: position.id, fiscalYear: year, plannedCount: 20 });
    const hc = await prisma.hCRequest.create({ data: { tenantId, requestNo: `HC-REC-${stamp}`, budgetId: budget.id, orgUnitId: org.id, positionId: position.id, requesterUserId: actor.id, requestedCount: 5, neededBy: new Date(`${today}T00:00:00Z`), status: 'APPROVED', reason: 'Isolated approved HC fixture' } });return { hc, position };
  }
  const local = await hcFixture(admin, home.id), other = await hcFixture(otherAdmin, foreign.id);
  const options = await api(recruiter.token, '/recruiting/hc-options');assert.equal(options.total, 1);assert.equal(options.items[0].id, local.hc.id);assert.deepEqual(Object.keys(options.items[0]).sort(), ['id', 'requestNo', 'requestedCount', 'neededBy', 'orgUnit', 'position'].sort());
  await api(recruiter.token, '/hc-requests', 'GET', undefined, 403);
  for (const route of ['/recruiting/hc-options', '/recruiting/candidates', '/recruiting/offers']) await api(scoped.token, route, 'GET', undefined, 403);
  const createCandidate = (name, email, actor = recruiter, hcId = local.hc.id) => api(actor.token, '/recruiting/candidates', 'POST', { hcRequestId: hcId, fullName: name, ...(email ? { email } : {}) });
  const patch = (entry, change, expected) => api(recruiter.token, `/recruiting/candidates/${entry.id}`, 'PATCH', { expectedVersion: entry.version, ...change }, expected);
  const createOffer = candidate => api(recruiter.token, '/recruiting/offers', 'POST', { candidateId: candidate.id, hcRequestId: local.hc.id, plannedHireDate: today, employmentType: 'FULL_TIME', workLocation: 'Fixture office' });
  const status = (offer, next, reason, expected = 200) => api(recruiter.token, `/recruiting/offers/${offer.id}/status`, 'POST', { expectedVersion: offer.version, status: next, ...(reason ? { reason } : {}) }, expected);
  const lookupCandidate = async id => { const result = await api(recruiter.token, '/recruiting/candidates?pageSize=100');const entry = result.items.find(row => row.id === id);assert.ok(entry);return entry; };
  function candidateShape(entry) { assert.deepEqual(Object.keys(entry).sort(), ['id', 'hcRequestId', 'fullName', 'email', 'phone', 'status', 'version'].sort()); }
  function offerShape(entry) { assert.deepEqual(Object.keys(entry).sort(), ['id', 'candidateId', 'hcRequestId', 'plannedHireDate', 'employmentType', 'workLocation', 'workloadFte', 'status', 'employeeId', 'sentAt', 'acceptedAt', 'version', 'candidate'].sort());assert.deepEqual(Object.keys(entry.candidate).sort(), ['id', 'fullName'].sort()); }
  let alpha = await createCandidate('Alpha fixture', 'alpha@example.invalid');candidateShape(alpha);assert.equal(alpha.version, 1);
  alpha = await patch(alpha, { status: 'SCREENING' });assert.equal(alpha.status, 'SCREENING');assert.equal(alpha.version, 2);
  alpha = await patch(alpha, { phone: '+55 (11) 1234-5678' });assert.equal(alpha.phone, '+551112345678');
  await api(recruiter.token, `/recruiting/candidates/${alpha.id}`, 'PATCH', { expectedVersion: 1, fullName: 'Stale rewrite' }, 409);
  let alphaOffer = await createOffer(alpha);offerShape(alphaOffer);assert.equal(alphaOffer.version, 1);alpha = await lookupCandidate(alpha.id);assert.equal(alpha.status, 'OFFERED');
  alpha = await patch(alpha, { phone: '+55 (11) 8765-4321' });assert.equal(alpha.phone, '+551187654321');
  await patch(alpha, { status: 'REJECTED' }, 409);
  await api(recruiter.token, `/recruiting/offers/${alphaOffer.id}/status`, 'POST', { status: 'SENT' }, 400);
  alphaOffer = await status(alphaOffer, 'SENT');assert.equal(alphaOffer.version, 2);assert.ok(alphaOffer.sentAt);
  alpha = await lookupCandidate(alpha.id);await patch(alpha, { fullName: 'Sent identity rewrite' }, 409);
  alphaOffer = await status(alphaOffer, 'CANCELLED', 'Candidate withdrew before acceptance');assert.equal(alphaOffer.status, 'CANCELLED');
  alpha = await lookupCandidate(alpha.id);await patch(alpha, { email: 'rewritten-after-cancel@example.invalid' }, 409);
  alpha = await patch(alpha, { status: 'REJECTED' });await patch(alpha, { status: 'SCREENING' }, 409);
  await api(recruiter.token, '/recruiting/offers', 'POST', { candidateId: alpha.id, hcRequestId: local.hc.id, plannedHireDate: today, employmentType: 'FULL_TIME', workLocation: 'Office' }, 409);
  const noContact = await createCandidate('No contact fixture');assert.equal(noContact.email, null);assert.equal(noContact.phone, null);
  const foreignCandidate = await createCandidate('Foreign fixture', 'foreign@example.invalid', otherAdmin, other.hc.id);
  assert.equal((await api(otherAdmin.token, `/recruiting/candidates?hcRequestId=${local.hc.id}`)).total, 0);
  await api(recruiter.token, `/recruiting/candidates/${foreignCandidate.id}`, 'PATCH', { expectedVersion: 1, status: 'SCREENING' }, 404);
  await api(recruiter.token, '/recruiting/candidates', 'POST', { hcRequestId: other.hc.id, fullName: 'Cross tenant' }, 400);
  const firstPage = await api(recruiter.token, '/recruiting/candidates?page=1&pageSize=1');assert.equal(firstPage.items.length, 1);assert.ok(firstPage.total >= 2);
  assert.equal((await api(recruiter.token, '/recruiting/candidates?search=Alpha&status=REJECTED')).items[0].id, alpha.id);
  for (const route of ['/recruiting/candidates?page=0', '/recruiting/offers?pageSize=101', '/recruiting/candidates?hcRequestId=bad', '/recruiting/offers?status=NEW', '/recruiting/hc-options?tenantId=foreign']) await api(recruiter.token, route, 'GET', undefined, 400);
  milestone('招聘专用HC无需hc.read、同权限总部隔离、候选人版本筛选及已发历史身份冻结');

  const block = email => api(admin.token, '/blacklist', 'POST', { fullName: 'Explicit fixture contact', email, subjectType: 'CANDIDATE', reason: 'Recruiting acceptance contact gate' });
  const unblock = entry => api(admin.token, `/blacklist/${entry.id}/revoke`, 'POST', { expectedVersion: entry.version }, 200);
  let beta = await createCandidate('Beta fixture', 'beta@example.invalid'), betaOffer = await createOffer(beta);offerShape(betaOffer);
  let restriction = await block(beta.email);await status(betaOffer, 'SENT', undefined, 409);assert.equal((await prisma.offer.findUnique({ where: { id: betaOffer.id } })).version, 1);await unblock(restriction);
  const sendResults = await Promise.allSettled([1, 2].map(async () => {
    const response = await fetch(`${apiUrl.href}/recruiting/offers/${betaOffer.id}/status`, { method: 'POST', headers: { Authorization: `Bearer ${recruiter.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedVersion: betaOffer.version, status: 'SENT' }), signal: AbortSignal.timeout(30000) });
    const data = await response.json();assert.ok([200, 409].includes(response.status), `Concurrent Offer send returned HTTP ${response.status}`);return { status: response.status, data };
  }));
  for (const result of sendResults) if (result.status === 'rejected') throw result.reason;
  assert.equal(sendResults.filter(row => row.value.status === 200).length, 1);assert.equal(sendResults.filter(row => row.value.status === 409).length, 1);
  betaOffer = sendResults.find(row => row.value.status === 200).value.data;assert.equal(betaOffer.version, 2);
  await api(recruiter.token, `/recruiting/offers/${betaOffer.id}/status`, 'POST', { expectedVersion: 1, status: 'ACCEPTED' }, 409);
  restriction = await block(beta.email);
  const counts = async () => Promise.all(['employee', 'employmentAssignment', 'positionReservation', 'auditLog'].map(model => prisma[model].count({ where: { tenantId: home.id } })));
  const beforeBlockedAccept = await counts();await status(betaOffer, 'ACCEPTED', undefined, 409);assert.deepEqual(await counts(), beforeBlockedAccept);await unblock(restriction);
  betaOffer = await status(betaOffer, 'ACCEPTED');assert.equal(betaOffer.version, 3);assert.ok(betaOffer.employeeId);assert.equal((await prisma.employee.findUnique({ where: { id: betaOffer.employeeId } })).status, 'PRE_ONBOARDING');
  beta = await lookupCandidate(beta.id);assert.equal(beta.status, 'HIRED');await patch(beta, { status: 'REJECTED' }, 409);
  restriction = await block(beta.email);
  const personBefore = await prisma.employee.findUnique({ where: { id: betaOffer.employeeId } }), assignmentsBefore = await prisma.employmentAssignment.findMany({ where: { tenantId: home.id, employeeId: betaOffer.employeeId }, orderBy: { id: 'asc' } }), reservationsBefore = await prisma.positionReservation.findMany({ where: { tenantId: home.id, employeeId: betaOffer.employeeId }, orderBy: { id: 'asc' } });
  await api(admin.token, `/employees/${betaOffer.employeeId}/confirm-arrival`, 'POST', undefined, 409);
  assert.deepEqual(await prisma.employee.findUnique({ where: { id: betaOffer.employeeId } }), personBefore);assert.deepEqual(await prisma.employmentAssignment.findMany({ where: { tenantId: home.id, employeeId: betaOffer.employeeId }, orderBy: { id: 'asc' } }), assignmentsBefore);assert.deepEqual(await prisma.positionReservation.findMany({ where: { tenantId: home.id, employeeId: betaOffer.employeeId }, orderBy: { id: 'asc' } }), reservationsBefore);
  await unblock(restriction);await api(admin.token, `/employees/${betaOffer.employeeId}/confirm-arrival`, 'POST', undefined, 200);assert.equal((await prisma.employee.findUnique({ where: { id: betaOffer.employeeId } })).status, 'ACTIVE');
  await status(betaOffer, 'CANCELLED', 'Too late after arrival', 409);
  const offers = await api(recruiter.token, '/recruiting/offers?status=ACCEPTED');assert.equal(offers.items[0].id, betaOffer.id);offers.items.forEach(offerShape);
  for (const route of ['/candidates', '/offers']) { const legacy = await api(recruiter.token, route);assert.ok(Array.isArray(legacy) && legacy.length <= 100);legacy.forEach(route === '/candidates' ? candidateShape : offerShape); }
  milestone('Offer严格版本并发唯一成功、发送接受黑名单原子门禁、待入职与确认在职及旧安全数组兼容');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('招聘自建隔离租户清理'); }
  catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Recruiting acceptance failed: ${safe(failure.stack || failure.message)}`);process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message));process.exitCode = 1; });
