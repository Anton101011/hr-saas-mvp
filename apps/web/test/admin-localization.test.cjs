const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript'), React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) { const filename = path.resolve(__dirname, relative); const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename)); const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name); mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename); return mod.exports; }
function text(node) { return node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(text).join('') : typeof node !== 'object' ? String(node) : typeof node.type === 'function' ? text(node.type(node.props)) : text(node.props?.children); }
function hooks() { let index = 0; const values = []; return { react: { ...React, useState(initial) { const current = index++; if (!(current in values)) values[current] = initial; return [values[current], value => { values[current] = typeof value === 'function' ? value(values[current]) : value; }]; } }, reset() { index = 0; } }; }
function component(relative, exportName, locale) {
  const h = hooks();
  const exports = load(relative, {
    react: h.react,
    './i18n/LocaleProvider': { useLocale: () => ({ locale }) },
    './workspace-api': { formData: event => event.values ?? {}, useWorkspaceData: () => ({ data: null, error: '', loading: false }) },
    antd: { Popconfirm: ({ children }) => children },
    './audit-filters': { auditFilters: () => '' },
    './blacklist-form': { blacklistFormInput: value => value },
  });
  return { render(props) { h.reset(); return exports[exportName]({ api() {}, ...props }); } };
}
test('audit log management labels follow Brazilian Portuguese and Chinese', () => {
  assert.match(text(component('../components/AuditLogs.tsx', 'AuditLogs', 'pt-BR').render({ permitted: false })), /autorização audit\.read/);
  assert.match(text(component('../components/AuditLogs.tsx', 'AuditLogs', 'zh-CN').render({ permitted: false })), /审计查询需要/);
});
test('blacklist management labels follow Brazilian Portuguese and Chinese', () => {
  assert.match(text(component('../components/Blacklist.tsx', 'Blacklist', 'pt-BR').render({ canRead: false, canManage: false })), /lista de bloqueio/);
  assert.match(text(component('../components/Blacklist.tsx', 'Blacklist', 'zh-CN').render({ canRead: false, canManage: false })), /黑名单维护需要/);
});
test('authorization detail labels and pagination follow both locales', () => {
  const pt = text(component('../components/AuthorizationDetails.tsx', 'AuthorizationDetails', 'pt-BR').render({}));
  const zh = text(component('../components/AuthorizationDetails.tsx', 'AuthorizationDetails', 'zh-CN').render({}));
  assert.match(pt, /Origem das permissões atuais/); assert.match(pt, /Próximos eventos/);
  assert.match(zh, /当前权限来源/); assert.match(zh, /下一页授权事件/);
});
