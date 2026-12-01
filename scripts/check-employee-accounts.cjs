/* Isolated, opt-in local employee account/session HTTP acceptance; only fixture tenants are changed. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(directory => existsSync(path.join(directory, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Local Prisma runtime is required');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'employee-account-loader.cjs'));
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
  const appRequire = createRequire(path.join(root,'apps/api/dist/accounts-http-loader.cjs'));appRequire('reflect-metadata');
  const { AuthService } = appRequire('./auth/auth.service.js');
  const { JwtService } = runtimeRequire('@nestjs/jwt');
  const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '15m' } });
  const auth = new AuthService(prisma,jwt);
  const salt = randomBytes(16).toString('hex'), passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
  const allCodes=(await prisma.permission.findMany({select:{code:true}})).map(row=>row.code);
  async function tenant(label){const row=await prisma.tenant.create({data:{slug:`accounts-${stamp}-${label}`,name:'Employee accounts acceptance fixture'}});tenantIds.push(row.id);return row;}
  async function role(tenantId,code,permissions,scope='TENANT'){
    const row=await prisma.role.create({data:{tenantId,code,name:code,dataScope:scope}});await prisma.rolePermission.createMany({data:permissions.map(permissionCode=>({tenantId,roleId:row.id,permissionCode}))});return row;
  }
  async function user(tenantId,name,assignedRole){
    const row=await prisma.user.create({data:{tenantId,email:`${name}@accounts-fixture.invalid`,displayName:name,passwordHash}});
    if(assignedRole)await prisma.userRole.create({data:{tenantId,userId:row.id,roleId:assignedRole.id}});
    const token=await jwt.signAsync({sub:row.id,tenantId});secrets.push(token);return{...row,token};
  }
  // Deliberate fixture seam: exercise the real password/login service for isolated tenants.
  // Public /auth/login still resolves only the configured deployment tenant and is not relaxed.
  async function login(tenant,account,credential){const result=await auth.login(tenant.slug,account,credential);secrets.push(result.accessToken);return result;}
  const secret=()=>{const value=`  ${randomBytes(24).toString('base64url')}  `;secrets.push(value);return value;};
  const home=await tenant('home'),foreign=await tenant('foreign'),hq=await role(home.id,'hq',allCodes),foreignHq=await role(foreign.id,'hq',allCodes);
  const admin=await user(home.id,'admin',hq),foreignAdmin=await user(foreign.id,'admin',foreignHq);
  async function structure(actor,code){const org=await api(actor.token,'/org-units','POST',{code,name:code,type:'COMPANY'});const position=await api(actor.token,'/positions','POST',{orgUnitId:org.id,code:`${code}-P`,title:'Account employee',approvedHc:20,approvedFte:20,allowMultipleHolders:true});return{org,position};}
  const a=await structure(admin,'ACC-A'),b=await structure(admin,'ACC-B'),f=await structure(foreignAdmin,'ACC-F');
  async function employee(actor,structure,employeeNo,arrive=true){const row=await api(actor.token,'/employees','POST',{employeeNo,fullName:employeeNo,orgUnitId:structure.org.id,positionId:structure.position.id});if(arrive)await api(actor.token,`/employees/${row.id}/confirm-arrival`,'POST',undefined,200);return row;}
  const person=await employee(admin,a,'ACC-NEW'),linked=await employee(admin,a,'ACC-LINK'),outside=await employee(admin,b,'ACC-OUT'),racePerson=await employee(admin,a,'ACC-RACE'),foreignPerson=await employee(foreignAdmin,f,'ACC-FOREIGN');
  const accountPath=id=>`/employees/${id}/account`;
  function whitelist(account){assert.deepEqual(Object.keys(account).sort(),['id','displayName','email','status','sessionVersion','mustChangePassword'].sort());assert.ok(!('passwordHash'in account));}
  const initial=await api(admin.token,accountPath(person.id));assert.deepEqual(initial,{linked:false,account:null});
  const provision=await api(admin.token,accountPath(person.id),'POST',{email:'NEW-EMPLOYEE@ACCOUNTS-FIXTURE.INVALID'});secrets.push(provision.temporaryPassword);whitelist(provision.account);assert.ok(provision.temporaryPassword.length>=24);assert.equal(provision.account.mustChangePassword,true);assert.equal(provision.account.sessionVersion,1);assert.equal(await prisma.userRole.count({where:{tenantId:home.id,userId:provision.account.id}}),0);
  const metadata=await api(admin.token,accountPath(person.id));assert.equal(metadata.linked,true);assert.deepEqual(metadata.account,provision.account);assert.equal('temporaryPassword'in metadata,false);
  const temporary=await login(home,'ACC-NEW',provision.temporaryPassword);assert.equal(temporary.passwordChangeRequired,true);
  for(const route of ['/me','/me/profile','/notifications','/me/employment'])await api(temporary.accessToken,route,'GET',undefined,401);
  await api(temporary.accessToken,'/auth/password','POST',{currentPassword:'incorrect',newPassword:'replacement-password-123'},400);
  await api(temporary.accessToken,'/auth/password','POST',{currentPassword:provision.temporaryPassword,newPassword:'short'},400);
  await api(temporary.accessToken,'/auth/password','POST',{currentPassword:provision.temporaryPassword,newPassword:provision.temporaryPassword},400);
  const newPassword=secret();assert.deepEqual(await api(temporary.accessToken,'/auth/password','POST',{currentPassword:provision.temporaryPassword,newPassword},200),{changed:true,reauthenticate:true});
  await api(temporary.accessToken,'/auth/password','POST',{currentPassword:newPassword,newPassword:secret()},401);
  await assert.rejects(login(home,'ACC-NEW',provision.temporaryPassword),e=>e.getStatus?.()===401);await assert.rejects(login(home,'ACC-NEW',newPassword.trim()),e=>e.getStatus?.()===401);
  let normal=await login(home,'ACC-NEW',newPassword);assert.equal(normal.passwordChangeRequired,false);assert.equal((await api(normal.accessToken,'/me')).user.employeeId,person.id);
  assert.equal((await prisma.user.findUnique({where:{id:provision.account.id}})).sessionVersion,2);
  milestone('真实开通随机临时密码、无直接角色、受限token仅能改密、工号登录及密码空格保留');

  const existingRole=await role(home.id,'existing_reader',['employees.read'],'SELF'),existing=await user(home.id,'existing',existingRole),candidate2=await user(home.id,'candidate2'),foreignUser=await user(foreign.id,'foreign-existing');
  await api(existing.token,'/me');const oldExplicit=(await login(home,existing.email,password)).accessToken;
  const eligible=await api(admin.token,`/employee-accounts/eligible?employeeId=${linked.id}&search=existing`);assert.ok(eligible.some(row=>row.id===existing.id));eligible.forEach(whitelist);
  assert.deepEqual(await api(admin.token,`/employee-accounts/eligible?employeeId=${linked.id}&search=%20`),[]);
  const binding=await api(admin.token,`${accountPath(linked.id)}/link`,'POST',{userId:existing.id,expectedSessionVersion:1},200);assert.equal(binding.account.sessionVersion,2);assert.equal(binding.account.mustChangePassword,false);
  await api(existing.token,'/me','GET',undefined,401);await api(oldExplicit,'/me','GET',undefined,401);
  const bound=await login(home,'ACC-LINK',password);assert.equal(bound.passwordChangeRequired,false);assert.equal((await api(bound.accessToken,'/me')).user.employeeId,linked.id);assert.equal(await prisma.userRole.count({where:{tenantId:home.id,userId:existing.id}}),1);
  await api(admin.token,`${accountPath(linked.id)}/link`,'POST',{userId:candidate2.id,expectedSessionVersion:1},409);
  await api(admin.token,`${accountPath(outside.id)}/link`,'POST',{userId:existing.id,expectedSessionVersion:2},404);
  await api(admin.token,`${accountPath(outside.id)}/link`,'POST',{userId:foreignUser.id,expectedSessionVersion:1},404);
  const security=await role(home.id,'security',['rbac.users.assign_roles']),updateA=await role(home.id,'update_a',['employees.update'],'SELECTED_ORGS');await prisma.roleOrgScope.create({data:{tenantId:home.id,roleId:updateA.id,orgUnitId:a.org.id}});
  const scoped=await user(home.id,'scoped',security);await prisma.userRole.create({data:{tenantId:home.id,userId:scoped.id,roleId:updateA.id}});
  await api(scoped.token,accountPath(outside.id),'GET',undefined,404);await api(scoped.token,accountPath(outside.id),'POST',{email:'outside-denied@fixture.invalid'},404);await api(scoped.token,`/employee-accounts/eligible?employeeId=${outside.id}&search=`,'GET',undefined,404);
  await api(admin.token,accountPath(foreignPerson.id),'GET',undefined,404);await api(foreignAdmin.token,accountPath(person.id),'GET',undefined,404);
  milestone('绑定保留既有角色和密码但废除旧会话、候选账号专用范围与跨租户拒绝');

  const adminEmployee=await employee(admin,a,'ACC-ADMIN');
  await prisma.employee.update({where:{id:adminEmployee.id},data:{userId:admin.id}});
  await api(admin.token,`${accountPath(adminEmployee.id)}/reset-password`,'POST',{expectedSessionVersion:1,reason:'Self reset must use current password'},400);
  const unchangedAdmin=await prisma.user.findUnique({where:{id:admin.id}});assert.equal(unchangedAdmin.sessionVersion,1);assert.equal(unchangedAdmin.mustChangePassword,false);await api(admin.token,'/me');
  const beforeReset=await api(admin.token,accountPath(person.id));const reset=await api(admin.token,`${accountPath(person.id)}/reset-password`,'POST',{expectedSessionVersion:beforeReset.account.sessionVersion,reason:'Isolated credential recovery'},200);secrets.push(reset.temporaryPassword);assert.equal(reset.account.sessionVersion,3);assert.equal(reset.account.mustChangePassword,true);assert.notEqual(reset.temporaryPassword,provision.temporaryPassword);
  await api(normal.accessToken,'/me','GET',undefined,401);await api(admin.token,`${accountPath(person.id)}/reset-password`,'POST',{expectedSessionVersion:2,reason:'Stale reset'},409);await assert.rejects(login(home,'ACC-NEW',newPassword),e=>e.getStatus?.()===401);
  const afterReset=await login(home,'ACC-NEW',reset.temporaryPassword);assert.equal(afterReset.passwordChangeRequired,true);await api(afterReset.accessToken,'/me','GET',undefined,401);
  const password2=secret();await api(afterReset.accessToken,'/auth/password','POST',{currentPassword:reset.temporaryPassword,newPassword:password2},200);normal=await login(home,'ACC-NEW',password2);assert.equal((await prisma.user.findUnique({where:{id:provision.account.id}})).sessionVersion,4);
  const readRole=await role(home.id,'self_reader',['employees.read'],'SELF');
  await api(normal.accessToken,'/employees','GET',undefined,403);
  let grants=await api(admin.token,`/users/${provision.account.id}/roles`);
  grants=await api(admin.token,`/users/${provision.account.id}/roles`,'PUT',{expectedVersion:grants.version,roleIds:[readRole.id]});await api(normal.accessToken,'/employees');
  grants=await api(admin.token,`/users/${provision.account.id}/roles`,'PUT',{expectedVersion:grants.version,roleIds:[]});await api(normal.accessToken,'/employees','GET',undefined,403);
  await api(admin.token,`/users/${provision.account.id}/roles`,'PUT',{expectedVersion:grants.version,roleIds:[readRole.id]});await api(normal.accessToken,'/employees');assert.equal((await prisma.user.findUnique({where:{id:provision.account.id}})).sessionVersion,4);
  await api(normal.accessToken,'/auth/password','POST',{currentPassword:'incorrect',newPassword:'replacement-password-123'},400);await api(normal.accessToken,'/me');
  const password3=secret();await api(normal.accessToken,'/auth/password','POST',{currentPassword:password2,newPassword:password3},200);await api(normal.accessToken,'/me','GET',undefined,401);normal=await login(home,'ACC-NEW',password3);await api(normal.accessToken,'/me');
  milestone('重置/改密立即撤销旧JWT且角色授权变化保持同JWT403与恢复语义');

  const race1=await user(home.id,'race1'),race2=await user(home.id,'race2');
  const raceResults=await Promise.all([race1,race2].map(async account=>{const response=await fetch(`${apiUrl.href}${accountPath(racePerson.id)}/link`,{method:'POST',headers:{Authorization:`Bearer ${admin.token}`,'Content-Type':'application/json'},body:JSON.stringify({userId:account.id,expectedSessionVersion:1}),signal:AbortSignal.timeout(30000)});assert.ok([200,409].includes(response.status),`Concurrent bind HTTP ${response.status}`);return response.status;}));assert.equal(raceResults.filter(status=>status===200).length,1);
  const raceBound=await prisma.employee.findUnique({where:{id:racePerson.id}});assert.ok([race1.id,race2.id].includes(raceBound.userId));const losing=[race1,race2].find(row=>row.id!==raceBound.userId);assert.equal((await prisma.user.findUnique({where:{id:losing.id}})).sessionVersion,1);
  const legacy=await jwt.signAsync({sub:provision.account.id,tenantId:home.id});secrets.push(legacy);await api(legacy,'/me','GET',undefined,401);
  for(const ver of [null,'5',0,-1,1.5]){const token=await jwt.signAsync({sub:provision.account.id,tenantId:home.id,ver});secrets.push(token);await api(token,'/me','GET',undefined,401);}
  const unavailable=await employee(admin,a,'ACC-DISABLED');const disabledUser=await user(home.id,'disabled-existing');await api(admin.token,`${accountPath(unavailable.id)}/link`,'POST',{userId:disabledUser.id,expectedSessionVersion:1},200);await prisma.user.update({where:{id:disabledUser.id},data:{status:'DISABLED'}});
  const disabledReset=await api(admin.token,`${accountPath(unavailable.id)}/reset-password`,'POST',{expectedSessionVersion:2,reason:'Do not reactivate disabled account'},200);secrets.push(disabledReset.temporaryPassword);assert.equal(disabledReset.account.status,'DISABLED');await assert.rejects(login(home,'ACC-DISABLED',disabledReset.temporaryPassword),e=>e.getStatus?.()===401);
  const audit=await prisma.auditLog.findMany({where:{tenantId:home.id,action:{in:['user.account.provision','user.account.link','user.password.reset','user.password.change']}},select:{summary:true}});
  for(const row of audit)for(const credential of [provision.temporaryPassword,reset.temporaryPassword,newPassword,password2,password3,disabledReset.temporaryPassword])assert.equal(row.summary.includes(credential),false);
  milestone('并发绑定仅一笔、legacy与非法ver边界、停用不复活及凭证不入审计');
}
(async () => {
  let failure;
  try { await main(); } catch (error) { failure = error; }
  try { await cleanup(); if (tenantIds.length) milestone('员工账号隔离租户清理'); } catch (error) { failure = failure ? new Error(`${safe(failure.message)}; ${safe(error.message)}`) : error; }
  await prisma.$disconnect();
  if (failure) { console.error(`Employee accounts acceptance failed: ${safe(failure.stack || failure.message)}`); process.exitCode = 1; }
})().catch(error => { console.error(safe(error.message)); process.exitCode = 1; });
