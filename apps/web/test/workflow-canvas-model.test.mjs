import test from 'node:test';import assert from 'node:assert/strict';
import {reorderNodes,canvasPayload,canvasErrors,editorReducer,initialEditor} from '../components/workflow-canvas-model.ts';
const draft={name:'HC审批',baseVersion:2,nodes:[{id:'a',name:'部门审批',kind:'USER',targetId:'u'},{id:'b',name:'HR复核',kind:'ROLE',targetId:'r'}]};
test('canvas ordering produces contiguous executable steps with exactly one assignee source',()=>{const nodes=reorderNodes(draft.nodes,1,0);assert.equal(draft.nodes[0].id,'a');const p=canvasPayload({...draft,nodes});assert.equal(p.expectedVersion,2);assert.deepEqual(p.steps,[{stepOrder:1,name:'HR复核',approverRoleId:'r'},{stepOrder:2,name:'部门审批',approverUserId:'u'}]);});
test('workflow payload retains selected supported business type',()=>{assert.equal(canvasPayload(draft,'LEAVE_REQUEST').businessType,'LEAVE_REQUEST');});
test('incomplete and oversized canvases cannot publish',()=>{assert.ok(canvasErrors({...draft,nodes:[]}).length);assert.ok(canvasErrors({...draft,name:'  '}).length);assert.ok(canvasErrors({...draft,nodes:[{...draft.nodes[0],targetId:''}]}).length);assert.ok(canvasErrors({...draft,nodes:Array.from({length:21},(_,i)=>({...draft.nodes[0],id:String(i)}))}).length);});
test('undo and redo restore configuration without mutating previous states',()=>{const initial=initialEditor(draft);const changed=editorReducer(initial,{type:'edit',draft:{...draft,name:'新名称'}});const undone=editorReducer(changed,{type:'undo'});assert.equal(undone.present.name,'HC审批');assert.equal(editorReducer(undone,{type:'redo'}).present.name,'新名称');const loaded=editorReducer(changed,{type:'load',draft:{...draft,baseVersion:3}});assert.equal(loaded.past.length,0);assert.equal(loaded.present.baseVersion,3);});
test('organization leader node publishes a dynamic source without user or role ids',()=>{
 const dynamic={...draft,nodes:[{id:'leader',name:'组织负责人',kind:'ORG_LEADER',targetId:''}]};
 assert.deepEqual(canvasErrors(dynamic),[]);
 assert.deepEqual(canvasPayload(dynamic).steps,[{stepOrder:1,name:'组织负责人',approverOrgLeader:true}]);
});
test('unknown source and a dynamic source with a stale target cannot publish',()=>{
 assert.ok(canvasErrors({...draft,nodes:[{id:'invalid',name:'无效',kind:'UNKNOWN',targetId:'u'}]}).length);
 assert.ok(canvasErrors({...draft,nodes:[{id:'invalid',name:'无效',kind:'ORG_LEADER',targetId:'stale-user'}]}).length);
});
test('canvas errors follow the Portuguese UI',()=>{const errors=canvasErrors({...draft,nodes:[{...draft.nodes[0],targetId:''}]},'pt-BR');assert.ok(errors.some(e=>/Selecione o aprovador da etapa 1/.test(e)));assert.throws(()=>canvasPayload({...draft,nodes:[]},'HC_REQUEST','pt-BR'),/1 a 20 etapas/);});
