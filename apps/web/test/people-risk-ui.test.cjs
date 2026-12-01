const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript'), React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) { const filename = path.resolve(__dirname, relative), mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename)); const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name); mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename); return mod.exports; }
function nodes(n) { return !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodes) : typeof n.type === 'function' ? nodes(n.type(n.props)) : [n, ...nodes(n.props?.children)]; }
function text(n) { return n == null || typeof n === 'boolean' ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n !== 'object' ? String(n) : typeof n.type === 'function' ? text(n.type(n.props)) : text(n.props?.children); }
test('mobile people risk privacy guidance and reporting actions follow both supported locales', () => {
  const catalogs = load('../../../packages/i18n/src/catalogs.ts').catalogs;
  function render(locale) {
    const C = tag => ({ children, ...props }) => React.createElement(tag, props, children), component = load('../../mobile/components/PeopleRiskScreen.tsx', {
      react: { useState: value => [value, () => {}] }, 'react-native': { RefreshControl: C('refresh'), ScrollView: C('scroll'), Text: C('text'), TextInput: C('input'), View: C('view') },
      '../src/ui': { Action: ({ title, onPress, disabled }) => React.createElement('button', { onPress, disabled }, title), ui: { page: {}, content: {}, title: {}, subtitle: {}, section: {}, card: {}, label: {}, body: {}, input: {}, error: {} } },
      '../src/use-remote': { useRemote: url => ({ data: url?.includes('warnings') ? [{ id: 'w1', subject: 'Review', details: 'Confidential detail', status: 'ISSUED', version: 1, employeeResponse: null }] : url?.includes('reports') ? [{ id: 'r1', category: 'Safety', subject: 'Concern', status: 'SUBMITTED', submitterFeedback: null }] : undefined, loading: false, reload() {} }) },
      '../src/session': { useSession: () => ({ context: { permissionCodes: ['warning.read_self', 'report.submit'] }, api: { request: async () => ({}) } }) },
      '../src/i18n': { useLocale: () => ({ locale, t: (_locale, key) => catalogs[locale][key] ?? key, formatDate: () => locale === 'pt-BR' ? '29/11/2026' : '2026/11/29' }) }
    }).PeopleRiskScreen;
    return component();
  }
  const pt = text(render('pt-BR'));
  assert.match(pt, /Advertências e denúncias confidenciais/);
  assert.match(pt, /não se transforma automaticamente em medida disciplinar/);
  assert.match(pt, /Enviar denúncia de forma segura/);
  assert.doesNotMatch(pt, /[\u3400-\u9fff]/);
  assert.match(text(render('zh-CN')), /警告与保密举报/);
});
