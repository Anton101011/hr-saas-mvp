/* Isolated, opt-in HTTP + PostgreSQL integration checks. No existing tenant is mutated. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { existsSync } = require('node:fs');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(p => existsSync(path.join(p, 'node_modules/@prisma/client/package.json')));
assert.ok(dependencyRoot, 'Install local Prisma runtime dependencies first');
const runtimeRequire = createRequire(path.join(dependencyRoot, 'integration-loader.cjs'));
runtimeRequire('dotenv').config({ path: path.join(root, '.env'), quiet: true });
assert.equal(process.env.ALLOW_LOCAL_HTTP_TESTS, 'yes', 'Set ALLOW_LOCAL_HTTP_TESTS=yes to authorize isolated local fixture writes');
const databaseUrl = process.env.HR_ORG_TYPE_TEST_DATABASE_URL || process.env.DATABASE_URL;
const parsed = new URL(databaseUrl);
assert.ok(['postgres:', 'postgresql:'].includes(parsed.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) && parsed.port === '55432', 'Organization type checks require loopback PostgreSQL on port 55432');
const apiUrl = new URL(process.env.HR_ORG_TYPE_TEST_API_URL || 'http://127.0.0.1:4000/api/v1');
assert.ok(apiUrl.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(apiUrl.hostname) && apiUrl.port === '4000' && apiUrl.pathname === '/api/v1', 'Organization type checks require loopback API4000 /api/v1');
const { PrismaClient, Prisma } = runtimeRequire('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const tenantIds = [];
const secrets = [databaseUrl, process.env.JWT_ACCESS_SECRET];
const password = randomBytes(24).toString('base64url'); secrets.push(password);
const stamp = randomUUID().slice(0, 8);
const milestone = text => console.log(`MILESTONE: ${text} PASS`);
function safe(message) {
  let result = String(message);
  for (const secret of secrets) if (secret) result = result.split(secret).join('[redacted]');
  return result.replace(/(?:postgres(?:ql)?:\/\/)[^\s]+/g, '[database redacted]').replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token redacted]').slice(0, 1200);
}
async function api(token, route, method = 'GET', body, expected) {
  const response = await fetch(apiUrl.href.replace(/\/$/, '') + route, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000) });
  const text = await response.text(); let data;
  try { data = text ? JSON.parse(text) : null; } catch { throw Error(`${method} ${route}: expected JSON (HTTP ${response.status})`); }
  const wanted = expected ?? (method === 'POST' ? 201 : 200);
  assert.equal(response.status, wanted, safe(`${method} ${route}: expected ${wanted}, received ${response.status}: ${JSON.stringify(data?.message ?? data?.error ?? '')}`));
  return data;
}
const time = async () => (await prisma.$queryRaw`SELECT clock_timestamp() AS now`)[0].now.toISOString();
async function cleanup() {
  for (const tenantId of [...tenantIds].reverse()) {
    // Restrict every deletion to an ID created by this process. Retry FK dependents
    // rather than disabling constraints or deleting any global permission records.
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
      if (retry.length === pending.length) throw Error(`Cleanup unresolved FK dependencies: ${retry.map(m => m.name).join(',')}`);
      pending = retry;
    }
    await prisma.tenant.delete({ where: { id: tenantId } });
    assert.equal(await prisma.tenant.count({ where: { id: tenantId } }), 0);
  }
}
async function main() {
  const tenant=await prisma.tenant.create({data:{slug:`org-type-check-${stamp}`,name:'组织类型隔离验证'}});tenantIds.push(tenant.id);
  const permissions=(await prisma.permission.findMany({select:{code:true}})).map(row=>row.code);
  const role=await prisma.role.create({data:{tenantId:tenant.id,code:'type_admin',name:'类型治理',dataScope:'TENANT'}});
  await prisma.rolePermission.createMany({data:permissions.map(permissionCode=>({tenantId:tenant.id,roleId:role.id,permissionCode}))});
  const salt=randomBytes(16).toString('hex'),passwordHash=`scrypt$${salt}$${scryptSync(password,salt,64).toString('hex')}`;
  const {JwtService}=runtimeRequire('@nestjs/jwt');const jwt=new JwtService({secret:process.env.JWT_ACCESS_SECRET,signOptions:{expiresIn:'15m'}});
  const user=async(name,admin=false)=>{const row=await prisma.user.create({data:{tenantId:tenant.id,email:`${name}@org-types.local`,displayName:name,passwordHash}});if(admin)await prisma.userRole.create({data:{tenantId:tenant.id,userId:row.id,roleId:role.id}});const token=await jwt.signAsync({sub:row.id,tenantId:tenant.id});secrets.push(token);return {...row,token};};
  const author=await user('author',true),reviewer=await user('reviewer',true),narrow=await user('narrow');const request=author.token;
  const make=(code,type,parentId)=>api(request,'/org-units','POST',{code,name:code,type,...(parentId?{parentId}:{})});
  const group=await make('TYPES-GROUP','GROUP'),company=await make('TYPES-COMPANY','COMPANY',group.id),bu=await make('TYPES-BU','BUSINESS_UNIT',company.id);
  await make('TYPES-COMPANY-IN-BU','COMPANY',bu.id);const department=await make('TYPES-DEPT','DEPARTMENT',company.id),team=await make('TYPES-TEAM','TEAM',department.id);
  const counts=async()=>({units:await prisma.orgUnit.count({where:{tenantId:tenant.id}}),versions:await prisma.orgUnitVersion.count({where:{tenantId:tenant.id}}),audits:await prisma.auditLog.count({where:{tenantId:tenant.id}})});
  milestone('组织森林、BU与公司双方向层级均可创建');
  for(const [type,parent] of [['GROUP',company],['COMPANY',department],['BUSINESS_UNIT',department],['BUSINESS_DIVISION',team],['DEPARTMENT',team]]){
    const before=await counts();await api(request,'/org-units','POST',{code:`BAD-${type}`,name:'不得创建',type,parentId:parent.id},409);assert.deepEqual(await counts(),before);
  }
  const beforeImport=await counts();await api(request,'/organization/departments/import','POST',{reason:'整批类型校验',rows:[{code:'IMPORT-GOOD',name:'合法行',type:'DEPARTMENT',parentCode:company.code},{code:'IMPORT-BAD',name:'非法行',type:'COMPANY',parentCode:team.code}]},409);assert.deepEqual(await counts(),beforeImport);
  milestone('非法父子关系及Excel导入整批零写入');
  async function approve(id,payload,effectiveAt,expected=200){let change=await api(request,'/organization/changes','POST',{kind:'ORG',resourceId:id,payload,reason:'类型关系独立审核',...(effectiveAt?{effectiveAt}:{})});change=await api(request,`/organization/changes/${change.id}/submit`,'POST',{expectedVersion:change.version},200);const result=await api(reviewer.token,`/organization/changes/${change.id}/approve`,'POST',{expectedVersion:change.version},expected);return {change,result};}
  const beforeChange=await counts();const failed=await approve(company.id,{type:'TEAM'},undefined,409);assert.equal((await prisma.orgUnit.findUnique({where:{id:company.id}})).type,'COMPANY');assert.equal((await prisma.organizationChange.findUnique({where:{id:failed.change.id}})).status,'PENDING');assert.equal((await counts()).versions,beforeChange.versions);
  let plan=await api(request,'/organization/plans','POST',{name:'非法类型预演',reason:'规划必须复用类型约束',operations:[{kind:'ORG_UPDATE',resourceId:company.id,payload:{type:'TEAM'}}]});plan=await api(request,`/organization/plans/${plan.id}/preview`,'POST',{expectedVersion:plan.version});assert.equal(plan.preview.valid,false);assert.equal((await counts()).versions,beforeChange.versions);await api(request,`/organization/plans/${plan.id}/submit`,'POST',{expectedVersion:plan.version},409);
  milestone('父类型变化检查子边、审批回滚与规划预演复用约束');
  const futureParent=await make('FUTURE-PARENT','COMPANY'),future=new Date(Date.now()+86400000).toISOString();await approve(futureParent.id,{type:'TEAM'},future);
  const beforeFuture=await counts();await api(request,'/org-units','POST',{code:'FUTURE-BAD',name:'跨未来非法子公司',type:'COMPANY',parentId:futureParent.id},409);assert.deepEqual(await counts(),beforeFuture);
  await make('FUTURE-TEAM','TEAM',futureParent.id);milestone('长期新节点校验未来父级类型边界、合法TEAM连续覆盖');
  const dormant=await prisma.orgUnit.create({data:{tenantId:tenant.id,code:'DORMANT-TYPE',name:'停用旧公司',type:'COMPANY',active:false,parentId:team.id}});await prisma.orgUnitVersion.create({data:{tenantId:tenant.id,orgUnitId:dormant.id,name:dormant.name,type:dormant.type,active:false,parentOrgUnitId:team.id,validFrom:new Date(),reason:'隔离停用旧结构夹具'}});
  await approve(dormant.id,{active:true},undefined,409);assert.equal((await prisma.orgUnit.findUnique({where:{id:dormant.id}})).active,false);
  const legacy=await prisma.orgUnit.create({data:{tenantId:tenant.id,code:'LEGACY-TYPE',name:'旧公司',type:'COMPANY',parentId:team.id}});await prisma.orgUnitVersion.create({data:{tenantId:tenant.id,orgUnitId:legacy.id,name:legacy.name,type:legacy.type,parentOrgUnitId:team.id,validFrom:new Date(),reason:'隔离旧结构夹具'}});
  await approve(legacy.id,{name:'旧公司名称维护'});assert.equal((await prisma.orgUnit.findUnique({where:{id:legacy.id}})).name,'旧公司名称维护');
  const beforeAudit=await counts(),audit=await api(request,'/organization/type-audit');assert.ok(audit.issues.some(issue=>issue.orgUnitId===legacy.id&&issue.parentType==='TEAM'));assert.deepEqual(await counts(),beforeAudit);
  const scoped=await prisma.role.create({data:{tenantId:tenant.id,code:'type_reader',name:'局部查看',dataScope:'ORG_SUBTREE'}});await prisma.rolePermission.create({data:{tenantId:tenant.id,roleId:scoped.id,permissionCode:'organization.read'}});await prisma.roleOrgScope.create({data:{tenantId:tenant.id,roleId:scoped.id,orgUnitId:company.id}});await prisma.userRole.create({data:{tenantId:tenant.id,userId:narrow.id,roleId:scoped.id}});
  const unrelated=await prisma.role.create({data:{tenantId:tenant.id,code:'unrelated_tenant',name:'无关租户查看',dataScope:'TENANT'}});await prisma.rolePermission.create({data:{tenantId:tenant.id,roleId:unrelated.id,permissionCode:'hc.read'}});await prisma.userRole.create({data:{tenantId:tenant.id,userId:narrow.id,roleId:unrelated.id}});
  assert.equal((await api(narrow.token,'/organization/type-rules')).dimension,'ADMINISTRATIVE');await api(narrow.token,'/organization/type-audit','GET',undefined,403);
  milestone('旧违规边名称可维护、只读检查不改库与总部范围不可借权');
}
(async()=>{let failure;try{await main();}catch(error){failure=error;}try{await cleanup();if(tenantIds.length)milestone('组织类型验收隔离租户全部清理');}catch(error){failure=failure?new Error(`${safe(failure.message)}; ${safe(error.message)}`):error;}await prisma.$disconnect();if(failure){console.error(`Organization type integration failed: ${safe(failure.stack||failure.message)}`);process.exitCode=1;}})().catch(error=>{console.error(safe(error.message));process.exitCode=1;});
