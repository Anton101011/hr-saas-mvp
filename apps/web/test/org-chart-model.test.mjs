import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const source = readFileSync(new URL('../components/org-routes/chart-model.ts', import.meta.url), 'utf8').replace(/^import type .*;\n/gm, '');
const model = await import(`data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source)).toString('base64')}`);
const node = (id,parentId,orgType,hierarchyLabel,extra={}) => ({id,parentId,orgType,hierarchyLabel,name:id,code:id.toUpperCase(),treeDepth:1,departmentDepth:null,departmentBandDepth:0,approvedHc:12,onPostCount:9,occupiedHc:10,contextOnly:false,hasChildren:true,...extra});
const nodes=[node('bu',null,'BUSINESS_UNIT','BU'),node('co','bu','COMPANY','公司'),node('d1','co','DEPARTMENT','一级部门',{departmentDepth:1}),node('d2','d1','DEPARTMENT','二级部门',{departmentDepth:2,approvedHc:null}),node('other',null,'COMPANY','公司')];
test('scope options preserve actual BU above company and type filtering keeps paths',()=>{
 const options=model.scopeOptions(nodes,'COMPANY');
 assert.equal(options[0].value,'bu'); assert.equal(options[0].selectable,false);
 assert.equal(options[0].children[0].value,'co'); assert.equal(options[0].children[0].selectable,true);
 assert.match(options[0].children[0].title,/公司/);
});
test('search retains real ancestors as context without changing matched metrics',()=>{
 const result=model.searchChartNodes(nodes,'D2');
 assert.deepEqual(result.map(n=>n.id),['bu','co','d1','d2']);
 assert.equal(result[0].contextOnly,true); assert.equal(result[3].contextOnly,false);
 assert.equal(result[3].onPostCount,9); assert.equal(result[3].parentId,'d1');
});
test('four field labels distinguish zero and missing and never show path metrics',()=>{
 assert.match(model.nodeLabel({...nodes[3],approvedHc:0}), /核定编制 0 人/);
 assert.match(model.nodeLabel(nodes[3]), /在岗 9 人/);
 assert.match(model.nodeLabel(nodes[3]),/核定编制 —/);
 assert.equal(model.nodeLabel({...nodes[3],contextOnly:true}),'d2\n二级部门');
});
test('forest grouping is visual only and collapsing never promotes descendants',()=>{
 const tree=model.buildChartTree(nodes,new Set(['co']));
 assert.equal(tree.synthetic,true); assert.equal(tree.name,'组织视图分组');
 assert.equal(tree.children[0].children[0].children.length,0);
 assert.equal(tree.children[0].children[0].collapsed,true);
 assert.match(tree.children[0].children[0].name,/^＋ /);
 assert.equal(model.buildChartTree([]),null);
});
test('export sizes leave room for all four lines in both orientations',()=>{
 const tree=model.buildChartTree(nodes);
 assert.ok(model.chartDimensions(tree,'vertical').height>=5*170);
 assert.ok(model.chartDimensions(tree,'horizontal').width>=5*280);
});

test('search and layout do not mutate response metrics, parents or hierarchy labels',()=>{
 const before=structuredClone(nodes);
 model.buildChartTree(model.searchChartNodes(nodes,'d2'),new Set(['co']));
 assert.deepEqual(nodes,before);
 const scoped=model.buildChartTree(nodes.slice(3,4));
 assert.match(scoped.name,/二级部门/);
 assert.equal(scoped.id,'d2');
});

test('cost-center search preserves paths without adding fields to chart labels',()=>{
 const result=model.searchChartNodes(nodes.map(n=>n.id==='d2'?{...n,costCenterCode:'RD-001',costCenterName:'研发成本'}:n),'rd-001');
 assert.deepEqual(result.map(n=>n.id),['bu','co','d1','d2']);assert.doesNotMatch(model.nodeLabel(result.at(-1)),/RD-001|研发成本/);
 assert.equal(model.searchChartNodes([{...nodes[3],costCenterName:'研发成本'}],'研发成本').length,1);
});
test('planning node exposes grades and distinct actual vs pipeline over-HC',()=>{
 const value={...nodes[3],approvedHc:5,onPostCount:3,occupiedHc:7,reservedHc:1,pendingHc:1,overHc:2,budgetOverHc:4,gradeSummary:[{gradeId:'g4',code:'P4',name:'高级专员',rank:4,positionCount:2}],ungradedPositionCount:1};
 const text=model.nodeLabel(value);assert.match(text,/职级 P4/);assert.match(text,/未配置 1/);assert.match(text,/超编 2 HC/);assert.match(text,/预算超额 4 HC/);assert.match(text,/占编 7 HC/);
 assert.doesNotMatch(model.nodeLabel({...value,contextOnly:true}),/职级|预算|HC/);
});
test('organization chart labels follow Brazilian Portuguese while preserving context-only privacy',()=>{
 const value={...nodes[3],gradeSummary:[{code:'P4'}],ungradedPositionCount:1};
 assert.match(model.nodeLabel(value,'pt-BR'),/Nível do cargo P4/);
 assert.match(model.nodeLabel(value,'pt-BR'),/Pessoal ativo 9 pessoas/);
 assert.equal(model.nodeLabel({...value,contextOnly:true},'pt-BR'),'d2\n二级部门');
 assert.equal(model.buildChartTree(nodes,new Set(),'pt-BR').name,'Agrupamento do organograma');
});
test('zoom style scales glyphs and line boxes by the same viewport ratio',()=>{
 const half=model.chartZoomStyles(50),twice=model.chartZoomStyles(200);
 assert.equal(half.label.fontSize,6.5);assert.equal(twice.label.fontSize,26);assert.equal(twice.label.lineHeight/half.label.lineHeight,4);assert.equal(twice.label.width/half.label.width,4);
});
