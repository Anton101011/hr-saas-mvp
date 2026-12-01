/* Isolated, opt-in local learning HTTP acceptance; only fixture tenants are changed. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(directory => existsSync(path.join(directory, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'learning-loader.cjs'));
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
    if (await prisma.trainingFeedback.count({ where: { tenantId } })) {
      // Keep the lock until commit so other sessions always see the trigger enabled.
      await prisma.$transaction(async tx => {
        await tx.$executeRaw`ALTER TABLE "TrainingFeedback" DISABLE TRIGGER "training_feedback_immutable_trigger"`;
        await tx.trainingFeedback.deleteMany({ where: { tenantId } });
        await tx.$executeRaw`ALTER TABLE "TrainingFeedback" ENABLE TRIGGER "training_feedback_immutable_trigger"`;
      });
    }
    if (await prisma.performanceReviewEvent.count({ where: { tenantId } })) {
      await prisma.$transaction(async tx => {
        await tx.$executeRaw`ALTER TABLE "PerformanceReviewEvent" DISABLE TRIGGER performance_review_event_immutable_trigger`;
        await tx.performanceReviewEvent.deleteMany({ where: { tenantId } });
        await tx.$executeRaw`ALTER TABLE "PerformanceReviewEvent" ENABLE TRIGGER performance_review_event_immutable_trigger`;
      });
    }
    if (await prisma.talentNominationEvent.count({ where: { tenantId } })) {
      await prisma.$transaction(async tx => {
        await tx.$executeRaw`ALTER TABLE "TalentNominationEvent" DISABLE TRIGGER talent_nomination_event_immutable_trigger`;
        await tx.talentNominationEvent.deleteMany({ where: { tenantId } });
        await tx.$executeRaw`ALTER TABLE "TalentNominationEvent" ENABLE TRIGGER talent_nomination_event_immutable_trigger`;
      });
    }
    if (await prisma.certificateIssue.count({ where: { tenantId } })) {
      await prisma.$transaction(async tx => {
        await tx.$executeRaw`ALTER TABLE "CertificateIssue" DISABLE TRIGGER certificate_issue_immutable_trigger`;
        await tx.certificateIssue.deleteMany({ where: { tenantId } });
        await tx.$executeRaw`ALTER TABLE "CertificateIssue" ENABLE TRIGGER certificate_issue_immutable_trigger`;
      });
    }
    if (await prisma.confidentialReportEvent.count({ where: { tenantId } })) {
      await prisma.$transaction(async tx => {
        await tx.$executeRaw`ALTER TABLE "ConfidentialReportEvent" DISABLE TRIGGER confidential_report_event_immutable`;
        await tx.confidentialReportEvent.deleteMany({ where: { tenantId } });
        await tx.$executeRaw`ALTER TABLE "ConfidentialReportEvent" ENABLE TRIGGER confidential_report_event_immutable`;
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
  async function tenant(label) { const row = await prisma.tenant.create({ data: { slug: `learning-${stamp}-${label}`, name: 'Learning acceptance fixture' } });tenantIds.push(row.id);return row; }
  async function role(tenantId, code, permissions, dataScope = 'TENANT') {
    const row = await prisma.role.create({ data: { tenantId, code, name: code, dataScope } });
    await prisma.rolePermission.createMany({ data: permissions.map(permissionCode => ({ tenantId, roleId: row.id, permissionCode })) });return row;
  }
  async function user(tenantId, name, assignedRole) {
    const row = await prisma.user.create({ data: { tenantId, email: `${name}@learning-fixture.invalid`, displayName: name, passwordHash } });
    if (assignedRole) await prisma.userRole.create({ data: { tenantId, userId: row.id, roleId: assignedRole.id } });
    const token = await jwt.signAsync({ sub: row.id, tenantId });secrets.push(token);return { ...row, token };
  }
  const home = await tenant('home'), foreign = await tenant('foreign');
  const hq = await role(home.id, 'hq', codes), foreignHq = await role(foreign.id, 'hq', codes);
  const selfRole = await role(home.id, 'employee', ['learning.read','learning.update_self','notifications.read_self','training.read','training.enroll_self','training.feedback_self','performance.read_self','performance.self_assess','performance.respond_self','talent.read_self','certificates.read_self','certificates.request_self','report.submit'], 'SELF');
  const foreignSelf = await role(foreign.id, 'employee', ['learning.read','learning.update_self','notifications.read_self','training.read','training.enroll_self','training.feedback_self','performance.read_self','performance.self_assess','performance.respond_self','talent.read_self','certificates.read_self','certificates.request_self','report.submit'], 'SELF');
  const readRole = await role(home.id, 'read_only', ['learning.read'], 'SELF'), updateRole = await role(home.id, 'update_only', ['learning.update_self'], 'SELF');
  const admin = await user(home.id,'admin',hq), foreignAdmin = await user(foreign.id,'admin',foreignHq);
  const subject = await user(home.id,'subject',selfRole), peer = await user(home.id,'peer',selfRole), unlinked = await user(home.id,'unlinked',selfRole), pre = await user(home.id,'pre',selfRole);
  const reader = await user(home.id,'reader',readRole), updater = await user(home.id,'updater',updateRole), outsider = await user(foreign.id,'outsider',foreignSelf);
  async function structure(actor, code, legalEntityId) {
    const org = await api(actor.token,'/org-units','POST',{code,name:code,type:'COMPANY',legalEntityId});
    const position = await api(actor.token,'/positions','POST',{orgUnitId:org.id,code:`${code}-P`,title:'Learning employee',approvedHc:20,approvedFte:20,allowMultipleHolders:true});return {org,position};
  }
  const issuer = await prisma.organizationIdentity.create({ data: { tenantId: home.id, kind: 'LEGAL_ENTITY', code: 'CERT-ISSUER' } });
  await prisma.organizationIdentityVersion.create({ data: {
    tenantId: home.id, identityId: issuer.id, versionNo: 1, name: 'Certificate acceptance issuer',
    validFrom: new Date('2020-01-01'), reason: 'Acceptance fixture',
  } });
  const a = await structure(admin,'LEARN-A',issuer.id), b = await structure(admin,'LEARN-B'), other = await structure(foreignAdmin,'LEARN-F');
  async function employee(actor, structure, code, linked, arrive = true) {
    const row = await api(actor.token,'/employees','POST',{employeeNo:code,fullName:code,orgUnitId:structure.org.id,positionId:structure.position.id});
    if (arrive) await api(actor.token,`/employees/${row.id}/confirm-arrival`,'POST',undefined,200);
    if (linked) await prisma.employee.update({where:{id:row.id},data:{userId:linked.id}});return row;
  }
  const person = await employee(admin,a,'LEARN-E1',subject), colleague = await employee(admin,b,'LEARN-E2',peer), pending = await employee(admin,a,'LEARN-PRE',pre,false);
  const unbound = await employee(admin,a,'LEARN-UNBOUND'), updatePerson = await employee(admin,a,'LEARN-UPDATER',updater), foreignPerson = await employee(foreignAdmin,other,'LEARN-FOREIGN',outsider);
  const assign = (employeeId, title='Learning fixture', token=admin.token, extra={}) => api(token,'/learning-assignments','POST',{employeeId,title,...extra});
  const mine = token => api(token,'/learning-assignments/mine');
  const change = (token, row, status, expected=200) => api(token,`/learning-assignments/${row.id}`,'PATCH',{expectedVersion:row.version,status},expected);
  function whitelist(row) {
    assert.deepEqual(Object.keys(row).sort(),['id','title','summary','dueDate','estimatedMinutes','status','completedAt','assignedAt','version','employee'].sort());
    assert.deepEqual(Object.keys(row.employee).sort(),['id','employeeNo','fullName'].sort());
  }
  assert.equal((await mine(unlinked.token)).linked,false);assert.deepEqual((await mine(unlinked.token)).items,[]);
  await api(updater.token,'/learning-assignments/mine','GET',undefined,403);
  await api(reader.token,`/learning-assignments/${randomUUID()}`,'PATCH',{expectedVersion:1,status:'IN_PROGRESS'},403);
  const first = await assign(person.id,'  Start and complete  ',admin.token,{summary:null,dueDate:'2028-02-29',estimatedMinutes:30});whitelist(first);
  assert.equal(first.title,'Start and complete');assert.equal(first.dueDate,'2028-02-29');assert.equal(first.status,'ASSIGNED');assert.equal(first.version,1);assert.ok(first.assignedAt);assert.equal(first.completedAt,null);
  assert.equal(await prisma.notification.count({where:{tenantId:home.id,recipientUserId:subject.id,eventType:'LEARNING_ASSIGNED',businessId:first.id}}),1);
  const own = await mine(subject.token);assert.equal(own.linked,true);assert.ok(own.items.some(row=>row.id===first.id));own.items.forEach(whitelist);
  assert.equal((await mine(peer.token)).items.some(row=>row.id===first.id),false);
  await api(peer.token,`/learning-assignments/${first.id}`,'PATCH',{expectedVersion:1,status:'IN_PROGRESS'},404);
  await api(outsider.token,`/learning-assignments/${first.id}`,'PATCH',{expectedVersion:1,status:'IN_PROGRESS'},404);
  await api(pre.token,`/learning-assignments/${first.id}`,'PATCH',{expectedVersion:1,status:'IN_PROGRESS'},403);
  await api(unlinked.token,`/learning-assignments/${first.id}`,'PATCH',{expectedVersion:1,status:'IN_PROGRESS'},403);
  await api(admin.token,'/learning-assignments','POST',{employeeId:pending.id,title:'Prehire target'},404);
  await api(admin.token,'/learning-assignments','POST',{employeeId:foreignPerson.id,title:'Foreign target'},404);
  milestone('分配真实落库、姓名工号白名单、本人查询及跨员工跨租户拒绝');

  await change(subject.token,first,'COMPLETED',409);
  const started = await change(subject.token,first,'IN_PROGRESS');assert.equal(started.version,2);
  const auditBeforeNoop = await prisma.auditLog.count({where:{tenantId:home.id,resourceId:first.id}});
  const noopStart = await change(subject.token,started,'IN_PROGRESS');assert.equal(noopStart.version,2);assert.equal(await prisma.auditLog.count({where:{tenantId:home.id,resourceId:first.id}}),auditBeforeNoop);
  const completed = await change(subject.token,started,'COMPLETED');assert.equal(completed.version,3);assert.ok(completed.completedAt);
  const noopDone = await change(subject.token,completed,'COMPLETED');assert.equal(noopDone.version,3);assert.equal(noopDone.completedAt,completed.completedAt);
  await change(subject.token,started,'COMPLETED',409);await change(subject.token,completed,'IN_PROGRESS',409);
  await api(admin.token,`/learning-assignments/${completed.id}/cancel`,'POST',{expectedVersion:completed.version},409);
  assert.equal(await prisma.notification.count({where:{tenantId:home.id,recipientUserId:admin.id,eventType:'LEARNING_COMPLETED',businessId:first.id}}),1);
  // Historical unknown timestamps remain unknown even when a completed record is retried.
  const legacy = await prisma.learningAssignment.create({data:{tenantId:home.id,employeeId:person.id,assignedByUserId:admin.id,title:'Legacy completed fixture',status:'COMPLETED'}});
  const legacyResponse = await api(subject.token,`/learning-assignments/${legacy.id}`,'PATCH',{expectedVersion:1,status:'COMPLETED'});assert.equal(legacyResponse.assignedAt,null);assert.equal(legacyResponse.completedAt,null);
  milestone('顺序开始完成、版本失效拒绝、同状态不改时间不发重复通知及旧未知保留');

  const race = await assign(person.id,'Concurrent start');
  const statuses = await Promise.all([1,2].map(async()=>{
    const response = await fetch(`${apiUrl.href}/learning-assignments/${race.id}`,{method:'PATCH',headers:{Authorization:`Bearer ${subject.token}`,'Content-Type':'application/json'},body:JSON.stringify({expectedVersion:1,status:'IN_PROGRESS'}),signal:AbortSignal.timeout(30000)});
    assert.ok([200,409].includes(response.status),`Concurrent start HTTP ${response.status}`);return response.status;
  }));assert.equal(statuses.filter(status=>status===200).length,1);assert.equal((await prisma.learningAssignment.findUnique({where:{id:race.id}})).version,2);
  const cancellable = await assign(person.id,'Cancel fixture');const cancelled = await api(admin.token,`/learning-assignments/${cancellable.id}/cancel`,'POST',{expectedVersion:1},200);assert.equal(cancelled.status,'CANCELLED');assert.equal(cancelled.version,2);
  await api(admin.token,`/learning-assignments/${cancellable.id}/cancel`,'POST',{expectedVersion:2},409);await change(subject.token,cancelled,'IN_PROGRESS',409);
  assert.equal(await prisma.notification.count({where:{tenantId:home.id,recipientUserId:subject.id,eventType:'LEARNING_CANCELLED',businessId:cancellable.id}}),1);
  milestone('并发CAS只一笔成功、未完成可取消及终态不可退回');

  await assign(colleague.id,'Other department assignment');
  const wide = await role(home.id,'read_wide',['learning.read']), narrow = await role(home.id,'assign_a',['learning.assign'],'SELECTED_ORGS');
  await prisma.roleOrgScope.create({data:{tenantId:home.id,roleId:narrow.id,orgUnitId:a.org.id}});
  const manager = await user(home.id,'manager',wide);await prisma.userRole.create({data:{tenantId:home.id,userId:manager.id,roleId:narrow.id}});
  assert.deepEqual(await api(manager.token,'/learning-assignments/eligible-employees?search=%20%20'),[]);
  const lookup = await api(manager.token,'/learning-assignments/eligible-employees?search=LEARN-');assert.ok(lookup.length);assert.ok(lookup.length<=20);assert.ok(lookup.every(row=>row.id!==colleague.id));lookup.forEach(row=>assert.deepEqual(Object.keys(row).sort(),['id','employeeNo','fullName'].sort()));
  await api(manager.token,'/learning-assignments','POST',{employeeId:colleague.id,title:'Borrowed scope attempt'},404);
  const outside = (await api(manager.token,`/learning-assignments?employeeId=${colleague.id}`)).items[0];assert.ok(outside);
  await api(manager.token,`/learning-assignments/${outside.id}/cancel`,'POST',{expectedVersion:outside.version},404);
  const same = await assign(person.id,'Narrow scope assignment',manager.token);await api(manager.token,`/learning-assignments/${same.id}/cancel`,'POST',{expectedVersion:1},200);
  const noAccount = await assign(unbound.id,'Unbound account fixture');assert.equal(await prisma.notification.count({where:{tenantId:home.id,businessId:noAccount.id}}),0);
  await prisma.employee.update({where:{id:unbound.id},data:{userId:unlinked.id}});assert.ok((await mine(unlinked.token)).items.some(row=>row.id===noAccount.id));
  const updateOnly = await assign(updatePerson.id,'Update-only permission fixture');await change(updater.token,updateOnly,'IN_PROGRESS');await api(updater.token,'/learning-assignments/mine','GET',undefined,403);
  const inactiveAssigner = await assign(person.id,'Inactive assigner fixture',manager.token);const inProgress = await change(subject.token,inactiveAssigner,'IN_PROGRESS');
  await prisma.user.update({where:{id:manager.id},data:{status:'DISABLED'}});await change(subject.token,inProgress,'COMPLETED');assert.equal(await prisma.notification.count({where:{tenantId:home.id,recipientUserId:manager.id,eventType:'LEARNING_COMPLETED',businessId:inactiveAssigner.id}}),0);
  milestone('专用分配范围不借宽read、未绑定目标后续可读、仅update不获列表及无效分配人不收通知');

  for (const route of ['/learning-assignments?page=0','/learning-assignments?pageSize=101','/learning-assignments?status=INVALID','/learning-assignments?employeeId=bad','/learning-assignments/eligible-employees?search='+ 'x'.repeat(101)]) await api(admin.token,route,'GET',undefined,400);
  const beforeBad = await prisma.learningAssignment.count({where:{tenantId:home.id}});
  for (const extra of [{title:'  '},{dueDate:'2027-02-29'},{estimatedMinutes:0},{estimatedMinutes:100001},{summary:'x'.repeat(2001)},{assignedByUserId:peer.id},{status:'COMPLETED'}]) await api(admin.token,'/learning-assignments','POST',{employeeId:person.id,title:'Invalid payload',...extra},400);
  assert.equal(await prisma.learningAssignment.count({where:{tenantId:home.id}}),beforeBad);
  const page1 = await api(admin.token,'/learning-assignments?pageSize=1'), page2 = await api(admin.token,'/learning-assignments?pageSize=1&page=2');assert.equal(page1.items.length,1);assert.equal(page2.items.length,1);assert.notEqual(page1.items[0].id,page2.items[0].id);assert.equal(page1.total,page2.total);
  const foreignAssignment = await assign(foreignPerson.id,'Foreign learning',foreignAdmin.token);await api(admin.token,`/learning-assignments/${foreignAssignment.id}/cancel`,'POST',{expectedVersion:1},404);
  milestone('分页状态过滤、完整输入校验与跨租户取消隔离');
  const course = await api(admin.token, '/training/courses', 'POST', { title: 'Training acceptance' });
  await api(admin.token, `/training/courses/${course.id}`, 'PATCH', { expectedVersion: course.version, status: 'PUBLISHED' });
  const session = await api(admin.token, `/training/courses/${course.id}/sessions`, 'POST', {
    startsAt: new Date(Date.now() + 3600000).toISOString(),
    endsAt: new Date(Date.now() + 7200000).toISOString(),
    capacity: 1,
  });
  const sessionPath = `/training/sessions/${session.id}`;
  await api(outsider.token, `${sessionPath}/enroll`, 'POST', undefined, 404);
  const enrollment = await api(subject.token, `${sessionPath}/enroll`, 'POST');
  await api(peer.token, `${sessionPath}/enroll`, 'POST', undefined, 409);
  const attendancePath = `/training/participations/${enrollment.id}/attendance`;
  const attendance = { expectedVersion: enrollment.version, status: 'ATTENDED' };
  await api(admin.token, attendancePath, 'POST', attendance, 409);
  await api(admin.token, sessionPath, 'PATCH', { expectedVersion: session.version, status: 'COMPLETED' }, 409);
  // Advance the fixture's scheduled times without waiting for the real clock.
  await prisma.trainingSession.update({ where: { id: session.id, tenantId: home.id }, data: {
    startsAt: new Date(Date.now() - 7200000), endsAt: new Date(Date.now() - 3600000),
  } });
  await api(admin.token, sessionPath, 'PATCH', { expectedVersion: session.version, status: 'COMPLETED' });
  await api(admin.token, attendancePath, 'POST', attendance, 200);
  await api(admin.token, attendancePath, 'POST', attendance, 409);
  await api(peer.token, `${sessionPath}/feedback`, 'POST', { rating: 5 }, 409);
  const feedback = await api(subject.token, `${sessionPath}/feedback`, 'POST', { rating: 5 });
  assert.equal(feedback.rating, 5);
  await api(subject.token, `${sessionPath}/feedback`, 'POST', { rating: 5 }, 409);
  milestone('培训开班、名额限制、跨租户拒绝、完课签到与反馈');

  await prisma.employee.update({ where: { id: person.id, tenantId: home.id }, data: { supervisorUserId: admin.id } });
  const cycle = await api(admin.token, '/performance/cycles', 'POST', {
    name: 'Performance acceptance',
    startsAt: new Date(Date.now() - 86400000).toISOString(),
    endsAt: new Date(Date.now() + 86400000).toISOString(),
  });
  await api(admin.token, `/performance/cycles/${cycle.id}`, 'PATCH', { expectedVersion: cycle.version, status: 'OPEN' });
  const review = await api(admin.token, '/performance/reviews', 'POST', { cycleId: cycle.id, employeeId: person.id });
  const reviewPath = `/performance/reviews/${review.id}`;
  await api(peer.token, reviewPath, 'GET', undefined, 404);
  await api(outsider.token, reviewPath, 'GET', undefined, 404);
  const goal = await api(admin.token, `${reviewPath}/goals`, 'POST', { title: 'Quality', target: 'Complete the review', weight: 100 });
  const goalPath = `/performance/goals/${goal.id}`;
  const selfResult = await api(subject.token, `${goalPath}/self-result`, 'PATCH', { expectedVersion: goal.version, result: 'Complete' });
  const self = await api(subject.token, `${reviewPath}/self-submit`, 'POST', { expectedVersion: review.version, summary: 'Self assessment' });
  await api(subject.token, `${reviewPath}/self-submit`, 'POST', { expectedVersion: review.version, summary: 'Stale review' }, 409);
  await api(admin.token, `${goalPath}/manager-result`, 'PATCH', { expectedVersion: selfResult.version, result: 'Verified' });
  const evaluated = await api(admin.token, `${reviewPath}/manager-submit`, 'POST', { expectedVersion: self.version, summary: 'Manager assessment', score: 4 });
  const appealed = await api(subject.token, `${reviewPath}/respond`, 'POST', { expectedVersion: evaluated.version, status: 'APPEALED', note: 'Please reconsider the score' });
  await api(admin.token, `${reviewPath}/resolve-appeal`, 'POST', { expectedVersion: appealed.version, outcome: 'REVISED', note: 'Evidence reviewed', summary: 'Revised assessment', score: 4.5 });
  const resolved = await api(subject.token, reviewPath);
  assert.equal(resolved.appealOutcome, 'REVISED');
  assert.equal(Number(resolved.managerScore), 4.5);
  assert.ok((await api(subject.token, `${reviewPath}/history`)).length >= 4);
  milestone('绩效周期、本人自评、主管评审、申诉修订与历史访问隔离');

  const plan = await api(subject.token, '/talent/plans', 'POST', { title: 'Development acceptance' });
  const planPath = `/talent/plans/${plan.id}`;
  await api(peer.token, planPath, 'GET', undefined, 403);
  await api(foreignAdmin.token, planPath, 'GET', undefined, 404);
  const developmentGoal = await api(subject.token, `${planPath}/goals`, 'POST', { title: 'Build skills', description: 'Complete mentoring' });
  const action = await api(subject.token, `/talent/goals/${developmentGoal.id}/actions`, 'POST', { type: 'MENTORING', title: 'Mentoring', details: 'Attend one session' });
  const completePath = `/talent/actions/${action.id}/complete`;
  assert.equal((await api(subject.token, completePath, 'POST', { expectedVersion: action.version })).status, 'COMPLETED');
  await api(subject.token, completePath, 'POST', { expectedVersion: action.version }, 409);

  const nomination = await api(admin.token, '/talent/nominations', 'POST', { employeeId: person.id, targetPositionId: b.position.id, rationale: 'Ready for the next role' });
  const nominationPath = `/talent/nominations/${nomination.id}`;
  const decision = { expectedVersion: nomination.version, status: 'ACCEPTED', note: 'Evidence reviewed' };
  await api(subject.token, `${nominationPath}/review`, 'POST', decision, 403);
  await api(foreignAdmin.token, `${nominationPath}/review`, 'POST', decision, 404);
  assert.equal((await api(admin.token, `${nominationPath}/review`, 'POST', decision)).status, 'ACCEPTED');
  await api(admin.token, `${nominationPath}/review`, 'POST', decision, 409);
  const nominationHistory = await api(admin.token, `${nominationPath}/history`);
  assert.equal(nominationHistory.length, 2);
  assert.equal(nominationHistory[1].eventType, 'ACCEPTED');
  milestone('发展计划本人隔离、行动完成及人才提名审核与历史');

  const certificate = await api(subject.token, '/certificate-requests', 'POST', { type: 'EMPLOYMENT' });
  const rejection = `/certificate-requests/${certificate.id}/reject`;
  assert.equal(certificate.status, 'PENDING');
  await api(peer.token, rejection, 'POST', { expectedVersion: certificate.version }, 403);
  await api(foreignAdmin.token, rejection, 'POST', { expectedVersion: certificate.version }, 404);
  await api(admin.token, rejection, 'POST', { expectedVersion: certificate.version + 1 }, 409);
  const rejected = await api(admin.token, rejection, 'POST', { expectedVersion: certificate.version, note: 'Fixture rejection' }, 200);
  assert.equal(rejected.status, 'REJECTED');
  await api(admin.token, rejection, 'POST', { expectedVersion: certificate.version }, 409);
  const myCertificates = await api(subject.token, '/certificate-requests/mine');
  assert.equal(myCertificates.items.find(row => row.id === certificate.id)?.status, 'REJECTED');
  assert.ok(!(await api(peer.token, '/certificate-requests/mine')).items.some(row => row.id === certificate.id));
  milestone('在职证明申请、权限与版本拦截、拒绝后本人可见');
  const approvedRequest = await api(subject.token, '/certificate-requests', 'POST', { type: 'EMPLOYMENT' });
  const issuePath = `/certificate-requests/${approvedRequest.id}/issue`;
  const issueInput = { expectedVersion: approvedRequest.version };
  const issue = await api(admin.token, issuePath, 'POST', issueInput, 200);
  await api(admin.token, issuePath, 'POST', issueInput, 409);
  const downloadPath = `/me/certificates/${issue.id}/download`;
  await api(peer.token, downloadPath, 'GET', undefined, 404);
  await api(outsider.token, downloadPath, 'GET', undefined, 404);
  const issued = await api(subject.token, downloadPath);
  assert.deepEqual(issued.snapshot, issue.snapshot);
  assert.equal(issued.snapshot.issuerCode, 'CERT-ISSUER');
  assert.equal(issued.snapshot.employeeNo, person.employeeNo);
  milestone('在职证明签发、有效法人快照及本人下载');
  const payroll = { period: '2026-11', currency: 'BRL', rows: [
    { employeeNo: person.employeeNo, netAmount: '1234.56', lines: [{ itemName: 'Fixture wages', amount: '1500.00' }] },
  ] };
  const { batch } = await api(admin.token, '/payroll-batches/import', 'POST', payroll);
  const payrollBatchPath = `/payroll-batches/${batch.id}`;
  const { payslips: [slip] } = await api(admin.token, payrollBatchPath);
  const payrollCertificate = { type: 'PAYROLL', sourcePayslipId: slip.id };
  await api(subject.token, '/certificate-requests', 'POST', payrollCertificate, 404);
  await api(admin.token, `${payrollBatchPath}/publish`, 'POST', { expectedVersion: batch.version }, 200);
  await api(peer.token, '/certificate-requests', 'POST', payrollCertificate, 404);
  const payrollRequest = await api(subject.token, '/certificate-requests', 'POST', payrollCertificate);
  const payrollIssue = await api(admin.token, `/certificate-requests/${payrollRequest.id}/issue`, 'POST', { expectedVersion: payrollRequest.version }, 200);
  const payrollDownload = `/me/certificates/${payrollIssue.id}/download`;
  await api(peer.token, payrollDownload, 'GET', undefined, 404);
  const { snapshot } = await api(subject.token, payrollDownload);
  assert.deepEqual(snapshot, payrollIssue.snapshot);
  assert.equal(snapshot.issuerCode, 'CERT-ISSUER');
  assert.equal(snapshot.payslipId, slip.id);
  assert.equal(snapshot.period, payroll.period);
  assert.equal(snapshot.currency, 'BRL');
  assert.equal(snapshot.netAmount, '1234.56');
  milestone('工资证明仅接受已发布的本人工资单并保留期间与净额');

  const anonymous = await api(subject.token, '/confidential-reports', 'POST', {
    category: 'WORKPLACE', subject: 'Anonymous acceptance report',
    details: 'Synthetic confidential case details', named: false,
  });
  const reportPath = `/confidential-reports/${anonymous.id}`;
  await api(peer.token, reportPath, 'GET', undefined, 403);
  await api(foreignAdmin.token, reportPath, 'GET', undefined, 404);
  const report = await api(admin.token, reportPath);
  assert.equal(report.status, 'SUBMITTED');
  assert.equal(await api(admin.token, `${reportPath}/identity`), null);
  assert.equal(await prisma.confidentialReportIdentity.count({ where: { tenantId: home.id, reportId: anonymous.id } }), 0);
  const statusPath = `${reportPath}/status`;
  await api(admin.token, statusPath, 'POST', { expectedVersion: report.version, status: 'CLOSED', note: 'Skipping steps' }, 409);
  const triaged = await api(admin.token, statusPath, 'POST', { expectedVersion: report.version, status: 'TRIAGED', note: 'Triage completed' });
  assert.equal(triaged.status, 'TRIAGED');
  const events = await api(admin.token, `${reportPath}/history`);
  assert.deepEqual(events.filter(event => event.eventType !== 'ACCESSED').map(event => event.eventType).sort(), ['SUBMITTED', 'TRIAGED']);
  assert.equal(events.filter(event => event.eventType === 'ACCESSED' && event.actorUserId === admin.id).length, 3);
  assert.equal(events.find(event => event.eventType === 'SUBMITTED').actorUserId, null);
  assert.ok(events.every(event => event.actorUserId !== subject.id));
  milestone('匿名举报身份不落库、处理权限、跨租户隔离及状态校验');
  const named = await api(subject.token, '/confidential-reports', 'POST', {
    category: 'WORKPLACE', subject: 'Named acceptance report',
    details: 'Private details for the case handler', named: true,
  });
  const handlerRole = await role(home.id, 'report_handler', ['report.handle']);
  const handler = await user(home.id, 'report-handler', handlerRole);
  const namedPath = `/confidential-reports/${named.id}`;
  let namedCase = await api(handler.token, namedPath);
  assert.ok(!Object.hasOwn(namedCase, 'identity'));
  await api(handler.token, `${namedPath}/identity`, 'GET', undefined, 403);
  assert.equal((await api(admin.token, `${namedPath}/identity`)).submitter.id, subject.id);
  const feedbackText = 'The case has been reviewed';
  for (const [status, note] of [
    ['TRIAGED', 'Triage completed'], ['INVESTIGATING', 'Investigation opened'],
    ['FEEDBACK_SENT', feedbackText], ['CLOSED', 'Case closed'],
  ]) {
    namedCase = await api(handler.token, `${namedPath}/status`, 'POST', { expectedVersion: namedCase.version, status, note });
    assert.equal(namedCase.status, status);
  }
  const selfReport = (await api(subject.token, '/confidential-reports/mine')).find(row => row.id === named.id);
  assert.equal(selfReport.submitterFeedback, feedbackText);
  assert.equal(selfReport.status, 'CLOSED');
  assert.ok(!Object.hasOwn(selfReport, 'details'));
  assert.ok(!(await api(peer.token, '/confidential-reports/mine')).some(row => row.id === named.id));
  milestone('实名举报身份独立授权、调查结案及反馈仅本人可见');







}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('学习计划隔离租户清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Learning acceptance failed: ${safe(failure.stack || failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
