/* Explicit, opt-in local demo data. Never invoked by application startup. */
const assert = require('node:assert/strict');
const {createRequire} = require('node:module');
const {createHash} = require('node:crypto');
const {readFile,writeFile,mkdir} = require('node:fs/promises');
const path = require('node:path');
const root=path.resolve(__dirname,'..');
const req=createRequire(path.join(root,'.local/runtime/demo-loader.cjs'));
req('dotenv').config({path:path.join(root,'.env'),quiet:true});
const {PrismaClient}=req('@prisma/client');
const prisma=new PrismaClient();
const marker='ORG-DEMO-50-V1';
const reason='用户授权本地演示数据 '+marker;
const manifestPath=path.join(root,'.local/organization-demo-manifest.json');
const effective = at => ({validFrom:{lte:at},OR:[{validTo:null},{validTo:{gt:at}}]});
const milestone=name=>console.log(`MILESTONE: ${name} PASS`);
const definitions=[];
const add=(code,name,parent,type='DEPARTMENT')=>definitions.push({code:'D50-'+code,name,parent:parent.startsWith('LOCAL-')?parent:'D50-'+parent,type});
const engineering=[['PRODUCT','产品管理部'],['DESIGN','体验设计部'],['FRONTEND','前端研发部'],['BACKEND','后端研发部'],['MOBILE','移动研发部'],['QA','质量保障部'],['DATA','数据智能部'],['DEVOPS','平台运维部']];
for(const [code,name] of engineering) add(code,name,'LOCAL-RD');
for(const [parent,names] of Object.entries({FRONTEND:['Web应用部','基础组件部'],BACKEND:['人事服务部','业务中台部','开放平台部'],MOBILE:['iOS研发部','Android研发部'],QA:['自动化测试部','质量效能部'],DATA:['数据平台部','算法应用部'],DEVOPS:['云基础设施部']})) names.forEach((name,i)=>add(`${parent}-${i+1}`,name,parent));
for(const [code,name] of [['HR','人力资源部'],['FIN','财务管理部'],['SALES','市场销售部'],['CS','客户成功部']]) add(code,name,'LOCAL-HQ');
for(const [index,name,bu] of [[1,'星河数字科技有限公司','数智产品BU'],[2,'星河云服务有限公司','企业服务BU'],[3,'星河智能制造有限公司','智能硬件BU']]) {
 definitions.push({code:`D50-CO-${index}`,name,parent:null,type:'COMPANY'});
 add(`BU-${index}`,bu,`CO-${index}`,'BUSINESS_UNIT');
 ['产品研发部','客户成功部','市场销售部','交付实施部','财务人事部','运营支持部'].forEach((name,i)=>add(`CO-${index}-D${i+1}`,name,`BU-${index}`));
}
assert.equal(definitions.length,48);
const surnames=['陈','林','王','李','周','张','刘','赵','吴','许','郑','何','孙','徐','杨','黄','沈'];
const given=['子涵','思远','嘉宁','雨桐','明轩','若溪','宇辰','欣然','书瑶','景行','知夏','安澜','亦辰','星禾','语晴','修远'];
const titles=unit=>unit.type==='COMPANY'?['总经理','经营管理专员']:unit.type==='BUSINESS_UNIT'?['业务负责人','业务运营专员']:/研发|平台|算法|基础|组件|测试|运维|数据/.test(unit.name)?[`${unit.name}主管`,/iOS/.test(unit.name)?'iOS开发工程师':/测试|质量/.test(unit.name)?'测试工程师':/数据|算法/.test(unit.name)?'数据工程师':/运维|设施/.test(unit.name)?'运维工程师':'研发工程师']:[`${unit.name}主管`,`${unit.name}专员`];
async function validate(tenantId,expected) {
 const at=new Date();
 const units=await prisma.orgUnitVersion.findMany({where:{tenantId,active:true,recordedTo:null,...effective(at)}});
 const pv=await prisma.positionVersion.findMany({where:{tenantId,active:true,...effective(at)}});
 const pc=await prisma.positionCapacity.findMany({where:{tenantId,...effective(at)}});
 const assignments=await prisma.employmentAssignment.findMany({where:{tenantId,cancelledAt:null,...effective(at)}});
 const employees=await prisma.employee.findMany({where:{tenantId}});
 const orgCaps=await prisma.orgCapacity.findMany({where:{tenantId,...effective(at)}});
 const staff=new Map(employees.map(e=>[e.id,e])),positions=new Map(pv.map(p=>[p.positionId,p]));
 const dataset=employees.filter(e=>e.employeeNo.startsWith('D50-'));
 assert.equal(dataset.length,expected.employeeCount);
 assert.equal(new Set(dataset.map(e=>e.employeeNo)).size,dataset.length);
 for(const e of dataset) {const primary=assignments.filter(a=>a.employeeId===e.id&&a.kind==='PRIMARY');assert.equal(primary.length,1);assert.equal(primary[0].positionId,e.positionId);assert.equal(positions.get(e.positionId)?.orgUnitId,e.orgUnitId);}
 for(const cap of pc) {const occupied=assignments.filter(a=>a.positionId===cap.positionId&&['ACTIVE','SUSPENDED','PENDING_EXIT'].includes(staff.get(a.employeeId)?.status)).reduce((n,a)=>n+a.hcUnits,0);assert.ok(occupied<=cap.approvedHc,'Position occupancy must fit HC');}
 const descendants=id=>{const found=new Set([id]);let size=-1;while(size!==found.size){size=found.size;for(const u of units)if(found.has(u.parentOrgUnitId))found.add(u.orgUnitId);}return found;};
 for(const id of expected.orgIds) for(const scope of ['DIRECT','SUBTREE']) {
  const ids=scope==='DIRECT'?new Set([id]):descendants(id);
  const capacity=pc.filter(c=>ids.has(positions.get(c.positionId)?.orgUnitId)).reduce((n,c)=>n+c.approvedHc,0);
  assert.equal(orgCaps.find(c=>c.orgUnitId===id&&c.scope===scope)?.approvedHc,capacity,'Organization capacity matches effective positions');
 }
 const budgets=await prisma.hCBudget.count({where:{tenantId,positionId:{in:expected.positionIds},fiscalYear:at.getFullYear()}});
 assert.equal(budgets,expected.positionIds.length);
 milestone('组织、岗位、工号主岗、岗位编制与组织汇总一致性');
 return {organizationCount:units.length,companyCount:units.filter(u=>u.type==='COMPANY').length,positionCount:pv.length,employeeCount:employees.length,demoEmployeeCount:dataset.length,approvedHc:pc.reduce((n,c)=>n+c.approvedHc,0),active:employees.filter(e=>e.status==='ACTIVE').length,pendingExit:employees.filter(e=>e.status==='PENDING_EXIT').length,suspended:employees.filter(e=>e.status==='SUSPENDED').length,rdChildren:units.filter(u=>u.parentOrgUnitId===expected.rdId).length};
}
async function main() {
 assert.equal(process.env.ALLOW_LOCAL_DEMO_SEED,'yes','Explicit local demo opt-in required');
 const url=new URL(process.env.DATABASE_URL);assert.ok(['postgres:','postgresql:'].includes(url.protocol)&&url.hostname==='127.0.0.1'&&url.port==='55432','Local development database only');
 const tenant=await prisma.tenant.findUniqueOrThrow({where:{slug:process.env.BOOTSTRAP_TENANT_SLUG}});
 let previous;try{previous=JSON.parse(await readFile(manifestPath,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
 if(previous) {assert.equal(previous.tenantId,tenant.id);assert.equal(previous.marker,marker);console.log(JSON.stringify(await validate(tenant.id,previous),null,2));milestone('重复执行未新增重复演示记录');return;}
 const result=await prisma.$transaction(async tx=>{
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${marker}))`;
  assert.equal(await tx.auditLog.count({where:{tenantId:tenant.id,action:'local.demo.seed',summary:{contains:marker}}}),0,'Dataset already exists; recover its manifest before rerunning');
  const tenantId=tenant.id,at=new Date();
  const actor=await tx.user.findUniqueOrThrow({where:{tenantId_email:{tenantId,email:process.env.BOOTSTRAP_ADMIN_EMAIL}},select:{id:true}});
  const existing=await tx.orgUnit.findMany({where:{tenantId}}),byCode=new Map(existing.map(u=>[u.code,u]));
  assert.ok(byCode.has('LOCAL-HQ')&&byCode.has('LOCAL-RD'),'Existing local HQ and R&D anchors required');
  for(const def of definitions) {
   assert.ok(!byCode.has(def.code),'Demo code already used; refusing to overwrite');
   const parentId=def.parent?byCode.get(def.parent)?.id:null;if(def.parent)assert.ok(parentId);
   const center=await tx.costCenter.create({data:{tenantId,code:'CC-'+def.code,name:def.name+'成本中心'}});
   const unit=await tx.orgUnit.create({data:{tenantId,code:def.code,name:def.name,type:def.type,parentId,costCenterId:center.id}});
   await tx.orgUnitVersion.create({data:{tenantId,orgUnitId:unit.id,parentOrgUnitId:parentId,name:unit.name,type:unit.type,costCenterId:center.id,validFrom:at,reason}});
   byCode.set(unit.code,unit);
  }
  const units=[...byCode.values()].filter(u=>u.active),orgIds=units.map(u=>u.id),positionIds=[],managerByOrg=new Map();let counter=0;
  for(let index=0;index<units.length;index++) {
   const unit=units[index];let centerId=unit.costCenterId;
   if(!centerId)centerId=(await tx.costCenter.create({data:{tenantId,code:'CC-D50-ANCHOR-'+index,name:unit.name+'岗位成本中心'}})).id;
   const roleTitles=titles(unit);
   for(let kind=0;kind<2;kind++) {
    const title=roleTitles[kind],jobCode='D50-JOB-'+createHash('sha256').update(title).digest('hex').slice(0,12);
    let job=await tx.job.findUnique({where:{tenantId_code:{tenantId,code:jobCode}}});
    if(!job){job=await tx.job.create({data:{tenantId,code:jobCode,title,description:'本地虚构演示职务'}});await tx.jobVersion.create({data:{tenantId,jobId:job.id,title,description:job.description,validFrom:at,reason}});}
    const hc=kind===0?1:4+index%5;
    const pos=await tx.position.create({data:{tenantId,orgUnitId:unit.id,jobId:job.id,code:`D50-P-${String(index+1).padStart(3,'0')}-${kind}`,title,maxOccupants:hc}});
    positionIds.push(pos.id);if(kind===0)managerByOrg.set(unit.id,pos.id);
    await tx.positionVersion.create({data:{tenantId,positionId:pos.id,orgUnitId:unit.id,jobId:job.id,title,costCenterId:centerId,allowMultipleHolders:hc>1,validFrom:at,reason}});
    await tx.positionCapacity.create({data:{tenantId,positionId:pos.id,approvedHc:hc,approvedFte:hc,validFrom:at,reason}});
    await tx.hCBudget.create({data:{tenantId,orgUnitId:unit.id,positionId:pos.id,fiscalYear:at.getFullYear(),plannedCount:hc}});
    const headcount=kind===0?1:2+index%3;
    for(let person=0;person<headcount;person++) {
     const serial=++counter,last=kind===1&&person===headcount-1;
     const status=last&&index%11===0?'SUSPENDED':last&&index%9===0?'PENDING_EXIT':'ACTIVE';
     const employee=await tx.employee.create({data:{tenantId,employeeNo:`D50-${String(serial).padStart(5,'0')}`,fullName:surnames[(serial-1)%surnames.length]+given[Math.floor((serial-1)/surnames.length)%given.length],orgUnitId:unit.id,positionId:pos.id,status,hireDate:at}});
     await tx.employmentAssignment.create({data:{tenantId,employeeId:employee.id,positionId:pos.id,kind:'PRIMARY',validFrom:at,workloadFte:1,hcUnits:1,reason}});
    }
   }
  }
  for(const unit of units){
   const manager=managerByOrg.get(unit.id),parentManager=unit.parentId?managerByOrg.get(unit.parentId):null;
   const specialist=positionIds[units.indexOf(unit)*2+1];
   await tx.positionReportingRelation.create({data:{tenantId,sourcePositionId:specialist,targetPositionId:manager,type:'SOLID',validFrom:at,reason}});
   if(parentManager)await tx.positionReportingRelation.create({data:{tenantId,sourcePositionId:manager,targetPositionId:parentManager,type:'SOLID',validFrom:at,reason}});
   if(!await tx.orgLeadershipBinding.count({where:{tenantId,orgUnitId:unit.id,kind:'PRIMARY',cancelledAt:null,...effective(at)}}))await tx.orgLeadershipBinding.create({data:{tenantId,orgUnitId:unit.id,positionId:manager,kind:'PRIMARY',selection:'PRIMARY_HOLDER',validFrom:at,reason}});
  }
  const versions=await tx.positionVersion.findMany({where:{tenantId,active:true,...effective(at)}}),positionOrg=new Map(versions.map(v=>[v.positionId,v.orgUnitId]));
  const capacities=await tx.positionCapacity.findMany({where:{tenantId,...effective(at)}});
  const direct=new Map(units.map(u=>[u.id,capacities.filter(c=>positionOrg.get(c.positionId)===u.id).reduce((n,c)=>n+c.approvedHc,0)]));
  const subtree=(id,path=new Set())=>{assert.ok(!path.has(id),'Organization cycle');const next=new Set(path).add(id);return direct.get(id)+units.filter(u=>u.parentId===id).reduce((n,u)=>n+subtree(u.id,next),0);};
  for(const unit of units)for(const scope of ['DIRECT','SUBTREE']) {
   assert.equal(await tx.orgCapacity.count({where:{tenantId,orgUnitId:unit.id,scope,...effective(at)}}),0,'Existing organization quotas must be preserved; manual review required');
   const hc=scope==='DIRECT'?direct.get(unit.id):subtree(unit.id);
   await tx.orgCapacity.create({data:{tenantId,orgUnitId:unit.id,scope,approvedHc:hc,approvedFte:hc,validFrom:at,reason}});
  }
  await tx.auditLog.create({data:{tenantId,actorUserId:actor.id,action:'local.demo.seed',resourceType:'local_demo_dataset',resourceId:tenantId,summary:`${marker}: added ${definitions.length} org units, ${positionIds.length} positions, ${counter} fictional employees`}});
  return {marker,tenantId,createdAt:at.toISOString(),rdId:byCode.get('LOCAL-RD').id,orgIds,positionIds,employeeCount:counter};
 },{timeout:120000,isolationLevel:'Serializable'});
 await mkdir(path.dirname(manifestPath),{recursive:true});await writeFile(manifestPath,JSON.stringify(result,null,2),{mode:0o600});
 milestone('关联演示组织、岗位、人员、HC及年度预算事务写入');
 const summary=await validate(tenant.id,result);
 await writeFile(path.join(root,'.local/organization-demo-summary.json'),JSON.stringify(summary,null,2));console.log(JSON.stringify(summary,null,2));
}
main().catch(error=>{console.error('Local organization demo failed:',error.message.replace(/postgres(?:ql)?:\/\/[^\s]+/g,'[database redacted]'));process.exitCode=1;}).finally(()=>prisma.$disconnect());
