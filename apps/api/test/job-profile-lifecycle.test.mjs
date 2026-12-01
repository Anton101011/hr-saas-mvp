import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,Module} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'test-entry.js'));require('reflect-metadata');const ts=require('typescript');
function load(name){const source=new URL('../src/people/'+name+'.ts',import.meta.url);if(!existsSync(source)) return {};const filename=path.join(build,'people',name+'.js'),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));mod._compile(ts.transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);return mod.exports;}
const {JobProfileService}=load('job-profile.service');
const role=(permission,scope='TENANT')=>({dataScope:scope,orgUnitIds:['org'],permissionCodes:[permission]});
const actor=(id='author')=>({tenantId:'tenant',userId:id,employeeId:id==='employee'?'employee':null,roles:[role('organization.update'),role('organization.read'),role('employees.read_private')]});
const content={code:'ENGINEER',name:'Engineer',title:'Engineer',responsibilities:'Build and maintain systems',qualifications:'Relevant engineering experience',requirements:[{competencyId:'00000000-0000-4000-8000-000000000001',targetLevel:3,weight:100,required:true}],reason:'Pilot'};
function fixture(isolation='Serializable'){
 assert.ok(JobProfileService,'JobProfileService lifecycle has not been implemented');
 let item=null;const versions=[],requirements=[],bindings=[],audits=[];
 const tx={jobProfile:{create:async({data})=>(item={id:'profile',version:1,state:'DRAFT',...data}),findFirst:async()=>item&&structuredClone(item),findMany:async()=>item?[item]:[],updateMany:async({where,data})=>{if(!item||item.version!==where.version||item.state!==where.state)return {count:0};item={...item,...data,version:item.version+1};return {count:1};}},jobProfileVersion:{findFirst:async()=>versions.at(-1)??null,findMany:async()=>versions,create:async({data})=>{const row={id:'version-'+(versions.length+1),...data};versions.push(row);return row;}},profileRequirement:{createMany:async({data})=>{requirements.push(...data);return {count:data.length};}},competency:{findMany:async()=>[{id:content.requirements[0].competencyId,active:true,maxLevel:5}]},jDVersion:{findFirst:async()=>null},jDDraft:{findFirst:async()=>null},job:{findFirst:async()=>null},positionProfileBinding:{count:async()=>0,create:async({data})=>{bindings.push(data);return data;}},auditLog:{create:async({data})=>audits.push(data)}};
 const service=new JobProfileService({$transaction:async(fn,opts)=>{assert.equal(opts.isolationLevel,isolation);return fn(tx);}}, {assertDefinitionRange:async()=>{}});
 return {service,tx,versions,requirements,bindings,audits,get item(){return item;}};
}
test('profile draft submits and an independent publisher creates an immutable version with weighted requirements',async()=>{
 const f=fixture();const draft=await f.service.create(actor(),content);assert.equal(draft.state,'DRAFT');assert.equal(f.versions.length,0);
 await f.service.submit(actor(),'profile',{expectedVersion:1});
 const published=await f.service.decide(actor('reviewer'),'profile',{expectedVersion:2,decision:'APPROVED',note:'Reviewed'});
 assert.equal(published.state,'PUBLISHED');assert.equal(f.versions.length,1);assert.equal(f.versions[0].responsibilities,content.responsibilities);assert.equal(f.requirements[0].weight,100);
 await assert.rejects(f.service.decide(actor('reviewer'),'profile',{expectedVersion:2,decision:'APPROVED'}),e=>e.getStatus()===409);assert.equal(f.versions.length,1);
});
test('profile self-review and stale mutation are refused before publishing',async()=>{
 const f=fixture();await f.service.create(actor(),content);await f.service.submit(actor(),'profile',{expectedVersion:1});
 await assert.rejects(f.service.decide(actor(),'profile',{expectedVersion:2,decision:'APPROVED'}),e=>e.getStatus()===403);
 await assert.rejects(f.service.update(actor(),'profile',{...content,expectedVersion:1}),e=>e.getStatus()===409);assert.equal(f.versions.length,0);
});
test('invalid or cross-tenant competency, weight, JD and scope are refused without creating a profile',async()=>{
 const f=fixture();for(const requirements of [[{...content.requirements[0],weight:99}],[{...content.requirements[0],targetLevel:6}],[...content.requirements,...content.requirements]]) await assert.rejects(f.service.create(actor(),{...content,requirements}),e=>e.getStatus()===400);assert.equal(f.item,null);
 f.tx.competency.findMany=async()=>[];await assert.rejects(f.service.create(actor(),content),e=>e.getStatus()===400);assert.equal(f.item,null);
 await assert.rejects(f.service.create({...actor(),roles:[role('organization.update','ORG_SUBTREE'),role('employees.read_private')]},content),e=>e.getStatus()===403);
});
test('a published profile can reopen a draft without rewriting prior immutable versions or their bindings',async()=>{
 const f=fixture();await f.service.create(actor(),content);await f.service.submit(actor(),'profile',{expectedVersion:1});await f.service.decide(actor('reviewer'),'profile',{expectedVersion:2,decision:'APPROVED'});
 const immutable=structuredClone(f.versions[0]);await f.service.update(actor('new-author'),'profile',{...content,title:'Next revision',expectedVersion:3});assert.equal(f.item.state,'DRAFT');assert.deepEqual(f.versions[0],immutable);
 f.tx.jobProfileVersion.findFirst=async({where})=>where.id?f.versions.find(v=>v.id===where.id)?{...immutable,profile:f.item}:null:f.versions.at(-1);
 const binding=await f.service.bind(actor(),'position',{profileVersionId:immutable.id,validFrom:'2099-01-01T00:00:00Z',reason:'Fixed published version'});assert.equal(binding.profileVersionId,immutable.id);
 await f.service.submit(actor('new-author'),'profile',{expectedVersion:4});assert.equal(f.item.state,'PENDING');await f.service.bind(actor(),'another-position',{profileVersionId:immutable.id,validFrom:'2099-01-01T00:00:00Z',reason:'Old version remains valid'});assert.equal(f.bindings.length,2);
});
test('profile binding rejects foreign versions, overlaps, retired JD references and invalid effective periods',async()=>{
 const f=fixture();f.tx.jobProfileVersion.findFirst=async()=>null;
 const input={profileVersionId:'foreign',validFrom:'2099-01-01T00:00:00Z',reason:'Binding'};
 await assert.rejects(f.service.bind(actor(),'position',input),e=>e.getStatus()===400);assert.equal(f.bindings.length,0);
 f.tx.jobProfileVersion.findFirst=async()=>({id:'v',profile:{state:'PUBLISHED'},jdVersionId:'jd'});f.tx.jDDraft.findFirst=async()=>({state:'RETIRED'});
 await assert.rejects(f.service.bind(actor(),'position',input),e=>e.getStatus()===409);f.tx.jDDraft.findFirst=async()=>null;f.tx.positionProfileBinding.count=async()=>1;
 await assert.rejects(f.service.bind(actor(),'position',input),e=>e.getStatus()===409);
 await assert.rejects(f.service.bind(actor(),'position',{...input,validTo:'2098-01-01T00:00:00Z'}),e=>e.getStatus()===400);assert.equal(f.bindings.length,0);
});
test('empty capability requirements publish as an explicitly unspecified model, never an employee judgement',async()=>{const f=fixture();await f.service.create(actor(),{...content,requirements:[]});await f.service.submit(actor(),'profile',{expectedVersion:1});await f.service.decide(actor('reviewer'),'profile',{expectedVersion:2,decision:'APPROVED'});assert.deepEqual(f.requirements,[]);assert.equal(f.versions.length,1);assert.ok(!('competent' in f.versions[0]));});
test('self job standards follow only the authenticated employee current primary assignment',async()=>{
 const f=fixture('RepeatableRead'),queries=[];f.tx.employee={findFirst:async({where})=>where.id==='employee'&&where.userId==='employee'?{id:'employee'}:null};
 f.tx.employmentAssignment={findFirst:async args=>{queries.push(args);return {positionId:'own-position'};}};
 f.tx.positionVersion={findFirst:async args=>{queries.push(args);return {positionId:'own-position',title:'Own job',orgUnitId:'own-org'};}};
 f.tx.orgUnitVersion={findFirst:async()=>({orgUnitId:'own-org'})};
 f.tx.positionProfileBinding.findFirst=async args=>{queries.push(args);return {id:'binding',positionId:'own-position',profileVersion:{jdVersion:{content:'Fixed personal JD'},requirements:[]}};};
 const self={...actor('employee'),roles:[]};const result=await f.service.self(self);assert.equal(result.position.id,'own-position');assert.equal(result.binding.profileVersion.jdVersion.content,'Fixed personal JD');assert.ok(queries.every(q=>q.where.tenantId==='tenant'));assert.equal(queries[0].where.employeeId,'employee');assert.equal(queries[0].where.kind,'PRIMARY');assert.equal(queries[0].where.cancelledAt,null);
 await assert.rejects(f.service.self({...self,employeeId:'someone-else'}),e=>e.getStatus()===404);
});
const {plainToInstance}=require('class-transformer');const {validate}=require('class-validator');
const {CreateJobProfileDto}=require(path.join(build,'people/job-profile.dto.js'));
test('profile DTO rejects injected nested fields, invalid UUIDs, oversized text and deeply shaped requirements',async()=>{
 for(const input of [{...content,requirements:[{...content.requirements[0],admin:true}]},{...content,responsibilities:'x'.repeat(4001)},{...content,jdVersionId:'foreign-non-uuid'},{...content,requirements:[{...content.requirements[0],targetLevel:{nested:3}}]}]) {const errors=await validate(plainToInstance(CreateJobProfileDto,input),{whitelist:true,forbidNonWhitelisted:true});assert.ok(errors.length);}
});
test('publishing revalidates competency and JD availability after submission',async()=>{
 const f=fixture();await f.service.create(actor(),content);await f.service.submit(actor(),'profile',{expectedVersion:1});f.tx.competency.findMany=async()=>[];await assert.rejects(f.service.decide(actor('reviewer'),'profile',{expectedVersion:2,decision:'APPROVED'}),e=>e.getStatus()===400);assert.equal(f.versions.length,0);
});
test('conditional writes and serializable conflicts cannot silently publish twice',async()=>{
 const f=fixture();await f.service.create(actor(),content);f.tx.jobProfile.updateMany=async()=>({count:0});await assert.rejects(f.service.submit(actor(),'profile',{expectedVersion:1}),e=>e.getStatus()===409);
 f.service.prisma={$transaction:async()=>{throw {code:'P2034'};}};await assert.rejects(f.service.create(actor(),content),e=>e.getStatus()===409);
});
test('profile review notes remain in audit evidence',async()=>{const f=fixture();await f.service.create(actor(),content);await f.service.submit(actor(),'profile',{expectedVersion:1});await f.service.decide(actor('reviewer'),'profile',{expectedVersion:2,decision:'REJECTED',note:'Clarify measurable responsibilities'});assert.ok(f.audits.some(row=>row.summary.includes('Clarify measurable responsibilities')));});
test('public profile readers see frozen published names and never unreviewed drafts or governance metadata',async()=>{
 const f=fixture();const published={id:'v',name:'Approved name',title:'Approved title',versionNo:1,requirements:[]};
 f.service.prisma.jobProfile={findMany:async()=>[{id:'published-profile',code:'P',name:'SECRET NAME',state:'DRAFT',draft:{title:'SECRET DRAFT'},reason:'SECRET REASON',requestedById:'author',reviewerId:'reviewer',versions:[published]},{id:'new-draft',code:'D',name:'SECRET NEW',state:'PENDING',draft:{title:'SECRET NEW DRAFT'},versions:[]}]};
 const reader={...actor(),roles:[role('organization.read','ORG_SUBTREE'),role('employees.read_private')]};
 const rows=await f.service.list(reader);assert.equal(rows.length,1);assert.equal(rows[0].name,'Approved name');assert.equal(rows[0].state,'PUBLISHED');for(const key of ['draft','reason','requestedById','reviewerId'])assert.ok(!(key in rows[0]));assert.ok(!JSON.stringify(rows).includes('SECRET'));
});
