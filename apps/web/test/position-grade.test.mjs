import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, Module } from 'node:module';
const require = createRequire(process.env.HR_WEB_TOOLS ? `${process.env.HR_WEB_TOOLS}/package.json` : new URL('../package.json', import.meta.url));
const ts = process.env.HR_WEB_TOOLS ? require('typescript') : createRequire(import.meta.url)('../../../node_modules/typescript');
const source = readFileSync(new URL('../components/PositionScreen.tsx', import.meta.url), 'utf8');
function screen() {
  const grades = [{ id: 'active', code: 'G5', name: 'Senior', active: true }, { id: 'inactive', code: 'G4', name: 'Retired', active: false }];
  const requests = [];
  const mod = new Module('position-screen');
  mod.require = id => id === 'react' ? { useState: value => [value, () => {}] } : id === './i18n/LocaleProvider' ? { useLocale: () => ({ locale: 'zh-CN' }) } : id === './workspace-api' ? {
    formData: event => event.data,
    useWorkspaceData: (_api, route) => ({ data: route === '/positions' ? [{ id: 'p', title: 'Engineer', code: 'P1', gradeId: 'inactive' }] : route === '/organization/catalog' ? { grades } : [], loading: false, error: '' }),
  } : require(id);
  mod._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText, 'position-screen.js');
  const root = mod.exports.PositionScreen({ api: async (...args) => { requests.push(args); }, mutate: async work => work(), units: [], busy: false, can: () => true });
  const nodes = [];
  function walk(node) { if (node == null || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(walk); nodes.push(node); walk(node.props?.children); }
  walk(root);
  return { nodes, requests };
}
function content(node) { if (node == null) return ''; if (Array.isArray(node)) return node.map(content).join(''); return typeof node === 'object' ? content(node.props?.children) : String(node); }
test('position table resolves assigned grade code and name, including inactive historical grades', () => {
  const { nodes } = screen();
  assert.ok(nodes.some(node => node.type === 'th' && content(node) === '职级'));
  assert.ok(nodes.some(node => node.type === 'td' && content(node) === 'G4 · Retired'));
});
test('new position offers active grades and sends the selected grade', async () => {
  const { nodes, requests } = screen();
  const select = nodes.find(node => node.type === 'select' && node.props.name === 'gradeId');
  assert.ok(select);
  assert.ok(content(select).includes('G5 · Senior'));
  assert.ok(!content(select).includes('Retired'));
  const form = nodes.find(node => node.type === 'form' && JSON.stringify(node.props.children).includes('approvedHc'));
  await form.props.onSubmit({ data: { orgUnitId: 'org', code: 'P2', title: 'Engineer', gradeId: 'active', approvedHc: '1', approvedFte: '1' } });
  assert.equal(requests.find(([route]) => route === '/positions')[2].gradeId, 'active');
});
