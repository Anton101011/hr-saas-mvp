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
const modelUrl = `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source)).toString('base64')}`;
const mockSource = readFileSync(new URL('../components/org-routes/mock-api.ts', import.meta.url), 'utf8').replace("'./overview-model'", JSON.stringify(modelUrl));
const mock = await import(`data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(mockSource)).toString('base64')}`);
test('mock exposes route-compatible reads and coherent card data without mutating shared fixtures', async () => {
 const api=mock.createOrganizationMockApi();
 const snapshot=await api('/organization/snapshot?asOf=2026-10-28');
 const centers=await api('/cost-centers');
 assert.equal(centers.length,2);
 assert.deepEqual(model.overviewMetrics(snapshot),{activeUnits:4,headcount:18,costCenters:2,actingLeaders:1});
 assert.deepEqual(mock.organizationOverviewMockCards,model.overviewMetrics(snapshot));
 snapshot.units[0].name='changed';
 assert.equal((await api('/organization/snapshot')).units[0].name,'星河科技集团');
 await assert.rejects(api('/unknown'),/未定义/);
 await assert.rejects(api('/organization/snapshot','POST'),/仅支持读取/);
});

test('mock chart keeps absolute levels, context-only ancestors and complete scope metrics', async () => {
 const api=mock.createOrganizationMockApi();
 const full=await api('/organization/chart?asOf=2026-10-28T00:00:00Z');
 const scoped=await api('/organization/chart?rootId=platform&maxDepartmentDepth=1');
 assert.equal(full.summary.onPostCount,18);
 assert.equal(scoped.nodes.find(n=>n.id==='platform').hierarchyLabel,'二级部门');
 assert.equal(scoped.nodes.find(n=>n.id==='platform').onPostCount,5);
 assert.ok(scoped.nodes.filter(n=>n.contextOnly).every(n=>n.approvedHc===null&&n.onPostCount===null));
 assert.equal((await api('/organization/chart?capacityMode=POSITION_ROLLUP')).summary.approvedHc,0);
 assert.ok(full.nodes.every(n=>!('leadership' in n)&&!('directCount' in n)));
 await assert.rejects(api('/organization/chart?rootId=missing'),/不存在/);
});
