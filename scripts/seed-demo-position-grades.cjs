/* Explicit, opt-in local demo grades. Never invoked by application startup. */
const assert = require('node:assert/strict');
const {createRequire} = require('node:module');
const {readFile,writeFile,mkdir} = require('node:fs/promises');
const path = require('node:path');
const root=path.resolve(__dirname,'..');
const req=createRequire(path.join(root,'.local/runtime/demo-loader.cjs'));
req('dotenv').config({path:path.join(root,'.env'),quiet:true});
const {PrismaClient}=req('@prisma/client');
const prisma=new PrismaClient();
const marker='ORG-DEMO-POSITION-GRADES-V1';
const reason='用户授权本地演示岗位职级 '+marker;
const summaryPath=path.join(root,'.local/demo-position-grades-summary.json');
const effective=at=>({validFrom:{lte:at},OR:[{validTo:null},{validTo:{gt:at}}]});
const gradeDefinitions=[['P3','初级专业',3,'PROFESSIONAL'],['P4','中级专业',4,'PROFESSIONAL'],['P5','高级专业',5,'PROFESSIONAL'],['P6','资深专家',6,'PROFESSIONAL'],['P7','首席专家',7,'PROFESSIONAL'],['M1','部门管理',1,'MANAGEMENT'],['M2','事业部管理',2,'MANAGEMENT'],['M3','公司管理',3,'MANAGEMENT']];

async function validate(tx,tenantId,positions,result) {
 const at=new Date(),ids=positions.map(p=>p.id);
 const versions=await tx.positionVersion.findMany({where:{tenantId,positionId:{in:ids}},orderBy:{validFrom:'asc'}});
 const grades=await tx.grade.findMany({where:{tenantId,active:true}});
 const gradeById=new Map(grades.map(g=>[g.id,g]));
 const distribution={};
 for(const position of positions) {
  const history=versions.filter(v=>v.positionId===position.id);
  const current=history.filter(v=>v.validFrom<=at&&(!v.validTo||v.validTo>at));
  assert.equal(current.length,1,'Each owned demo position must have one current version');
  assert.ok(current[0].active&&gradeById.has(current[0].gradeId),'Each owned demo position must expose an active tenant grade');
  const code=gradeById.get(current[0].gradeId).code;
  distribution[code]=(distribution[code]||0)+1;
  for(let i=0;i<history.length;i++) {
   const version=history[i];
   assert.ok(!version.validTo||version.validTo>version.validFrom,'Position version must have positive duration');
   if(i)assert.ok(history[i-1].validTo&&history[i-1].validTo<=version.validFrom,'Position versions must not overlap');
  }
 }
 if(result.changedPositionIds.length) {
  const appliedAt=new Date(result.effectiveAt);
  for(const id of result.changedPositionIds) {
   const history=versions.filter(v=>v.positionId===id);
   const old=history.find(v=>v.validTo?.getTime()===appliedAt.getTime());
   const next=history.find(v=>v.validFrom.getTime()===appliedAt.getTime()&&v.reason===reason);
   assert.ok(old&&next,'A grade change must preserve the prior version and append a new version');
   assert.equal(old.gradeId,null,'Historical version stays ungraded before this demo assignment');
   for(const field of ['tenantId','positionId','orgUnitId','jobId','title','active','costCenterId','allowMultipleHolders'])assert.equal(next[field],old[field],`Grade assignment must preserve ${field}`);
   const before=new Date(appliedAt.getTime()-1);
   assert.ok(old.validFrom<=before&&old.validTo>before,'Prior version must be visible immediately before assignment');
  }
 }
 return {...result,positionCount:positions.length,gradeDistribution:distribution,validated:true};
}

async function main() {
 assert.equal(process.env.ALLOW_LOCAL_DEMO_SEED,'yes','Explicit local demo opt-in required');
 const url=new URL(process.env.DATABASE_URL);
 assert.ok(['postgres:','postgresql:'].includes(url.protocol)&&url.hostname==='127.0.0.1'&&url.port==='55432','Local development database only');
 assert.ok(process.env.BOOTSTRAP_TENANT_SLUG&&process.env.BOOTSTRAP_ADMIN_EMAIL,'Configured tenant and bootstrap actor required');
 const manifest=JSON.parse(await readFile(path.join(root,'.local/organization-demo-manifest.json'),'utf8'));
 assert.equal(manifest.marker,'ORG-DEMO-50-V1','Owned organization demo manifest required');
 const tenant=await prisma.tenant.findUniqueOrThrow({where:{slug:process.env.BOOTSTRAP_TENANT_SLUG}});
 assert.equal(manifest.tenantId,tenant.id,'Demo manifest must belong to the configured tenant');
 assert.ok(Array.isArray(manifest.positionIds)&&manifest.positionIds.length>0,'Owned demo positions required');
 const summary=await prisma.$transaction(async tx=>{
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${marker}))`;
  const tenantId=tenant.id;
  const positions=await tx.position.findMany({where:{tenantId,id:{in:manifest.positionIds},code:{startsWith:'D50-P-'}},orderBy:{code:'asc'}});
  assert.equal(positions.length,manifest.positionIds.length,'Only manifest-owned D50 positions may receive demo grades');
  const previous=await tx.auditLog.findFirst({where:{tenantId,action:'local.demo.position-grades',summary:{startsWith:marker+' '}}});
  if(previous)return validate(tx,tenantId,positions,JSON.parse(previous.summary.slice(marker.length+1)));
  const actor=await tx.user.findUniqueOrThrow({where:{tenantId_email:{tenantId,email:process.env.BOOTSTRAP_ADMIN_EMAIL}},select:{id:true}});
  const at=new Date(),ids=positions.map(p=>p.id);
  const versions=await tx.positionVersion.findMany({where:{tenantId,positionId:{in:ids}}});
  assert.ok(!versions.some(v=>v.validFrom>at),'Future position versions require manual review before demo assignment');
  const units=await tx.orgUnitVersion.findMany({where:{tenantId,active:true,recordedTo:null,...effective(at)}});
  const sequences=new Map();let createdSequences=0,createdGrades=0;
  for(const [code,name] of [['PROFESSIONAL','专业序列'],['MANAGEMENT','管理序列']]) {
   let sequence=await tx.careerSequence.findUnique({where:{tenantId_code:{tenantId,code}}});
   if(sequence)assert.ok(sequence.active,'An existing career sequence must be active');
   else {sequence=await tx.careerSequence.create({data:{tenantId,code,name}});createdSequences++;}
   sequences.set(code,sequence);
  }
  const grades=new Map();
  for(const [code,name,rank,sequenceCode] of gradeDefinitions) {
   const sequenceId=sequences.get(sequenceCode).id;
   let grade=await tx.grade.findUnique({where:{tenantId_code:{tenantId,code}}});
   if(grade)assert.ok(grade.active&&grade.rank===rank&&grade.sequenceId===sequenceId,'Existing grade configuration differs; refusing to overwrite');
   else {grade=await tx.grade.create({data:{tenantId,code,name,rank,sequenceId}});createdGrades++;}
   grades.set(code,grade);
  }
  const changedPositionIds=[];
  for(const position of positions) {
   const current=versions.filter(v=>v.positionId===position.id&&v.validFrom<=at&&(!v.validTo||v.validTo>at));
   assert.equal(current.length,1,'Demo position must have one effective version');
   const old=current[0];assert.ok(old.active,'Demo position must be active');
   if(old.gradeId)continue;
   assert.ok(old.validFrom<at,'New grade version must start after the prior version');
   const unit=units.filter(u=>u.orgUnitId===old.orgUnitId);
   assert.equal(unit.length,1,'Current demo organization version required');
   const match=/^D50-P-(\d+)-([01])$/.exec(position.code);
   assert.ok(match,'Unexpected owned demo position code');
   const code=match[2]==='0'?(unit[0].type==='COMPANY'?'M3':unit[0].type==='BUSINESS_UNIT'?'M2':'M1'):'P'+(3+(Number(match[1])-1)%3);
   await tx.positionVersion.update({where:{id:old.id},data:{validTo:at}});
   await tx.positionVersion.create({data:{tenantId,positionId:old.positionId,orgUnitId:old.orgUnitId,jobId:old.jobId,title:old.title,active:old.active,costCenterId:old.costCenterId,allowMultipleHolders:old.allowMultipleHolders,gradeId:grades.get(code).id,validFrom:at,validTo:old.validTo,reason}});
   changedPositionIds.push(position.id);
  }
  const result={marker,tenantId,effectiveAt:at.toISOString(),createdSequences,createdGrades,changedPositionIds,changedPositionCount:changedPositionIds.length,preservedGradedPositionCount:positions.length-changedPositionIds.length};
  const validated=await validate(tx,tenantId,positions,result);
  await tx.auditLog.create({data:{tenantId,actorUserId:actor.id,action:'local.demo.position-grades',resourceType:'local_demo_dataset',resourceId:tenantId,summary:marker+' '+JSON.stringify(result)}});
  return validated;
 },{timeout:120000,isolationLevel:'Serializable'});
 await mkdir(path.dirname(summaryPath),{recursive:true});
 await writeFile(summaryPath,JSON.stringify(summary,null,2),{mode:0o600});
 console.log(JSON.stringify({marker,positionCount:summary.positionCount,changedPositionCount:summary.changedPositionCount,gradeDistribution:summary.gradeDistribution,validated:summary.validated},null,2));
}
main().catch(error=>{console.error('Local demo position grades failed:',error.message.replace(/postgres(?:ql)?:\/\/[^\s]+/g,'[database redacted]'));process.exitCode=1;}).finally(()=>prisma.$disconnect());
