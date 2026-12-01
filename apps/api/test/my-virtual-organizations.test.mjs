import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire, Module} from 'node:module';
import {existsSync,readFileSync} from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'test-entry.js'));require('reflect-metadata');
const source=new URL('../src/people/my-virtual-organizations.service.ts',import.meta.url);
let Service;
if(existsSync(source)) {
  const filename=path.join(build,'people/my-virtual-organizations.service.js'),mod=new Module(filename);
  mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));
  mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText,filename);
  Service=mod.exports.MyVirtualOrganizationsService;
}
const actor={tenantId:'tenant',userId:'user',employeeId:'self',roles:[],permissionCodes:[]};
function fixture(rows=[]) {
  assert.ok(Service,'MyVirtualOrganizationsService must exist');const calls=[];
  const tx={employmentAssignment:{findMany:async()=>[]},virtualOrgMembership:{findMany:async args=>{
    if(args.where.virtualOrg?.type==='PROJECT') return rows.filter(row=>row.virtualOrg.type==='PROJECT');
    calls.push(args);return rows;
  }}};
  return {calls,service:new Service({$transaction:async(fn,options)=>{assert.equal(options.isolationLevel,'RepeatableRead');return fn(tx);}})};
}
test('an unlinked account returns a distinct empty result without querying memberships',async()=>{
  const f=fixture();const result=await f.service.self({...actor,employeeId:null});
  assert.equal(result.linked,false);assert.deepEqual(result.items,[]);assert.equal(f.calls.length,0);
});
test('self query uses authenticated tenant and employee, active catalog and half-open membership interval',async()=>{
  const f=fixture();const result=await f.service.self(actor);const q=f.calls[0];const at=new Date(result.evaluatedAt);
  assert.deepEqual(q.where,{tenantId:'tenant',employeeId:'self',cancelledAt:null,validFrom:{lte:at},OR:[{validTo:null},{validTo:{gt:at}}],virtualOrg:{tenantId:'tenant',active:true}});
  assert.equal(result.linked,true);assert.equal(result.catalogMetadataScope,'CURRENT_CATALOG');
  assert.deepEqual(q.orderBy,[{validFrom:'desc'},{id:'asc'}]);
});
test('response is a whitelist and does not expose private membership reasons or other employee data',async()=>{
  const from=new Date('2026-01-01T00:00:00Z'),to=new Date('2027-01-01T00:00:00Z');
  const f=fixture([{id:'member',plannedFte:null,memberRole:'工程顾问',validFrom:from,validTo:to,reason:'private reason',employeeId:'self',tenantId:'tenant',virtualOrg:{id:'project',code:'P1',name:'研发项目',type:'PROJECT',active:true,secret:'private'}}]);
  const result=await f.service.self(actor);
  assert.deepEqual(result.items,[{id:'member',plannedFte:null,memberRole:'工程顾问',validFrom:from.toISOString(),validTo:to.toISOString(),organization:{id:'project',code:'P1',name:'研发项目',type:'PROJECT'}}]);
  assert.equal(JSON.stringify(result).includes('private'),false);
});
test('an open-ended membership is represented as null and no FTE or headcount is invented',async()=>{
  const f=fixture([{id:'member',plannedFte:null,memberRole:'委员',validFrom:new Date('2026-01-01T00:00:00Z'),validTo:null,virtualOrg:{id:'committee',code:'C1',name:'委员会',type:'COMMITTEE'}}]);
  const result=await f.service.self(actor);assert.equal(result.items[0].validTo,null);
  assert.equal('fte' in result.items[0],false);assert.equal('headcount' in result.items[0],false);
});
