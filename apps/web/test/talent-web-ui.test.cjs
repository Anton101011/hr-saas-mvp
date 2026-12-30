const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript'), React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(locale, data) {
  const filename = path.resolve(__dirname, '../components/Talent.tsx'), mod = new Module(filename);
  mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const overrides = { react: { ...React, useState: initial => [initial, () => {}] }, './i18n/LocaleProvider': { useLocale: () => ({ locale }) }, './workspace-api': { useWorkspaceData: (_api, url) => ({ data: url ? data[url] ?? null : null, loading: false, error: '' }) } };
  const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename);
  return mod.exports.Talent;
}
const text = n => n == null || typeof n === 'boolean' ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n !== 'object' ? String(n) : typeof n.type === 'function' ? text(n.type(n.props)) : text(n.props?.children);
const data = {
  '/talent/plans/mine': [{ id: 'p1', title: 'Liderança', status: 'ACTIVE', version: 1, careerTargetProfile: null, goals: [{ id: 'g' }] }],
  '/talent/nominations': [{ id: 'n1', status: 'PENDING', version: 1, rationale: 'Bom desempenho', reviewNote: null, employee: { id: 'e', employeeNo: 'E1', fullName: 'Ana' }, targetPosition: { id: 't', code: 'SUP', title: 'Supervisora' } }],
};
const props = { api: async () => ({}), canRead: true, canManage: false, canNominate: false, canReview: true };

test('web talent development renders Portuguese with readable statuses', () => {
  const out = text(load('pt-BR', data)(props));
  assert.match(out, /Desenvolvimento e indicações/);
  assert.match(out, /Em andamento · 1 meta\(s\) de desenvolvimento/);
  assert.match(out, /Aguardando revisão · Bom desempenho/);
  assert.match(out, /Aceitar indicação/);
  assert.doesNotMatch(out, /[\u4e00-\u9fff]/);
});

test('web talent development keeps Chinese copy for zh-CN', () => {
  const out = text(load('zh-CN', data)(props));
  assert.match(out, /人才发展与提名/);
  assert.match(out, /进行中 · 1 个发展目标/);
});
