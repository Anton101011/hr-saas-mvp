import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const source = readFileSync(new URL('../components/org-routes/overview-model.ts', import.meta.url), 'utf8');
const model = await import(`data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source)).toString('base64')}`);
const units = [
 { id:'r', name:'集团', parentId:null, active:true, activeCount:2, directCount:3, subtreeCount:8, leadership:[], costCenterId:'cc1' },
 { id:'a', name:'研发', parentId:'r', active:true, activeCount:3, directCount:4, subtreeCount:5, leadership:[{id:'l',kind:'ACTING',holders:[{fullName:'李明'}]}], costCenterId:'cc1' },
 { id:'b', name:'平台', parentId:'a', active:true, activeCount:1, directCount:1, subtreeCount:1, leadership:[], costCenterId:null },
 { id:'x', name:'停用', parentId:null, active:false, activeCount:0, directCount:0, subtreeCount:0, leadership:[], costCenterId:null },
];
const snapshot = { units, positions:[{costCenterId:'cc2'},{costCenterId:'cc1'}] };
test('cards count active units, direct ACTIVE people, unique bound centers and acting bindings', () => {
 assert.deepEqual(model.overviewMetrics(snapshot), {activeUnits:3,headcount:6,costCenters:2,actingLeaders:1});
});
test('name search retains matching nodes and ancestors but excludes unrelated descendants', () => {
 assert.deepEqual(model.searchUnits(units, [], '研发').map(u=>u.id), ['r','a']);
 assert.deepEqual(model.searchUnits(units, [], '平台').map(u=>u.id), ['r','a','b']);
 assert.deepEqual(model.searchUnits(units, [], 'unknown'), []);
});
test('cost center search matches code or name case-insensitively and retains ancestors', () => {
 const centers=[{id:'cc1',code:'RD-001',name:'研发成本'}];
 assert.deepEqual(model.searchUnits(units, centers, 'rd-001').map(u=>u.id), ['r','a']);
 assert.deepEqual(model.searchUnits(units, centers, '研发成本').map(u=>u.id), ['r','a']);
});
