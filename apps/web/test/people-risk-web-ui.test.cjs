const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript'), React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(locale, data) {
  const filename = path.resolve(__dirname, '../components/PeopleRisk.tsx'), mod = new Module(filename);
  mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const overrides = { react: { ...React, useState: initial => [initial, () => {}] }, './i18n/LocaleProvider': { useLocale: () => ({ locale }) }, './workspace-api': { useWorkspaceData: (_api, url) => ({ data: url ? data[url] ?? null : null, loading: false, error: '' }) } };
  const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename);
  return mod.exports.PeopleRisk;
}
const text = n => n == null || typeof n === 'boolean' ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n !== 'object' ? String(n) : typeof n.type === 'function' ? text(n.type(n.props)) : text(n.props?.children);
const data = { '/warnings/mine': [{ id: 'w1', employeeId: 'e', subject: 'Atraso', details: 'Chegou 2h atrasado', status: 'ISSUED', version: 1, employeeResponse: null, reviewNote: null }], '/confidential-reports': [{ id: 'r1', category: 'Conduta', subject: 'Assédio', details: 'Relato detalhado do ocorrido', status: 'TRIAGED', version: 2, subjectEmployee: null }] };
const props = { api: async () => ({}), canWarningReadSelf: true, canWarningRead: false, canWarningManage: false, canReportSubmit: false, canReportHandle: true, canReportIdentity: false };

test('web warnings and confidential reports render Portuguese with readable statuses', () => {
  const out = text(load('pt-BR', data)(props));
  assert.match(out, /Advertências e denúncias confidenciais/);
  assert.match(out, /Atraso · Emitida/);
  assert.match(out, /Confirmar ciência/);
  assert.match(out, /Assédio · Triada/);
  assert.match(out, /Iniciar investigação/);
  assert.doesNotMatch(out, /[\u4e00-\u9fff]/);
  assert.doesNotMatch(out, /ISSUED|TRIAGED/);
});

test('web warnings keep the Chinese copy for zh-CN', () => {
  const out = text(load('zh-CN', data)(props));
  assert.match(out, /警告与保密举报/);
  assert.match(out, /Atraso · 已发出/);
  assert.match(out, /确认收到/);
});
