/* Isolated, opt-in local learning HTTP acceptance; only fixture tenants are changed. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(directory => existsSync(path.join(directory, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'profile-loader.cjs'));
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
  const codes = (await prisma.permission.findMany({ select: { code: true } })).map(row => row.code);
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '30m' } });
  const salt = randomBytes(16).toString('hex'), passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  async function tenant(label) { const row = await prisma.tenant.create({ data: { slug: `profile-${stamp}-${label}`, name: 'Profile acceptance fixture' } });tenantIds.push(row.id);return row; }
  async function role(tenantId, code, permissions, dataScope = 'TENANT') {
    const row = await prisma.role.create({ data: { tenantId, code, name: code, dataScope } });
    await prisma.rolePermission.createMany({ data: permissions.map(permissionCode => ({ tenantId, roleId: row.id, permissionCode })) });return row;
  }
  async function user(tenantId, name, assignedRole) {
    const row = await prisma.user.create({ data: { tenantId, email: `${name}@profile-fixture.invalid`, displayName: name, passwordHash } });
    if (assignedRole) await prisma.userRole.create({ data: { tenantId, userId: row.id, roleId: assignedRole.id } });
    const token = await jwt.signAsync({ sub: row.id, tenantId });secrets.push(token);return { ...row, token };
  }
  const home=await tenant('home'),other=await tenant('foreign');
  const hq=await role(home.id,'hq',codes),foreignRole=await role(other.id,'hq',codes);
  const admin=await user(home.id,'admin',hq),foreign=await user(other.id,'foreign',foreignRole),self=await user(home.id,'self'),unlinked=await user(home.id,'unlinked');
  const org=await api(admin.token,'/org-units','POST',{code:'SELF',name:'Self organization',type:'COMPANY'});
  const position=await api(admin.token,'/positions','POST',{orgUnitId:org.id,code:'SELF-P',title:'Self position',approvedHc:10,approvedFte:10,allowMultipleHolders:true});
  const employee=await api(admin.token,'/employees','POST',{employeeNo:'SELF-1',fullName:'Self employee',email:'self@profile-fixture.invalid',phone:'+15551234567',orgUnitId:org.id,positionId:position.id});
  await prisma.employee.update({where:{id:employee.id},data:{userId:self.id}});
  const info=await api(self.token,'/me/profile');assert.equal(info.linked,true);assert.equal(info.profile.employeeNo,'SELF-1');assert.equal(info.profile.position.id,position.id);
  assert.deepEqual(Object.keys(info.profile).sort(),['id','employeeNo','fullName','email','phone','hireDate','status','profileVersion','organization','position'].sort());
  const download=await fetch(apiUrl.href+'/me/profile/download',{headers:{Authorization:`Bearer ${self.token}`}});assert.equal(download.status,200);assert.match(download.headers.get('content-disposition'),/attachment.*my-profile.json/);assert.equal((await download.json()).profile.id,employee.id);
  assert.equal((await api(unlinked.token,'/me/profile')).linked,false);await api(unlinked.token,'/me/profile/download','GET',undefined,409);
  await api(self.token,`/employees/${employee.id}`,'GET',undefined,403);await api(foreign.token,`/employees/${employee.id}`,'GET',undefined,404);
  const logs=await prisma.auditLog.findMany({where:{tenantId:home.id,action:'employee.profile.export'}});assert.equal(logs.length,1);assert.deepEqual(JSON.parse(logs[0].summary),{profileVersion:1});
  milestone('本人资料及JSON下载显式白名单、无目录权限可用、未绑定空态与租户隔离');
  const detail=await api(admin.token,`/employees/${employee.id}`);assert.equal(detail.canEditProfile,true);assert.equal(detail.profileVersion,1);
  const ack=await api(admin.token,`/employees/${employee.id}/profile`,'PATCH',{expectedVersion:1,reason:'Correct spelling',fullName:'New name'});assert.deepEqual(ack,{id:employee.id,profileVersion:2});
  await api(admin.token,`/employees/${employee.id}/profile`,'PATCH',{expectedVersion:1,reason:'Stale',fullName:'Stale'},409);
  await api(admin.token,`/employees/${employee.id}/profile`,'PATCH',{expectedVersion:2,reason:'No fields'},400);
  await api(admin.token,`/employees/${employee.id}/profile`,'PATCH',{expectedVersion:2,reason:'Immutable',employeeNo:'CHANGED'},400);
  await api(admin.token,`/employees/${employee.id}/profile`,'PATCH',{expectedVersion:2,reason:'Explicit clear',phone:null});assert.equal((await api(self.token,'/me/profile')).profile.phone,null);
  await api(foreign.token,`/employees/${employee.id}/profile`,'PATCH',{expectedVersion:3,reason:'Foreign',fullName:'Foreign'},404);
  milestone('档案显式字段变更、乐观锁、工号不可修改、清空及跨租户写隔离');
  const metadata=await api(admin.token,'/employees/form-metadata');assert.equal(metadata.canCreate,true);
  assert.equal((await api(unlinked.token,'/employees/form-metadata')).canCreate,false);await api(unlinked.token,'/employees/form-options','GET',undefined,403);
  const createOnly=await role(home.id,'create_only',['employees.create']),creator=await user(home.id,'creator',createOnly);
  const options=await api(creator.token,'/employees/form-options');assert.ok(options.orgUnits.some(row=>row.id===org.id));assert.ok(options.positions.some(row=>row.id===position.id));
  await api(creator.token,'/employees','GET',undefined,403);await api(creator.token,'/org-units','GET',undefined,403);
  await api(creator.token,'/employees/form-options?asOf=not-a-date','GET',undefined,400);
  milestone('建档专用同来源权限、有效组织岗位选项及非法时点校验');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('个人资料隔离租户清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Profile acceptance failed: ${safe(failure.stack || failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
