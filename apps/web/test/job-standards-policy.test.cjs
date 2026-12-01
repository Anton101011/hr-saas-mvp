const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ts=require('../../../node_modules/typescript');
require.extensions['.ts']=(module,filename)=>module._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,filename);
const filename=path.resolve(__dirname,'../components/organization/job-standards-policy.ts');
const policy=fs.existsSync(filename)?require(filename):{};
const competencies=[{id:'c1',name:'沟通',maxLevel:5,active:true},{id:'c2',name:'分析',maxLevel:4,active:true}];
const draft={code:'P1',name:'研发画像',title:'研发工程师',responsibilities:'开发和交付',qualifications:'相关岗位经验',reason:'建立岗位标准',requirements:[{competencyId:'c1',targetLevel:3,weight:60,required:true},{competencyId:'c2',targetLevel:2,weight:40,required:false}]};
test('profile requirements accept a total of 100 or no competency requirements',()=>{
 assert.equal(policy.validateProfileDraft?.(draft,competencies),null);
 assert.equal(policy.validateProfileDraft({...draft,requirements:[]},competencies),null);
});
test('weights, duplicate competencies and competency scales are validated before POST',()=>{
 assert.match(policy.validateProfileDraft?.({...draft,requirements:[{...draft.requirements[0],weight:99}]},competencies)||'',/100/);
 assert.match(policy.validateProfileDraft({...draft,requirements:[{...draft.requirements[0],weight:50},{...draft.requirements[0],weight:50}]},competencies),/重复/);
 assert.match(policy.validateProfileDraft({...draft,requirements:[{...draft.requirements[0],weight:100,targetLevel:6}]},competencies),/等级/);
});
test('authors cannot approve their own pending drafts and only pending drafts are reviewable',()=>{
 assert.equal(policy.canReviewStandard?.({state:'PENDING',requestedById:'self'},'self',true),false);
 assert.equal(policy.canReviewStandard({state:'PENDING',requestedById:'other'},'self',true),true);
 assert.equal(policy.canReviewStandard({state:'DRAFT',requestedById:'other'},'self',true),false);
 assert.equal(policy.canReviewStandard({state:'PENDING',requestedById:'other'},'self',false),false);
});
test('published immutable JD versions are the only versions available for profile binding',()=>{
 const versions=[{id:'published',publishedAt:'2026-10-29Z',state:'PUBLISHED'},{id:'draft',publishedAt:null,state:'DRAFT'},{id:'retired',publishedAt:'2026-01-01Z',state:'RETIRED'},{id:'unclassified',publishedAt:'2026-10-29Z'}];
 assert.deepEqual(policy.publishedJDVersions?.(versions),[versions[0]]);
});
test('profile bodies preserve editable fields and do not serialize private employee data',()=>{
 const result=policy.profileRequestBody?.({...draft,salary:999999,employeeId:'private'},3);
 const {code,...editable}=draft;assert.deepEqual(result,{...editable,expectedVersion:3});
 assert.equal(policy.profileRequestBody(draft).code,'P1');
});
test('profile requirements reject fractional weights and API-length overflow before POST',()=>{assert.match(policy.validateProfileDraft({...draft,requirements:[{...draft.requirements[0],weight:50.5},{...draft.requirements[1],weight:49.5}]},competencies),/整数/);assert.match(policy.validateProfileDraft({...draft,responsibilities:'x'.repeat(4001)},competencies),/4000/);});
