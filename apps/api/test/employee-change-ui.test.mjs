import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url), ts = require('typescript');
const reactRequire = createRequire(new URL('../../web/package.json', import.meta.url));
const React = reactRequire('react');
for (const extension of ['.ts', '.tsx']) require.extensions[extension] = (module, filename) => module._compile(ts.transpileModule(readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, filename);
function harness(seeds = []) {
 const values = [...seeds], refs = []; let index = 0, refIndex = 0;
 return { reset() { index = 0; refIndex = 0; }, react: { ...React, useEffect() {}, useMemo: factory => factory(), useCallback: fn => fn, useRef(initial) { const i = refIndex++; refs[i] ||= { current: initial }; return refs[i]; }, useState(initial) { const i = index++; if (!(i in values)) values[i] = initial; return [values[i], value => values[i] = typeof value === 'function' ? value(values[i]) : value]; } } };
}
function load(relative, overrides = {}) {
 const filename = path.resolve(import.meta.dirname, relative);
 if (!existsSync(filename)) return { EmployeeChangeRequests: () => null };
 const compiled = new Module(filename); compiled.filename = filename; compiled.paths = Module._nodeModulePaths(path.dirname(filename));
 const mocks = { ...overrides, './i18n/LocaleProvider': overrides['./i18n/LocaleProvider'] ?? { useLocale: () => ({ locale: 'zh-CN' }) }, '../src/i18n': overrides['../src/i18n'] ?? { useLocale: () => ({ locale: 'zh-CN' }) } };
 const original = compiled.require.bind(compiled); compiled.require = name => mocks[name] ?? original(name);
 compiled._compile(ts.transpileModule(readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, filename);
 return compiled.exports;
}
function nodes(element) {
 if (!element || typeof element !== 'object') return [];
 if (Array.isArray(element)) return element.flatMap(nodes);
 if (typeof element.type === 'function') return nodes(element.type(element.props));
 return [element, ...nodes(element.props?.children)];
}
const text = element => element == null || typeof element === 'boolean' ? '' : Array.isArray(element) ? element.map(text).join('') : typeof element !== 'object' ? String(element) : typeof element.type === 'function' ? text(element.type(element.props)) : text(element.props?.children);
const task = { id: 'task', status: 'PENDING', instance: { businessType: 'EMPLOYEE_TRANSFER', requesterUserId: 'other', submittedAt: '2026-10-29Z' } };
const employee = { id: 'e', fullName: '王同事', employeeNo: 'E1', status: 'ACTIVE', positionId: 'old', position: { title: '原岗位' } };
const business = { employee, reason: '团队调整', before: { positionTitle: '原岗位', salary: 999999 }, after: { targetPositionId: 'new', targetPositionTitle: '新岗位', workloadFte: 0.5, hcUnits: 1, status: 'PENDING', salary: 888888 } };
const positions = [{ id: 'new', title: '新岗位', code: 'NEW', orgUnitId: 'o', active: true }];
const rows = [{ id: 'r', type: 'TRANSFER', employee, before: business.before, after: business.after, reason: '团队调整', workflow: { status: 'PENDING', submittedAt: '2026-10-29Z' } }];
const native = Object.fromEntries(['Modal', 'RefreshControl', 'ScrollView', 'Text', 'TextInput', 'View'].map(name => [name, name]));
const ui = { Action: ({ title, ...props }) => React.createElement('button', props, title), RemoteStatus: () => null, ui: {} };
const can = permission => ['employees.read', 'employees.transfer', 'employees.separate', 'organization.read', 'workflows.tasks.read_self', 'workflows.tasks.decide'].includes(permission);
function dataFor(url) { return url?.startsWith('/employees?') ? { items: [employee], total: 1 } : url === '/positions' ? positions : url === '/employee-change-requests' ? rows : url?.startsWith('/workflow-tasks/') ? { task, requesterName: 'HR', business } : [task]; }
const remote = url => ({ data: url ? dataFor(url) : null, loading: false, error: '', reload() {} });
test('web HR application shows safe before/after and submits a transfer request', async () => {
 const h = harness(), calls = [];
 const api = async (...args) => { calls.push(args); return {}; };
 const { EmployeeChangeRequests } = load('../../web/components/EmployeeChangeRequests.tsx', { react: h.react, './workspace-api': { useWorkspaceData: (_api, url) => remote(url) } });
 const render = () => { h.reset(); return EmployeeChangeRequests({ api, mutate: fn => fn(), busy: false, can }); };
 let tree = render();
 assert.match(text(tree), /异动申请/); assert.match(text(tree), /原岗位/); assert.match(text(tree), /新岗位/); assert.doesNotMatch(text(tree), /999999|888888|salary/);
 const select = label => nodes(tree).find(n => n.type === 'select' && n.props['aria-label'] === label);
 select('异动员工').props.onChange({ target: { value: 'e' } }); tree = render();
 select('目标岗位').props.onChange({ target: { value: 'new' } }); tree = render();
 const original = globalThis.FormData; globalThis.FormData = class { constructor() { return new Map([['reason', '团队调整'], ['workloadFte', '0.5'], ['hcUnits', '1']]); } };
 let reset = false;
 try { await nodes(tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {}, currentTarget: { reset() { reset = true; } } }); } finally { globalThis.FormData = original; }
 assert.equal(reset, true);
 assert.deepEqual(calls[0], ['/employees/e/change-requests', 'POST', { type: 'TRANSFER', targetPositionId: 'new', reason: '团队调整', workloadFte: 0.5, hcUnits: 1 }]);
});
test('web application stays hidden from an employee without HR change permission', () => {
 const h = harness(), paths = [];
 const { EmployeeChangeRequests } = load('../../web/components/EmployeeChangeRequests.tsx', { react: h.react, './workspace-api': { useWorkspaceData: (_api, url) => { paths.push(url); return remote(null); } } });
 const tree = EmployeeChangeRequests({ api: async () => {}, mutate: fn => fn(), busy: false, can: () => false });
 assert.equal(text(tree), ''); assert.ok(paths.every(url => !url));
});
test('web transfer approvals are executable and compare safe human-readable fields', () => {
 const h = harness(['PENDING', 0, 'task', '']);
 const { ApprovalCenter } = load('../../web/components/ApprovalCenter.tsx', { react: h.react, './EmployeeChangeRequests': { EmployeeChangeRequests: () => null }, './workspace-api': { useWorkspaceData: (_api, url) => remote(url) } });
 const tree = ApprovalCenter({ api: async () => {}, mutate: fn => fn(), busy: false, can });
 assert.match(text(tree), /批准申请/); assert.match(text(tree), /原岗位/); assert.match(text(tree), /新岗位/); assert.doesNotMatch(text(tree), /999999|888888|尚未支持联动/);
 const approve = nodes(tree).find(n => n.type === 'button' && text(n) === '批准申请'); assert.equal(approve.props.disabled, false);
});
test('iOS transfer approvals can execute and format nested changes without leaking salary', () => {
 const h = harness([task, '', false, '']);
 const { ApprovalScreen } = load('../../mobile/components/ApprovalScreen.tsx', { react: h.react, 'react-native': { ...native, Alert: { alert() {} } }, '../src/ui': ui, '../src/session': { useSession: () => ({ context: { permissionCodes: ['workflows.tasks.read_self', 'workflows.tasks.decide', 'employees.transfer'], user: { id: 'reviewer' } }, refreshContext: async () => {}, api: {} }) }, '../src/use-remote': { useRemote: remote } });
 const tree = ApprovalScreen({});
 assert.match(text(tree), /原岗位/); assert.match(text(tree), /新岗位/); assert.doesNotMatch(text(tree), /999999|888888|仍在迁移/);
 assert.equal(nodes(tree).find(n => n.type === 'button' && text(n) === '批准').props.disabled, false);
});
test('iOS HR submits a request through the employee service without executing an immediate mutation', async () => {
 const h = harness(), calls = [];
 const { EmployeeChangeRequests } = load('../../mobile/components/EmployeeChangeRequests.tsx', { react: h.react, 'react-native': native, '../src/ui': ui, '../src/session': { useSession: () => ({ context: { permissionCodes: ['employees.read', 'employees.transfer', 'employees.separate', 'organization.read'] }, api: { request: async (...args) => { calls.push(args); } } }) }, '../src/use-remote': { useRemote: remote } });
 const render = () => { h.reset(); return EmployeeChangeRequests(); };
 let tree = render(); assert.match(text(tree), /异动申请/);
 nodes(tree).find(n => n.type === 'button' && text(n) === '选择 E1 · 王同事').props.onPress(); tree = render();
 nodes(tree).find(n => n.type === 'button' && text(n) === 'NEW · 新岗位').props.onPress(); tree = render();
 for (const [label, value] of [['异动原因', '团队调整'], ['调岗工作量 FTE', '0.5'], ['调岗占编 HC', '1']]) { nodes(tree).find(n => n.type === 'TextInput' && n.props.accessibilityLabel === label).props.onChangeText(value); tree = render(); }
 await nodes(tree).find(n => n.type === 'button' && text(n) === '提交异动审批').props.onPress();
 assert.equal(calls[0][0], '/employees/e/change-requests'); assert.deepEqual(JSON.parse(calls[0][1].body), { type: 'TRANSFER', targetPositionId: 'new', reason: '团队调整', workloadFte: 0.5, hcUnits: 1 });
 assert.doesNotMatch(text(tree), /999999|888888/);
});
test('web separation form submits only the schema-supported separation type', async () => {
 const h = harness(), calls = [];
 const { EmployeeChangeRequests } = load('../../web/components/EmployeeChangeRequests.tsx', { react: h.react, './workspace-api': { useWorkspaceData: (_api, url) => remote(url) } });
 const render = () => { h.reset(); return EmployeeChangeRequests({ api: async (...args) => { calls.push(args); }, mutate: fn => fn(), busy: false, can }); };
 let tree = render();
 nodes(tree).find(n => n.type === 'select' && n.props['aria-label'] === '异动员工').props.onChange({ target: { value: 'e' } }); tree = render();
 nodes(tree).find(n => n.type === 'select' && n.props['aria-label'] === '异动类型').props.onChange({ target: { value: 'SEPARATION' } }); tree = render();
 const separation = nodes(tree).find(n => n.type === 'select' && n.props.name === 'separationType');
 assert.deepEqual(nodes(separation).filter(n => n.type === 'option').map(n => n.props.value), ['VOLUNTARY', 'INVOLUNTARY', 'OTHER']);
 const original = globalThis.FormData; globalThis.FormData = class { constructor() { return new Map([['reason', '主动离职'], ['separationType', 'VOLUNTARY']]); } };
 try { await nodes(tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {}, currentTarget: { reset() {} } }); } finally { globalThis.FormData = original; }
 assert.deepEqual(calls[0], ['/employees/e/change-requests', 'POST', { type: 'SEPARATION', separationType: 'VOLUNTARY', reason: '主动离职' }]);
});
test('web rejects invalid FTE before sending an application', async () => {
 const h = harness(), calls = [];
 const { EmployeeChangeRequests } = load('../../web/components/EmployeeChangeRequests.tsx', { react: h.react, './workspace-api': { useWorkspaceData: (_api, url) => remote(url) } });
 const render = () => { h.reset(); return EmployeeChangeRequests({ api: async (...args) => calls.push(args), mutate: fn => fn(), busy: false, can }); };
 let tree = render();
 nodes(tree).find(n => n.type === 'select' && n.props['aria-label'] === '异动员工').props.onChange({ target: { value: 'e' } }); tree = render();
 nodes(tree).find(n => n.type === 'select' && n.props['aria-label'] === '目标岗位').props.onChange({ target: { value: 'new' } }); tree = render();
 const original = globalThis.FormData; globalThis.FormData = class { constructor() { return new Map([['reason', '团队调整'], ['workloadFte', '0'], ['hcUnits', '1']]); } };
 try { await nodes(tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {}, currentTarget: { reset() {} } }); } finally { globalThis.FormData = original; }
 assert.equal(calls.length, 0); assert.match(text(render()), /工作量须大于 0/);
});
test('mobile employment entry is available only to HR change permissions', () => {
 for (const permitted of [true, false]) {
  const h = harness();
  const { EmploymentScreen } = load('../../mobile/components/EmploymentScreen.tsx', { react: h.react, 'react-native': native, '../src/ui': ui, './EmployeeChangeRequests': { EmployeeChangeRequests: () => React.createElement('span', null, 'HR异动入口') }, '../src/session': { useSession: () => ({ context: { permissionCodes: permitted ? ['employees.transfer'] : [], grants: [] } }) }, '../src/use-remote': { useRemote: () => remote(null) } });
  assert.equal(text(EmploymentScreen()).includes('HR异动入口'), permitted);
 }
});
test('mobile transfer approval remains disabled without the business permission', () => {
 const h = harness([task, '', false, '']);
 const { ApprovalScreen } = load('../../mobile/components/ApprovalScreen.tsx', { react: h.react, 'react-native': { ...native, Alert: { alert() {} } }, '../src/ui': ui, '../src/session': { useSession: () => ({ context: { permissionCodes: ['workflows.tasks.read_self', 'workflows.tasks.decide'], user: { id: 'reviewer' } }, refreshContext: async () => {}, api: {} }) }, '../src/use-remote': { useRemote: remote } });
 assert.equal(nodes(ApprovalScreen({})).find(n => n.type === 'button' && text(n) === '批准').props.disabled, true);
});
test('web request records refresh after an approval decision', () => {
 const h = harness(), observed = [];
 const { EmployeeChangeRequests } = load('../../web/components/EmployeeChangeRequests.tsx', { react: h.react, './workspace-api': { useWorkspaceData: (_api, url, revision) => { observed.push([url, revision]); return remote(url); } } });
 EmployeeChangeRequests({ api: async () => {}, mutate: fn => fn(), busy: false, can, refreshKey: 3 });
 assert.equal(observed.find(([url]) => url === '/employee-change-requests')[1], 3);
});

test('pending request never displays its submission date as an effective date and reason matches API limit', () => {
 const h=harness();
 const {EmployeeChangeRequests}=load('../../web/components/EmployeeChangeRequests.tsx',{react:h.react,'./workspace-api':{useWorkspaceData:(_api,url)=>url==='/employee-change-requests'?{...remote(url),data:[{...rows[0],effectiveOn:'2026-10-29T00:00:00Z'}]}:remote(url)}});
 const tree=EmployeeChangeRequests({api:async()=>{},mutate:fn=>fn(),busy:false,can});
 assert.equal(nodes(tree).find(n=>n.type==='textarea'&&n.props.name==='reason').props.maxLength,500);
 assert.doesNotMatch(text(tree),/生效：/);
 assert.match(text(tree),/待审批通过后生效/);
});
