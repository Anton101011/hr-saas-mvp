import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const source = readFileSync(new URL('../components/org-routes/department-model.ts', import.meta.url), 'utf8');
const model = await import(`data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source)).toString('base64')}`);
test('snapshot date caps today at now and resolves past dates at local end of day', () => {
 const now = new Date(2026, 9, 28, 12, 30);
 assert.equal(model.departmentAsOf('2026-10-28', now), now.toISOString());
 assert.equal(model.departmentAsOf('2026-10-27', now), new Date(2026,9,27,23,59,59,999).toISOString());
});
test('parent hierarchy blocks self and every descendant', () => {
 const units=[{id:'a',parentId:null,name:'A',code:'A'},{id:'b',parentId:'a',name:'B',code:'B'},{id:'c',parentId:'b',name:'C',code:'C'}];
 assert.deepEqual([...model.blockedParents(units,'a')],['a','b','c']);
});
test('Chinese headers map into department fields and normalize types', () => {
 const result=model.parseDepartmentRows([['组织编码','组织名称','上级编码','类型'],['RD','研发','ROOT','部门']],['ROOT']);
 assert.deepEqual(result[0].row,{code:'RD',name:'研发',parentCode:'ROOT',type:'DEPARTMENT'});
 assert.deepEqual(result[0].errors,[]);
});
test('the Portuguese template round-trips and reports Portuguese row errors', () => {
 const headers=model.departmentTemplateHeaders('pt-BR');
 const result=model.parseDepartmentRows([headers,['RD','Pesquisa','ROOT','Departamento','',''],['RD','Pesquisa 2','','Equipe','','']],['ROOT'],[],'pt-BR');
 assert.deepEqual(result[0].row,{code:'RD',name:'Pesquisa',parentCode:'ROOT',type:'DEPARTMENT'});
 assert.equal(result[1].row.type,'TEAM');
 assert.ok(result[0].errors.includes('Código de unidade repetido'));
 assert.throws(()=>model.parseDepartmentRows([headers],[],[],'pt-BR'),/ao menos uma linha/);
});
test('duplicate codes, missing parents and cycles produce row errors before any write', () => {
 const result=model.parseDepartmentRows([['orgCode','orgName','parentCode'],['A','a','B'],['B','b','A'],['B','b','missing']]);
 assert.ok(result.every(r=>r.errors.length));
 assert.ok(result[0].errors.some(e=>e.includes('循环')));
 assert.ok(result[2].errors.some(e=>e.includes('重复')));
 assert.ok(result[2].errors.some(e=>e.includes('不存在')));
});
test('invalid dates and unknown types are rejected and whole input cap is enforced',()=>{
 assert.ok(model.parseDepartmentRows([['orgCode','orgName','effectiveAt','type'],['A','a','nonsense','unknown']])[0].errors.length===2);
 assert.throws(()=>model.parseDepartmentRows([['orgCode','orgName'],...Array.from({length:201},(_,i)=>[String(i),'a'])]),/200/);
});
test('editing only metadata leaves current and scheduled leader bindings untouched',()=>{
 const current={primaryPositionId:'p',actingPositionId:'a',actingValidTo:'2030-01-01T00:00:00.000Z'};
 assert.deepEqual(model.departmentLeaderPatch(current,{...current}),{});
 assert.deepEqual(model.departmentLeaderPatch(current,{...current,primaryPositionId:null}),{primaryPositionId:null});
 assert.deepEqual(model.departmentLeaderPatch(current,{...current,actingPositionId:null,actingValidTo:null}),{actingPositionId:null});
});
