const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const root=path.resolve(__dirname,'..');const deps=process.env.HR_ORG_TOOLS||'/tmp/hr-org-tools';const requireTool=createRequire(path.join(deps,'check.cjs'));
const doc=requireTool('js-yaml').load(fs.readFileSync(path.join(root,'packages/contracts/openapi.yaml'),'utf8'));
const operations=new Set();let refs=0,hasLeader=false;
function resolve(value){if(!value?.$ref)return value;return value.$ref.slice(2).split('/').reduce((node,key)=>node[key.replace(/~1/g,'/').replace(/~0/g,'~')],doc);}
function visit(value){if(!value||typeof value!=='object')return;for(const [key,item]of Object.entries(value)){if(key==='approverOrgLeader'&&item?.type==='boolean')hasLeader=true;if(key==='$ref'){assert.ok(item.startsWith('#/'));let node=doc;for(const part of item.slice(2).split('/')){node=node?.[part.replace(/~1/g,'/').replace(/~0/g,'~')];}assert.notEqual(node,undefined,`Unresolved ${item}`);refs++;}else visit(item);}}
visit(doc);
for(const [route,item]of Object.entries(doc.paths)){for(const [verb,operation]of Object.entries(item)){if(!['get','post','put','patch','delete'].includes(verb))continue;assert.ok(operation.operationId);assert.ok(!operations.has(operation.operationId),`Duplicate ${operation.operationId}`);operations.add(operation.operationId);for(const parameter of [...route.matchAll(/\{([^}]+)\}/g)].map(x=>x[1]))assert.ok([...(item.parameters||[]),...(operation.parameters||[])].map(resolve).some(p=>p.in==='path'&&p.name===parameter&&p.required),`Missing ${route} ${parameter}`);}}
for(const route of ['/organization/snapshot','/organization/changes','/organization/catalog','/organization/org-units/{id}/leaders','/organization/jds/{id}/versions'])assert.ok(doc.paths[route],route);
for(const route of ['/organization/job-profiles','/organization/jd-drafts','/organization/competencies','/organization/plans','/me/job-standards','/me/competency-assessments'])assert.ok(doc.paths[route],route);
assert.ok(doc.components.schemas.JdDraftRetireInput.required.includes('reason'));
assert.deepEqual(doc.components.schemas.OrganizationJDVersion.properties.state.enum,['PUBLISHED','RETIRED']);
assert.equal(doc.components.schemas.OrganizationPlanOperationInput.oneOf.length,6);
for(const path of ['/me/authorization','/users/{userId}/authorization','/me/authorization-events','/users/{userId}/authorization-events'])assert.ok(doc.paths[path],path);
assert.equal(doc.components.schemas.RoleInput.properties.fieldPolicies.minItems,2);
assert.equal(doc.components.schemas.CurrentAuthorizationView.properties.historicalReconstruction.const,false);
for(const path of ['/organization/type-rules','/organization/type-audit'])assert.ok(doc.paths[path],path);
assert.equal(doc.components.schemas.OrganizationTypeRulesView.properties.dimension.const,'ADMINISTRATIVE');
for(const path of ['/organization/identities','/organization/identities/{id}/versions'])assert.ok(doc.paths[path],path);
assert.ok(doc.components.schemas.OrganizationChangeInput.properties.kind.enum.includes('ORG_IDENTITY'));
assert.ok(doc.components.schemas.OrganizationSnapshotUnit.properties.legalEntity);
assert.ok(hasLeader,'Missing dynamic leader source');
console.log(`OpenAPI verified: ${Object.keys(doc.paths).length} paths, ${operations.size} unique operations, ${refs} references.`);
