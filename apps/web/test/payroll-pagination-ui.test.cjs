const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');

test('payroll lists paginate independently and respect first and last pages', () => {
  const states = [];
  const routes = [];
  let cursor = 0;
  let stale = false;
  const dependencies = {
    react: { useState(initial) {
      const index = cursor++;
      states[index] ??= initial;
      return [states[index], next => { states[index] = next; }];
    } },
    'react/jsx-runtime': {
      jsx: (type, props) => ({ type, props }),
      jsxs: (type, props) => ({ type, props }),
    },
    './i18n/LocaleProvider': { useLocale: () => ({ locale: 'pt-BR' }) },
    '@northstar/i18n': { payrollLabel: (_locale, key) => key },
    './workspace-api': { useWorkspaceData(_api, route) {
      if (route) routes.push(route);
      if (route?.endsWith("/employee-options")) return { data: [], loading: false };
      const page = stale ? 1 : Number(route?.match(/page=(\d+)/)?.[1] ?? 1);
      return { data: { page, total: 21, items: [], linked: true }, loading: false };
    } },
  };
  const source = readFileSync(new URL('../components/Payroll.tsx', 'file:' + __filename), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText;
  const exports = {};
  new Function('exports', 'require', js)(exports, name => dependencies[name] ?? {});
  function controls(node) {
    if (Array.isArray(node)) return node.flatMap(controls);
    if (!node?.props) return [];
    if (typeof node.type === 'function') return controls(node.type(node.props));
    return node.type === 'nav' ? [node.props.children] : controls(node.props.children);
  }
  const render = () => {
    cursor = 0;
    routes.length = 0;
    return controls(exports.Payroll({ canImport: true, canReadSelf: true, canSalaryChange: true }));
  };
  let lists = render();
  assert.equal(lists.length, 3);
  for (let index = 0; index < 3; index++) {
    assert.equal(lists[index][0].props.disabled, true);
    lists[index][2].props.onClick();
    stale = true;
    assert.equal(render()[index][1], false);
    stale = false;
    lists = render();
    assert.deepEqual(routes.filter(route => route.includes('page=2')), [
      ['/payroll-batches', '/me/payslips', '/salary-changes'][index] + '?page=2&pageSize=20',
    ]);
    assert.equal(lists[index][2].props.disabled, true);
    lists[index][0].props.onClick();
    lists = render();
  }
});
