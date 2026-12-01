import test from 'node:test';
import assert from 'node:assert/strict';
import { chartLayout } from '../../../web/organization-chart.js';
const nodes=[{id:'root',parentId:null},{id:'child',parentId:'root'},{id:'leaf',parentId:'child'}];
test('collapsed descendants are hidden instead of appearing as additional roots',()=>{
 assert.deepEqual(chartLayout(nodes,false,new Set(['root'])).nodes.map(n=>n.id),['root']);
});
test('chart orientation moves child on the correct axis and supports detached partial roots',()=>{
 const v=chartLayout(nodes),h=chartLayout(nodes,true);
 const root=v.nodes.find(n=>n.id==='root'),child=v.nodes.find(n=>n.id==='child');
 assert.equal(root.x,child.x);assert.ok(child.y>root.y);
 assert.ok(h.nodes.find(n=>n.id==='child').x>h.nodes.find(n=>n.id==='root').x);
 assert.equal(chartLayout(nodes.slice(1)).nodes.length,2);
});
