const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript'), React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) { const filename = path.resolve(__dirname, relative), mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename)); const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name); mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename); return mod.exports; }
function text(n) { return n == null || typeof n === 'boolean' ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n !== 'object' ? String(n) : typeof n.type === 'function' ? text(n.type(n.props)) : text(n.props?.children); }
test('mobile cost allocation and virtual organization views follow both supported locales', () => {
  const catalogs = load('../../../packages/i18n/src/catalogs.ts').catalogs;
  function render(screenName, locale) {
    const C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
    const allocation = { versionNo: 3, validFrom: '2026-01-01T00:00:00Z', validTo: null, items: [{ costCenterId: 'cc1', code: 'OPS', name: 'Operations', basisPoints: 7500 }] };
    const virtual = { linked: true, evaluatedAt: '2026-11-01T00:00:00Z', allocation: { status: 'AVAILABLE', primaryFte: 1, knownProjectFte: 0.25, availableFte: 0.75, unknownProjectCount: 0 }, items: [{ id: 'm1', organization: { type: 'PROJECT', name: 'Orion', code: 'P1' }, memberRole: 'Contributor', plannedFte: 0.25, validFrom: '2026-01-01T00:00:00Z', validTo: null }] };
    const remote = { data: screenName === 'cost' ? { asOf: '2026-11-01T00:00:00Z', linked: true, state: 'CONFIGURED', allocation } : virtual, loading: false, reload() {} };
    const module = screenName === 'cost' ? '../../mobile/components/MyCostAllocationsScreen.tsx' : '../../mobile/components/MyVirtualOrganizationsScreen.tsx';
    const componentName = screenName === 'cost' ? 'MyCostAllocationsScreen' : 'MyVirtualOrganizationsScreen';
    return text(load(module, { react: {}, 'react-native': { RefreshControl: C('refresh'), ScrollView: C('scroll'), Text: C('text'), View: C('view') }, '../src/ui': { RemoteStatus: () => null, ui: { page: {}, content: {}, title: {}, subtitle: {}, body: {}, card: {} } }, '../src/use-remote': { useRemote: () => remote }, '../src/i18n': { useLocale: () => ({ locale, t: (_locale, key) => catalogs[locale][key] ?? key, formatDate: () => locale === 'pt-BR' ? '1 de nov. de 2026' : '2026年11月1日', formatNumber: value => String(value) }) } })[componentName]());
  }
  for (const locale of ['pt-BR', 'zh-CN']) {
    const cost = render('cost', locale), virtual = render('virtual', locale);
    if (locale === 'pt-BR') { assert.match(cost, /Minha alocação de custos/); assert.match(virtual, /Meus projetos e organizações temporárias/); assert.doesNotMatch(cost + virtual, /[\u3400-\u9fff]/); }
    else { assert.match(cost, /我的成本分配/); assert.match(virtual, /我的项目与虚拟组织/); }
  }
});
