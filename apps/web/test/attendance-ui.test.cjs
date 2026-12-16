const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript');
const React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) {
  const filename = path.resolve(__dirname, relative);
  if (!fs.existsSync(filename)) return {};
  const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename);
  return mod.exports;
}
function nodes(n) { return !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodes) : typeof n.type === 'function' ? nodes(n.type(n.props)) : [n, ...nodes(n.props?.children)]; }
function text(n) { return n == null || typeof n === 'boolean' ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n !== 'object' ? String(n) : typeof n.type === 'function' ? text(n.type(n.props)) : text(n.props?.children); }
const localeCatalogs = load('../../../packages/i18n/src/catalogs.ts').catalogs;
const catalogTranslate = (locale, key, values = {}) => (localeCatalogs[locale][key] ?? localeCatalogs['pt-BR'][key] ?? key).replace(/\{([^}]+)\}/g, (_match, name) => String(values[name] ?? ''));
const testTranslations = { 'attendance.title': '考勤与假期', 'attendance.refresh': '刷新考勤与假期', 'attendance.pending': '待审批', 'attendance.approved': '已通过', 'attendance.rejected': '已驳回', 'attendance.withdrawn': '已撤回', 'attendance.clock_in': '上班', 'attendance.clock_out': '下班', 'attendance.source': '来源', 'attendance.approved_correction': '审批补卡', 'attendance.self_service': '本人打卡', 'attendance.work_date': '记录业务日', 'attendance.timezone_snapshot': '时区快照', 'attendance.recorded_at': '写入时间', 'attendance.legacy_missing': '旧记录未保存', 'attendance.legacy_unknown': '旧记录未知', 'attendance.records_tab': '打卡记录', 'attendance.leave_tab': '请假', 'attendance.correction_tab': '补卡', 'attendance.scope_authorized': '查看授权范围记录', 'attendance.scope_self': '返回本人记录', 'attendance.punch_in': '上班打卡', 'attendance.punch_out': '下班打卡', 'attendance.request_leave': '本人请假申请', 'attendance.choose_leave': '请选择假别', 'attendance.selected_leave': '已选：{type}', 'attendance.leave_type_option': '假别：{type}', 'attendance.submit_leave': '提交请假申请', 'attendance.start_local': '请假开始时间（设备本地）', 'attendance.end_local': '请假结束时间（设备本地）', 'attendance.request_correction': '本人补卡申请', 'attendance.business_date': '补卡公司业务日', 'attendance.correction_time': '补卡时间（设备本地）', 'attendance.correction_reason': '补卡原因', 'attendance.correction_in': '补上班卡', 'attendance.correction_out': '补下班卡', 'attendance.withdraw_correction': '撤回补卡', 'attendance.submit_correction': '提交补卡申请', 'attendance.company_timezone': '查询公司时区', 'attendance.self_records': '本人记录', 'attendance.authorized_records': '授权范围记录', 'attendance.total_records': '共 {count} 条', 'attendance.page': '第 {page} 页', 'attendance.previous': '上一页', 'attendance.next': '下一页', 'attendance.reading': '正在读取记录…', 'attendance.no_records': '暂无记录。', 'attendance.no_read_permission': '当前账号没有此类记录的查看权限。', 'attendance.company_date_from': '公司日期从', 'attendance.company_date_to': '公司日期至', 'attendance.query_dates': '查询打卡日期', 'attendance.end_after_start': '结束时间必须晚于开始时间。', 'attendance.invalid_reason': '原因需填写', 'attendance.invalid_leave_type': '请选择有效假别。', 'attendance.time_not_future': '补卡时间不能晚于当前时间。', 'attendance.invalid_company_date': '请按 YYYY-MM-DD 填写有效公司日期。', 'attendance.hq_settings': '总部基础配置', 'attendance.time_zone': '公司 IANA 时区', 'attendance.save_timezone': '保存公司时区', 'attendance.new_leave_code': '新增假别编码', 'attendance.new_leave_name': '新增假别名称', 'attendance.unit': '计量单位', 'attendance.add_leave_type': '新增假别', 'attendance.leave_type_name': '{code} 名称', 'attendance.leave_type_status': '{code} 状态', 'attendance.enabled': '启用', 'attendance.disabled': '停用', 'attendance.save_leave_type': '保存假别 {code}', 'attendance.saved': '已保存，请查看最新记录。', 'attendance.operation_failed': '操作失败，请重试', 'attendance.unlinked': '账号尚未绑定员工档案。', 'attendance.help': '补充说明', 'leave.self_balance': '我的可用余额', 'leave.no_balance': '暂无已登记余额。', 'leave.balance_ledger': '查看余额台账（共 {total} 条，最近 {count} 条）', 'leave.ledger_actor': '操作人', 'leave.ledger_system_actor': '系统', 'leave.ledger_source': '来源', 'leave.source.manual_admin': '手工调整', 'leave.unlinked': '账号尚未绑定员工档案，无法查看本人余额。', 'leave.calculated_units': '核算单位', 'leave.reason': '请假原因', 'leave.leave_type': '假别', 'leave.withdraw': '撤回请假' };
const testTranslate = (_locale, key, values = {}) => (testTranslations[key] ?? key).replace(/\{([^}]+)\}/g, (_match, name) => String(values[name] ?? ''));
const employee = { id: 'e', employeeNo: 'E1', fullName: '本人' };
const leave = { id: 'leave', employee, leaveTypeId: 'annual', leaveTypeName: '发布时年假', startAt: '2026-11-10T09:00:00Z', endAt: '2026-11-10T10:00:00Z', reason: '本人请假原因', status: 'PENDING', workflowId: 'wf', createdAt: '2026-11-01T00:00:00Z' };
const correction = { id: 'correction', employee, workDate: '2026-11-01', punchType: 'IN', requestedAt: '2026-11-01T09:00:00Z', businessTimeZone: 'UTC', reason: '补卡原因', status: 'PENDING', workflowId: 'wf', createdAt: '2026-11-01T10:00:00Z' };
function setup(platform, { permissions = ['attendance.read', 'attendance.punch', 'attendance.correct', 'leave.read', 'leave.create'], employeeId = 'e', initialSection = 'records', failPunchOnce = false, linked = true, canManageSettings = false, locale = 'zh-CN' } = {}) {
  let index = 0, refIndex = 0, punchFailures = failPunchOnce ? 1 : 0;
  const states = [], refs = [], reads = [], writes = [];
  const hooks = { ...React, useState(initial) { const i = index++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; }, useRef(initial) { const i = refIndex++; refs[i] ||= { current: initial }; return refs[i]; } };
  const result = url => {
    reads.push(url);
    const items = url?.startsWith('/leave-requests') ? [leave, { ...leave, id: 'other', employee: { ...employee, id: 'other' } }] : url?.startsWith('/attendance/corrections') ? [correction] : [];
    return { data: url === '/attendance/settings' ? { timeZone: 'UTC', version: 2 } : url?.startsWith('/leave-types') ? [{ id: 'annual', name: '当前年假', code: 'ANNUAL', active: true, version: 1 }] : url?.startsWith('/me/leave-balances') ? { linked, balances: [{ leaveTypeId: 'annual', unit: 'WORKDAY', balance: 7 }], entries: [{ id: 'ledger', kind: 'OPENING', unit: 'WORKDAY', delta: 7, reason: 'Starting balance', createdAt: '2026-01-01T00:00:00Z', actorUserId: 'admin-id', actor: { displayName: 'HR Admin' }, sourceType: 'MANUAL_ADMIN', sourceId: 'employee-1', leaveType: { name: '当前年假' } }], entriesTotal: 21, entriesPage: Number(new URLSearchParams(url.split('?')[1]).get('page')), entriesPageSize: 10 } : url ? { items, linked, timeZone: 'UTC', page: 1, pageSize: 20, total: items.length } : null, error: '', loading: false, reload() {} };
  };
  const api = async (...args) => { writes.push(args); if (args[0] === '/attendance/punches' && punchFailures-- > 0) throw Error('网络暂时失败'); return {}; };
  let Component;
  if (platform === 'web') Component = load('../components/Attendance.tsx', { react: hooks, './i18n/LocaleProvider': { useLocale: () => ({ locale, t: locale === 'pt-BR' ? catalogTranslate : testTranslate }) }, './LeaveAdminConfiguration': { LeaveAdminConfiguration: () => null }, './workspace-api': { useWorkspaceData: (_api, url) => result(url), formData: event => event.values } }).Attendance;
  else {
    const C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
    const native = { ScrollView: C('scroll'), View: C('view'), Text: C('text'), TextInput: C('input'), RefreshControl: C('refresh'), Pressable: C('button'), ActivityIndicator: C('spinner'), StyleSheet: { create: value => value } };
    Component = load('../../mobile/components/AttendanceScreen.tsx', { react: hooks, 'react-native': native, expo: { uuid: { v4: () => '11111111-1111-4111-8111-111111111111' } }, '../src/ui': load('../../mobile/src/ui.tsx', { 'react-native': native }), '../src/session': { useSession: () => ({ context: { user: { employeeId }, permissionCodes: permissions }, api: { request: api } }) }, '../src/use-remote': { useRemote: result }, '../src/i18n': { useLocale: () => ({ locale, t: locale === 'pt-BR' ? catalogTranslate : testTranslate }) } }).AttendanceScreen;
  }
  return { reads, writes, render() { index = 0; refIndex = 0; assert.equal(typeof Component, 'function'); return platform === 'web' ? Component({ api, permissionCodes: permissions, employeeId, initialSection, canManageSettings }) : Component({ initialSection }); } };
}
test('web leave and correction forms use accessible labels in the active locale', () => {
  for (const [section, key] of [['leave', 'attendance.request_leave'], ['correction', 'attendance.request_correction']]) {
    const portuguese = nodes(setup('web', { locale: 'pt-BR', initialSection: section }).render()).find(node => node.type === 'form');
    const chinese = nodes(setup('web', { locale: 'zh-CN', initialSection: section }).render()).find(node => node.type === 'form');
    assert.equal(portuguese.props['aria-label'], catalogTranslate('pt-BR', key));
    assert.equal(chinese.props['aria-label'], catalogTranslate('zh-CN', key));
  }
});
test('mobile self balance is permission gated and shows the latest ledger entries', () => {
  const s = setup('mobile', { initialSection: 'leave', permissions: ['leave.read_self'] });
  const output = text(s.render());
  assert.ok(s.reads.some(url => url?.startsWith('/me/leave-balances')));
  assert.match(output, /我的可用余额/);
  assert.match(output, /Starting balance/);
  assert.match(output, /HR Admin/);
  assert.match(output, /手工调整/);
  assert.match(output, /employee-1/);
  const next = nodes(s.render()).find(node => text(node) === '下一页');
  assert.ok(next);
  next.props.onPress();
  s.render();
  assert.ok(s.reads.includes('/me/leave-balances?page=2&pageSize=10'));
  const denied = setup('mobile', { initialSection: 'leave', permissions: [] }); denied.render();
  assert.equal(denied.reads.includes('/me/leave-balances'), false);
});
test('mobile attendance, leave and correction screens use Brazilian Portuguese when selected', () => {
  const records = text(setup('mobile', { locale: 'pt-BR' }).render());
  assert.match(records, /Ponto e férias/);
  assert.match(records, /Registrar entrada/);
  assert.match(records, /Ver registros do meu escopo autorizado/);
  assert.doesNotMatch(records, /上班打卡|公司业务时区|查看授权范围记录/);
  const leave = text(setup('mobile', { locale: 'pt-BR', initialSection: 'leave' }).render());
  assert.match(leave, /Solicitação de licença/);
  assert.match(leave, /Enviar solicitação/);
  assert.doesNotMatch(leave, /本人请假申请|请假开始时间|提交请假申请/);
  const correction = text(setup('mobile', { locale: 'pt-BR', initialSection: 'correction' }).render());
  assert.match(correction, /Solicitação de correção de ponto/);
  assert.match(correction, /Enviar correção/);
  assert.doesNotMatch(correction, /本人补卡申请|补卡公司业务日|提交补卡申请/);
});
test('mobile home navigation and quick actions follow the selected locale', () => {
  const makeHome = locale => {
    const screen = { default: () => null };
    const overrides = { react: { useState: value => [value, () => {}] }, 'react-native': { Alert: { alert() {} }, Pressable: 'pressable', ScrollView: 'scroll', StyleSheet: { create: value => value }, Text: 'text', View: 'view' }, 'react-native-safe-area-context': { SafeAreaView: 'safe' }, '../src/session': { useSession: () => ({ context: { user: { displayName: 'Ana' }, permissionCodes: ['notifications.read_self', 'learning.read', 'training.read', 'performance.read_self', 'talent.read_self', 'payroll.read_self', 'certificates.read_self', 'warning.read_self', 'services.read_self'] }, api: { request: async () => ({}) }, logout() {}, refreshContext: async () => ({}) }) }, '../src/i18n': { useLocale: () => ({ locale, setLocale() {}, t: (_locale, key, values = {}) => catalogTranslate(locale, key, values), formatDate: () => '29/11/2026' }) }, '../src/ui': { Action: ({ title }) => React.createElement('button', null, title), ui: { page: {}, content: {}, subtitle: {}, title: {}, row: {}, section: {}, card: {}, label: {} } } };
    for (const name of ['PasswordChangeScreen', 'MyProfileScreen', 'ServicesScreen', 'LearningScreen', 'AttendanceScreen', 'TimeClockScreen', 'NotificationsScreen', 'MyCostAllocationsScreen', 'MyVirtualOrganizationsScreen', 'AuthorizationScreen', 'JobStandardsScreen', 'HeadcountScreen', 'PayrollScreen', 'CertificatesScreen', 'TrainingScreen', 'PerformanceScreen', 'TalentScreen', 'PeopleRiskScreen', 'LoginScreen', 'OrganizationScreen', 'EmploymentScreen', 'ApprovalScreen']) overrides[`../components/${name}`] = { [name]: screen.default };
    return text(load('../../mobile/app/index.tsx', overrides).default());
  };
  const portuguese = makeHome('pt-BR');
  assert.match(portuguese, /Ações rápidas/);
  assert.match(portuguese, /Registrar entrada/);
  assert.match(portuguese, /Treinamentos/);
  assert.doesNotMatch(portuguese, /快捷办理|组织与工作|账号与权限|上班打卡|处理我的审批待办/);
  const chinese = makeHome('zh-CN');
  assert.match(chinese, /快捷办理/);
  assert.match(chinese, /上班打卡/);
});
for (const platform of ['web', 'mobile']) {
  test(`${platform} permissions prevent unauthorized reads and unlinked accounts see explicit state`, () => {
    const denied = setup(platform, { permissions: [] }); denied.render();
    assert.equal(denied.reads.some(url => url?.startsWith('/attendance/punches') || url?.startsWith('/leave-requests') || url?.startsWith('/attendance/corrections')), false);
    assert.match(text(setup(platform, { employeeId: null, linked: false }).render()), /尚未绑定员工档案/);
  });
  test(`${platform} punch retry preserves UUID and sends no employee or client timestamp`, async () => {
    const s = setup(platform, { failPunchOnce: true });
    for (let attempt = 0; attempt < 3; attempt++) {
      const button = nodes(s.render()).find(n => n.type === 'button' && text(n) === '上班打卡');
      assert.ok(button); await (button.props.onClick || button.props.onPress)();
    }
    const bodies = s.writes.map(args => platform === 'web' ? args[2] : JSON.parse(args[1].body));
    assert.deepEqual(Object.keys(bodies[0]).sort(), ['idempotencyKey', 'type']);
    assert.equal(bodies[0].idempotencyKey, bodies[1].idempotencyKey);
    assert.match(bodies[0].idempotencyKey, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    if (platform === 'web') assert.notEqual(bodies[1].idempotencyKey, bodies[2].idempotencyKey);
  });
}
test('web local datetime conversion carries an explicit offset and rejects impossible dates', () => {
  const { attendanceLocalDateTime } = load('../components/Attendance.tsx', { './i18n/LocaleProvider': { useLocale: () => ({ locale: 'zh-CN', t: testTranslate }) }, './LeaveAdminConfiguration': { LeaveAdminConfiguration: () => null }, './workspace-api': {} });
  assert.equal(typeof attendanceLocalDateTime, 'function');
  assert.match(attendanceLocalDateTime('2026-11-15T09:30'), /^2026-11-15T09:30:00[+-]\d\d:\d\d$/);
  assert.throws(() => attendanceLocalDateTime('2026-02-30T09:30'));
});
test('web leave form submits flat payload, and only own pending records offer withdrawal', async () => {
  const s = setup('web', { initialSection: 'leave' });
  const form = nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '本人请假申请');
  assert.ok(form);
  await form.props.onSubmit({ values: { leaveTypeId: 'annual', startAt: '2026-11-15T09:00', endAt: '2026-11-15T10:00', reason: '申请本人年假' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.writes[0][0], '/leave-requests');
  assert.deepEqual(Object.keys(s.writes[0][2]).sort(), ['endAt', 'leaveTypeId', 'reason', 'startAt']);
  assert.match(s.writes[0][2].startAt, /[+-]\d\d:\d\d$/);
  const withdrawal = nodes(s.render()).filter(n => n.type === 'button' && text(n) === '撤回请假');
  assert.equal(withdrawal.length, 1);
  await withdrawal[0].props.onClick();
  assert.equal(s.writes.at(-1)[0], '/leave-requests/leave/withdraw');
});
for (const platform of ['web', 'mobile']) {
  test(`${platform} section and authorized scope switches reset paging and keep explicit mine query`, () => {
    const s = setup(platform);
    const scope = nodes(s.render()).find(n => n.type === 'button' && text(n) === '查看授权范围记录');
    (scope.props.onClick || scope.props.onPress)();
    s.render(); assert.ok(s.reads.includes('/attendance/punches?mine=false&page=1&pageSize=20'));
    const tab = nodes(s.render()).find(n => n.type === 'button' && text(n) === '补卡');
    (tab.props.onClick || tab.props.onPress)();
    const out = s.render();
    assert.ok(s.reads.includes('/attendance/corrections?mine=false&page=1&pageSize=20'));
    assert.match(text(out), /时区快照.*UTC/);
    const withdraw = nodes(out).find(n => n.type === 'button' && text(n) === '撤回补卡');
    assert.ok(withdraw);
  });
}
test('web invalid leave range or blank reason cannot send a request and keeps the form', async () => {
  const s = setup('web', { initialSection: 'leave' });
  const form = nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '本人请假申请');
  form.props.onSubmit({ values: { leaveTypeId: 'annual', startAt: '2026-11-15T10:00', endAt: '2026-11-15T09:00', reason: '申请本人年假' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.writes, []); assert.match(text(s.render()), /结束时间必须晚于开始时间/);
});
test('mobile valid leave input submits offset times and blank reason remains visible after validation error', async () => {
  const s = setup('mobile', { initialSection: 'leave' });
  function press(label) { const n = nodes(s.render()).find(n => n.type === 'button' && text(n) === label); assert.ok(n); return n.props.onPress(); }
  function input(label, value) { const n = nodes(s.render()).find(n => n.type === 'input' && n.props.accessibilityLabel === label); assert.ok(n); n.props.onChangeText(value); }
  press('假别：当前年假');
  input('请假开始时间（设备本地）', '2026-11-15T09:00'); input('请假结束时间（设备本地）', '2026-11-15T10:00'); input('请假原因', '  ');
  await press('提交请假申请');
  assert.deepEqual(s.writes, []); assert.match(text(s.render()), /原因需填写/);
  assert.equal(nodes(s.render()).find(n => n.type === 'input' && n.props.accessibilityLabel === '请假开始时间（设备本地）').props.value, '2026-11-15T09:00');
  input('请假原因', '事'); await press('提交请假申请');
  const body = JSON.parse(s.writes[0][1].body);
  assert.deepEqual(Object.keys(body).sort(), ['endAt', 'leaveTypeId', 'reason', 'startAt']);
  assert.match(body.startAt, /[+-]\d\d:\d\d$/);
  assert.equal(body.reason, '事');
});

test('web headquarters settings use loaded versions and include inactive leave types', async () => {
  const s = setup('web', { canManageSettings: true, initialSection: 'settings' });
  const out = s.render();
  assert.ok(s.reads.includes('/leave-types?includeInactive=true'));
  const settings = nodes(out).find(n => n.type === 'form' && text(n).includes('保存公司时区'));
  settings.props.onSubmit({ values: { timeZone: 'Asia/Shanghai' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.writes[0], ['/attendance/settings', 'PUT', { expectedVersion: 2, timeZone: 'Asia/Shanghai' }]);
  const typeForm = nodes(s.render()).find(n => n.type === 'form' && text(n).includes('保存假别 ANNUAL'));
  typeForm.props.onSubmit({ values: { name: '更名年假', active: 'false' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.writes.at(-1), ['/leave-types/annual', 'PATCH', { expectedVersion: 1, name: '更名年假', active: false }]);
  assert.equal(nodes(setup('web').render()).some(n => n.type === 'button' && text(n) === '基础配置'), false);
});
test('mobile correction sends only business fields with offset and supports own withdrawal', async () => {
  const s = setup('mobile', { initialSection: 'correction' });
  function input(label, value) { nodes(s.render()).find(n => n.type === 'input' && n.props.accessibilityLabel === label).props.onChangeText(value); }
  input('补卡公司业务日', '2020-01-02'); input('补卡时间（设备本地）', '2020-01-02T09:00'); input('补卡原因', '本人漏卡补正');
  const submit = nodes(s.render()).find(n => n.type === 'button' && text(n) === '提交补卡申请');
  await submit.props.onPress();
  const body = JSON.parse(s.writes[0][1].body);
  assert.deepEqual(Object.keys(body).sort(), ['punchType', 'reason', 'requestedAt', 'workDate']);
  assert.match(body.requestedAt, /[+-]\d\d:\d\d$/);
  await nodes(s.render()).find(n => n.type === 'button' && text(n) === '撤回补卡').props.onPress();
  assert.equal(s.writes.at(-1)[0], '/attendance/corrections/correction/withdraw');
});

test('web reason accepts one character, caps at1000 and form reflects the contract', async () => {
  const s = setup('web', { initialSection: 'leave' });
  const form = nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '本人请假申请');
  const reason = nodes(form).find(n => n.type === 'input' && n.props.name === 'reason');
  assert.equal(reason.props.minLength, 1); assert.equal(reason.props.maxLength, 1000);
  const values = { leaveTypeId: 'annual', startAt: '2026-11-15T09:00', endAt: '2026-11-15T10:00', reason: '长'.repeat(1001) };
  form.props.onSubmit({ values }); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.writes, []);
  nodes(s.render()).find(n => n.type === 'form' && n.props['aria-label'] === '本人请假申请').props.onSubmit({ values: { ...values, reason: '事' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.writes[0][2].reason, '事');
});
