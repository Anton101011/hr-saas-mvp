import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url), ts = require('typescript');
const webRequire = createRequire(new URL('../../web/package.json', import.meta.url));
const React = webRequire('react');
const options = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX };
function load(relative, overrides = {}) {
 const filename = path.resolve(import.meta.dirname, relative), compiled = new Module(filename);
 compiled.filename = filename; compiled.paths = Module._nodeModulePaths(path.dirname(filename));
 const original = compiled.require.bind(compiled);
 compiled.require = name => overrides[name] ?? original(name);
 compiled._compile(ts.transpileModule(readFileSync(filename, 'utf8'), { compilerOptions: options }).outputText, filename);
 return compiled.exports;
}
const { CapacityView } = load('../../web/components/organization/CapacityView.tsx', { '../i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN' }) } });
const localeCatalogs = load('../../../packages/i18n/src/catalogs.ts').catalogs;
const base = { actualCount: 2, approvedHc: 1, approvedFte: 1, occupancyHc: 1, occupancyFte: 1, reservedHc: 0, pendingHc: 0, availableHc: 0, vacancyHc: 0, overHc: 0, overPeople: 1, budgetOverHc: 0, staffingStatus: 'FULL' };
const plain = element => element == null || typeof element === 'boolean' ? '' : Array.isArray(element) ? element.map(plain).join('') : typeof element !== 'object' ? String(element) : typeof element.type === 'function' ? plain(element.type(element.props)) : plain(element.props?.children);
test('web labels occupied HC, people and budget excess separately', () => {
 const text = plain(React.createElement(CapacityView, { label: '职位', value: base }));
 assert.match(text, /超编 0 HC/); assert.match(text, /人数超额 1 人/); assert.match(text, /预算超额 0 HC/);
});
test('web unknown capacity never renders a full or zero capacity status', () => {
 const value = { ...base, approvedHc: null, approvedFte: null, availableHc: null, vacancyHc: null, overHc: null, overPeople: null, budgetOverHc: null, staffingStatus: 'UNKNOWN' };
 const text = plain(React.createElement(CapacityView, { label: '职位', value }));
 assert.match(text, /未核定/); assert.doesNotMatch(text, /满编/); assert.match(text, /可用 未知 HC/);
});
test('mobile position card presents grade and HC budgets without confusing unknown with zero', () => {
 const native = Object.fromEntries(['RefreshControl', 'ScrollView', 'Text', 'TextInput', 'View'].map(name => [name, ({ children }) => React.createElement('div', null, children)]));
 const positions = [{ ...base, id: 'p', code: 'P', title: '岗位', orgUnitId: 'o', active: true, grade: { id: 'g', code: 'G1', name: '一级' }, gradeId: 'g' }, { ...base, id: 'unknown', code: 'U', title: '待核定', orgUnitId: 'o', active: true, grade: null, gradeId: null, approvedHc: null, approvedFte: null, availableHc: null, vacancyHc: null, overHc: null, overPeople: null, budgetOverHc: null, staffingStatus: 'UNKNOWN' }];
 const { OrganizationScreen } = load('../../mobile/components/OrganizationScreen.tsx', {
  react: { ...React, useEffect: () => {}, useState: value => [value, () => {}] },
  'react-native': native,
  '../src/session': { useSession: () => ({ context: { grants: [{ dataScope: 'TENANT', permissionCodes: ['organization.read'] }], permissionCodes: [] } }) },
  '../src/use-remote': { useRemote: url => ({ data: url?.startsWith('/organization/snapshot') ? { asOf: '2026-10-29Z', historyStartsAt: null, units: [], positions, migrationIssues: [] } : null, reload() {} }) },
  '../src/i18n': { useLocale: () => ({ locale: 'zh-CN', t: (_locale, key, values = {}) => Object.entries(values).reduce((message, [name, value]) => message.replace(`{${name}}`, String(value)), localeCatalogs['zh-CN'][key] ?? key), formatDate: (_locale, value) => new Date(value).toLocaleDateString('zh-CN'), formatNumber: (_locale, value) => new Intl.NumberFormat('zh-CN').format(value) }) },
  '../src/ui': { Action: ({ title }) => React.createElement('span', null, title), RemoteStatus: () => null, ui: {} },
 });
 const text = plain(React.createElement(OrganizationScreen));
 assert.match(text, /职级：G1 · 一级/); assert.match(text, /超编 0 HC/); assert.match(text, /预算超额 0 HC/); assert.match(text, /可用 未知 HC/);
});
