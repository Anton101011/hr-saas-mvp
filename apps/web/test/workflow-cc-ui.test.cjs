const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { Module } = require('node:module');
const ts = require('../../../node_modules/typescript');
function load(relative) {
  const filename = path.resolve(__dirname, relative);
  const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename);
  return mod.exports;
}
function nodes(n) { return !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodes) : typeof n.type === 'function' ? nodes(n.type(n.props)) : [n, ...nodes(n.props?.children)]; }
const { WorkflowCcEditor } = load('../components/WorkflowCcEditor.tsx');
const { canvasPayload } = load('../components/workflow-canvas-model.ts');
const draft = { name: 'Leave', baseVersion: 1, nodes: [{ id: 'n', name: 'Boss', kind: 'USER', targetId: 'boss' }], ccUserIds: ['u1'] };
const accounts = [{ id: 'u1', displayName: 'Ana', email: 'a@x' }, { id: 'u2', displayName: 'Bia', email: 'b@x' }];
const roles = [{ id: 'hr', name: 'HR', active: true, dataScope: 'TENANT' }, { id: 'emp', name: 'Employee', active: true, dataScope: 'SELF' }, { id: 'old', name: 'Old', active: false, dataScope: 'TENANT' }];
const render = (props = {}) => { const edits = []; return { edits, all: nodes(WorkflowCcEditor({ draft, edit: next => edits.push(next), editable: true, accounts, roles, label: zh => zh, ...props })) }; };

test('carbon copy editor sets supervisor, roles and people, and the payload carries them', () => {
  const { all, edits } = render();
  all.find(n => n.props.type === 'checkbox').props.onChange({ target: { checked: true } });
  const [roleSelect, userSelect] = all.filter(n => n.type === 'select');
  assert.deepEqual(nodes(roleSelect).filter(n => n.type === 'option').map(n => n.props.value), ['', 'hr'], 'self-scope and inactive roles are not offered');
  assert.deepEqual(nodes(userSelect).filter(n => n.type === 'option').map(n => n.props.value), ['', 'u2'], 'a chosen person is not offered twice');
  roleSelect.props.onChange({ target: { value: 'hr' } }); userSelect.props.onChange({ target: { value: 'u2' } });
  all.find(n => n.type === 'button').props.onClick();
  assert.deepEqual(edits.map(e => [e.ccSupervisor, e.ccRoleIds, e.ccUserIds]), [[true, undefined, ['u1']], [undefined, ['hr'], ['u1']], [undefined, undefined, ['u1', 'u2']], [undefined, undefined, []]]);
  const payload = canvasPayload({ ...draft, ccSupervisor: true, ccRoleIds: ['hr'] });
  assert.deepEqual([payload.ccUserIds, payload.ccRoleIds, payload.ccSupervisor], [['u1'], ['hr'], true]);
  assert.equal(canvasPayload({ ...draft, ccUserIds: undefined }).ccSupervisor, false);
});

test('without edit or list permission the controls are disabled but existing copies stay visible', () => {
  const { all } = render({ editable: false, accounts: null, roles: null });
  assert.ok(all.filter(n => ['select', 'button', 'input'].includes(n.type)).every(n => n.props.disabled));
  assert.equal(all.filter(n => n.props.className === 'chip').length, 1);
});
