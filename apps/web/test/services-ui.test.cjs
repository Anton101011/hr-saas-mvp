const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript'), React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) {
  const filename = path.resolve(__dirname, relative); if (!fs.existsSync(filename)) return {};
  const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename); return mod.exports;
}
function nodes(n) { return !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodes) : typeof n.type === 'function' ? nodes(n.type(n.props)) : [n, ...nodes(n.props?.children)]; }
function text(n) { return n == null || typeof n === 'boolean' ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n !== 'object' ? String(n) : typeof n.type === 'function' ? text(n.type(n.props)) : text(n.props?.children); }
const parent = { id: 'request', requestNo: 'SR1', category: 'PEOPLE', subject: '服务问题', status: 'WAITING_EMPLOYEE', version: 7, createdAt: '2026-11-18T00:00:00Z', updatedAt: '2026-11-18T01:00:00Z', requester: { id: 'me', displayName: '本人' }, assignee: null };
const messages = [{ id: 'new', body: '<img src=x>最新消息', createdAt: '2026-11-18T01:00:00Z', sender: { id: 'hr', displayName: '服务人员' } }, { id: 'old', body: '较早消息', createdAt: '2026-11-18T00:00:00Z', sender: { id: 'me', displayName: '本人' } }];
function setup(platform, { read = true, create = true, manage = false, record = parent, fail = false, locale = 'zh-CN' } = {}) {
  let index = 0; const states = [], reads = [], writes = [];
  const hooks = { ...React, useState(initial) { const i = index++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } };
  const remote = url => { reads.push(url); return { data: !url ? null : url.includes('/messages?') ? { items: messages, page: 1, pageSize: 20, total: 22 } : url === '/service-requests/request' ? record : { items: [record], page: 1, pageSize: 20, total: 1 }, loading: false, error: '', reload() {} }; };
  const api = async (...args) => { writes.push(args); if (fail) throw Error('版本冲突，请刷新后重试'); return record; };
  let Component;
  if (platform === 'web') Component = load('../components/Services.tsx', { react: hooks, './workspace-api': { formData: event => event.values, useWorkspaceData: (_api, url) => remote(url) }, './i18n/LocaleProvider': { useLocale: () => ({ locale }) } }).Services;
  else {
    const C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
    const native = { ScrollView: C('scroll'), Text: C('text'), TextInput: C('input'), View: C('view'), RefreshControl: C('refresh'), Pressable: C('button'), ActivityIndicator: C('spinner'), StyleSheet: { create: value => value } };
    Component = load('../../mobile/components/ServicesScreen.tsx', { react: hooks, 'react-native': native, '../src/ui': load('../../mobile/src/ui.tsx', { './i18n': { useLocale: () => ({ locale: 'zh-CN' }) }, 'react-native': native }), '../src/i18n': { useLocale: () => ({ locale }) }, '../src/session': { useSession: () => ({ context: { user: { id: 'me', employeeId: null }, permissionCodes: [...(read ? ['services.read_self'] : []), ...(create ? ['services.create_self'] : [])] }, api: { request: api } }) }, '../src/use-remote': { useRemote: remote } }).ServicesScreen;
  }
  const s = { reads, writes, render() { index = 0; assert.equal(typeof Component, 'function'); return platform === 'web' ? Component({ api, userId: 'me', canReadSelf: read, canCreate: create, canManage: manage }) : Component(); } };
  return s;
}
function button(out, label) { return nodes(out).find(n => n.type === 'button' && text(n) === label); }
function press(n) { assert.ok(n); return (n.props.onClick || n.props.onPress)(); }
function open(s) { press(button(s.render(), '打开会话')); return s.render(); }
for (const platform of ['web', 'mobile']) {
  test(`${platform} self service does not depend on employee binding and create-only never reads a list`, () => {
    const s = setup(platform); s.render(); assert.ok(s.reads.includes('/service-requests?page=1&pageSize=20&scope=mine'));
    const createOnly = setup(platform, { read: false }); const out = createOnly.render();
    assert.equal(createOnly.reads.some(Boolean), false); assert.match(text(out), /提交服务请求/);
  });
  test(`${platform} thread messages reverse only the current descending page, preserving plain text`, () => {
    const s = setup(platform), out = open(s), content = text(out);
    assert.ok(content.indexOf('较早消息') < content.indexOf('<img src=x>最新消息'));
    assert.equal(nodes(out).some(n => n.type === 'img' || n.props?.dangerouslySetInnerHTML), false);
    press(button(out, '更早消息')); s.render(); assert.ok(s.reads.includes('/service-requests/request/messages?page=2&pageSize=20'));
  });
  test(`${platform} reply uses current parent version, and conflict preserves draft`, async () => {
    const s = setup(platform, { fail: true }); let out = open(s);
    if (platform === 'web') {
      const input = nodes(out).find(n => n.type === 'textarea' && n.props['aria-label'] === '服务回复内容'); input.props.onChange({ target: { value: '待发送草稿' } });
      const form = nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '回复服务请求'); await form.props.onSubmit({ preventDefault() {} });
    } else {
      nodes(out).find(n => n.type === 'input' && n.props.accessibilityLabel === '服务回复内容').props.onChangeText('待发送草稿'); await press(button(s.render(), '发送回复'));
    }
    await new Promise(resolve => setImmediate(resolve)); out = s.render();
    assert.match(text(out), /版本冲突/); const field = nodes(out).find(n => n.props?.['aria-label'] === '服务回复内容' || n.props?.accessibilityLabel === '服务回复内容'); assert.equal(field.props.value, '待发送草稿');
    const body = platform === 'web' ? s.writes[0][2] : JSON.parse(s.writes[0][1].body); assert.deepEqual(body, { expectedVersion: 7, body: '待发送草稿' });
  });
  test(`${platform} closed threads cannot reply and only resolved own requests can close`, async () => {
    const closed = setup(platform, { record: { ...parent, status: 'CLOSED' } }); const out = open(closed); assert.equal(button(out, '发送回复')?.props.disabled ?? true, true);
    const resolved = setup(platform, { record: { ...parent, status: 'RESOLVED' } }); await press(button(open(resolved), '确认关闭')); assert.equal(resolved.writes[0][0], '/service-requests/request/status');
    const body = platform === 'web' ? resolved.writes[0][2] : JSON.parse(resolved.writes[0][1].body); assert.deepEqual(body, { expectedVersion: 7, status: 'CLOSED' });
  });
}
test('mobile service center uses Brazilian Portuguese labels and validates localized field names', () => {
  const s = setup('mobile', { locale: 'pt-BR', read: false, create: true }); const out = s.render();
  assert.match(text(out), /Central de atendimento ao colaborador/);
  assert.match(text(out), /Cadastro de pessoal/);
  assert.match(text(out), /Enviar ao RH/);
  const subject = nodes(out).find(n => n.type === 'input' && n.props.accessibilityLabel === 'Assunto');
  assert.ok(subject);
});
test('web service center uses Brazilian Portuguese labels and accessible names', () => {
  const out = setup('web', { locale: 'pt-BR', read: false, create: true }).render();
  assert.match(text(out), /Central de atendimento ao colaborador/);
  assert.match(text(out), /Enviar ao RH/);
  assert.match(text(out), /Cadastro de pessoal/);
  assert.equal(nodes(out).find(n => n.type === 'form' && n.props['aria-label'] === 'Enviar solicitação de atendimento') !== undefined, true);
});
test('web headquarters-only access defaults queue and provides exact allowed transitions', async () => {
  const s = setup('web', { read: false, create: false, manage: true, record: { ...parent, status: 'OPEN' } }); s.render();
  assert.ok(s.reads.includes('/service-requests?page=1&pageSize=20&scope=queue'));
  await press(button(open(s), '接单处理')); assert.deepEqual(s.writes[0], ['/service-requests/request/claim', 'POST', { expectedVersion: 7 }]);
  const progress = setup('web', { manage: true, record: { ...parent, status: 'IN_PROGRESS' } }); const out = open(progress);
  assert.ok(button(out, '等待员工补充')); assert.ok(button(out, '标记已解决')); assert.equal(button(out, '确认关闭'), undefined);
});
test('web create sends only category subject body and rejects whitespace without resetting form', async () => {
  const s = setup('web', { read: false }); const form = nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '提交服务请求'); assert.ok(form);
  form.props.onSubmit({ values: { category: 'PEOPLE', subject: '  ', body: '问题' } }); await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(s.writes, []);
  nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '提交服务请求').props.onSubmit({ values: { category: 'PAYROLL', subject: '  一  ', body: '问题正文' } }); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.writes[0], ['/service-requests', 'POST', { category: 'PAYROLL', subject: '一', body: '问题正文' }]);
});
for (const platform of ['web', 'mobile']) {
  test(`${platform} a third party cannot render a conversation even if a stale record is present`, () => {
    const s = setup(platform, { record: { ...parent, requester: { id: 'other', displayName: '他人' } } });
    const out = open(s);
    assert.equal(s.reads.some(url => url?.includes('/messages?')), false);
    assert.equal(button(out, '发送回复'), undefined);
  });
  test(`${platform} closing conflict followed by refresh retains draft as read-only text`, async () => {
    const record = { ...parent }, s = setup(platform, { record, fail: true }); let out = open(s);
    const input = nodes(out).find(n => n.props?.['aria-label'] === '服务回复内容' || n.props?.accessibilityLabel === '服务回复内容');
    if (platform === 'web') input.props.onChange({ target: { value: '关闭竞争草稿' } }); else input.props.onChangeText('关闭竞争草稿');
    if (platform === 'web') nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '回复服务请求').props.onSubmit({ preventDefault() {} });
    else await press(button(s.render(), '发送回复'));
    await new Promise(resolve => setImmediate(resolve)); record.status = 'CLOSED';
    press(button(s.render(), '刷新服务请求')); out = s.render();
    const draft = nodes(out).find(n => n.props?.['aria-label'] === '服务回复内容' || n.props?.accessibilityLabel === '服务回复内容');
    assert.equal(draft.props.value, '关闭竞争草稿'); assert.equal(button(out, '发送回复').props.disabled, true);
  });
}
test('web wrapper cannot combine a narrow manage grant with unrelated tenant scope', () => {
  const context = { user: { id: 'me' }, permissionCodes: ['services.manage'], grants: [{ dataScope: 'ORG_SUBTREE', permissionCodes: ['services.manage'] }, { dataScope: 'TENANT', permissionCodes: ['organization.read'] }] };
  const Page = load('../app/services/page.tsx', { '../../components/Services': { Services() {} }, '../../components/layout/WorkspaceSession': { useWorkspaceSession: () => ({ api() {}, context }) } }).default;
  assert.equal(typeof Page, 'function'); assert.equal(Page().props.canManage, false);
});
