const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { Module, createRequire } = require('node:module');
const ts = require('../../../node_modules/typescript');
const React = createRequire(path.resolve(__dirname, '../package.json'))('react');
function load(relative, overrides = {}) {
  const filename = path.resolve(__dirname, relative);
  const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  const actual = mod.require.bind(mod); mod.require = name => overrides[name] ?? actual(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9, jsx: 4 } }).outputText, filename);
  return mod.exports;
}
function nodes(n) { return !n || typeof n !== 'object' ? [] : Array.isArray(n) ? n.flatMap(nodes) : typeof n.type === 'function' ? nodes(n.type(n.props)) : [n, ...nodes(n.props?.children)]; }
function text(n) { return n == null || typeof n === 'boolean' ? '' : Array.isArray(n) ? n.map(text).join('') : typeof n !== 'object' ? String(n) : typeof n.type === 'function' ? text(n.type(n.props)) : text(n.props?.children); }
const catalogs = load('../../../packages/i18n/src/catalogs.ts').catalogs;
const tr = locale => (_l, key, values = {}) => (catalogs[locale][key] ?? key).replace(/\{([^}]+)\}/g, (_m, name) => String(values[name] ?? ''));
const C = tag => ({ children, ...props }) => React.createElement(tag, props, children);
const native = { ScrollView: C('scroll'), View: C('view'), Text: C('text'), Pressable: C('button'), RefreshControl: C('refresh'), Alert: { alert() {} }, StyleSheet: { create: value => value }, Modal: ({ visible, children }) => visible ? React.createElement('modal', null, children) : null };
const ui = { ui: new Proxy({}, { get: () => ({}) }), Action: ({ title, onPress }) => React.createElement('button', { onPress }, title), RemoteStatus: () => null };
/** Hooks by call order, reset per render, so a test can press and re-render. */
function hooks() {
  let index = 0; const states = [];
  return { reset() { index = 0; }, react: { ...React, useEffect() {}, useState(initial) { const i = index++; if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial; return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } } };
}
const ALL = ['attendance.punch', 'payroll.read_self', 'certificates.read_self', 'training.read', 'learning.read', 'performance.read_self', 'talent.read_self', 'services.read_self', 'warning.read_self', 'workflows.tasks.read_self', 'workflows.instances.read'];
function env(locale, codes = ALL, remote = () => ({ data: null, loading: false, error: '', reload() {} }), request = async () => ({})) {
  const h = hooks();
  const common = { react: h.react, 'react-native': native, '../src/ui': ui, '../src/i18n': { useLocale: () => ({ locale, setLocale() {}, t: tr(locale), formatDate: () => '20/12/2026' }) }, '../src/session': { useSession: () => ({ context: { user: { id: 'me', displayName: 'Ana', employeeId: 'e1', roleCodes: ['EMPLOYEE'] }, permissionCodes: codes }, api: { request }, logout() {}, refreshContext: async () => ({}) }) }, '../src/use-remote': { useRemote: remote } };
  const drawer = load('../../mobile/components/AppDrawer.tsx', common);
  return { h, common, drawer };
}

test('mobile shell has five tabs in the chosen locale, with no hardcoded Chinese', () => {
  for (const locale of ['pt-BR', 'zh-CN']) {
    const { h, common, drawer } = env(locale);
    const overrides = { ...common, 'react-native-safe-area-context': { SafeAreaView: C('safe') }, '../components/AppDrawer': drawer };
    const stubs = ['PasswordChangeScreen', 'MyProfileScreen', 'ServicesScreen', 'LearningScreen', 'AttendanceScreen', 'TimeClockScreen', 'NotificationsScreen', 'MyCostAllocationsScreen', 'MyVirtualOrganizationsScreen', 'AuthorizationScreen', 'JobStandardsScreen', 'HeadcountScreen', 'PayrollScreen', 'CertificatesScreen', 'TrainingScreen', 'PerformanceScreen', 'TalentScreen', 'PeopleRiskScreen', 'LoginScreen', 'OrganizationScreen', 'EmploymentScreen', 'HomeScreen', 'AttendanceCalendar', 'ApprovalsHub', 'MeScreen'];
    for (const name of stubs) overrides[`../components/${name}`] = { [name]: ({ onOpen }) => React.createElement('text', { onOpen }, `[${name}]`) };
    const Shell = load('../../mobile/app/index.tsx', overrides).default;
    const render = () => { h.reset(); return Shell(); };
    const tabs = nodes(render()).filter(node => node.props?.accessibilityRole === 'tab');
    assert.deepEqual(tabs.map(tab => tab.props.accessibilityLabel), ['home', 'attendance', 'approvals', 'messages', 'me'].map(key => catalogs[locale][`tab.${key}`]));
    assert.match(text(render()), /\[HomeScreen\]/);
    tabs[2].props.onPress();
    assert.match(text(render()), /\[ApprovalsHub\]/, 'approvals have their own tab');
    nodes(render()).filter(node => node.props?.accessibilityRole === 'tab')[1].props.onPress();
    const attendance = text(render());
    assert.match(attendance, /\[AttendanceCalendar\]/);
    assert.ok(attendance.includes(catalogs[locale]['attendance.leave_tab']) && attendance.includes(catalogs[locale]['attendance.correction_tab']));
    nodes(render()).filter(node => node.props?.accessibilityRole === 'tab')[0].props.onPress();
    nodes(render()).find(node => node.props?.onOpen).props.onOpen('payroll');
    const page = render();
    assert.match(text(page), /\[PayrollScreen\]/);
    assert.ok(text(page).includes(catalogs[locale]['nav.payroll']), 'a page shows its title in the back bar');
    nodes(page).find(node => node.props?.accessibilityLabel === catalogs[locale]['nav.back']).props.onPress();
    assert.match(text(render()), /\[HomeScreen\]/);
    if (locale === 'pt-BR') assert.doesNotMatch(text(render()), /[\u4e00-\u9fff]/);
  }
});

test('the drawer lists only the functions the account may use, grouped by area', () => {
  const { drawer } = env('zh-CN');
  const pages = codes => drawer.appsFor(codes).map(app => app.page);
  assert.ok(!pages([]).includes('payroll') && !pages([]).includes('clock') && !pages([]).includes('training'));
  assert.ok(pages(ALL).includes('payroll') && pages(ALL).includes('clock') && pages(ALL).includes('training') && pages(ALL).includes('risk'));
  const opened = [];
  let closed = 0;
  const closedTree = drawer.AppDrawer({ visible: false, codes: ALL, onClose() {}, onOpen() {} });
  assert.equal(text(closedTree), '');
  const tree = drawer.AppDrawer({ visible: true, codes: ['payroll.read_self'], onClose: () => { closed += 1; }, onOpen: page => opened.push(page) });
  const output = text(tree);
  assert.ok(output.includes(catalogs['zh-CN']['apps.pay']) && output.includes(catalogs['zh-CN']['apps.attendance']));
  assert.ok(!output.includes(catalogs['zh-CN']['apps.growth']), 'an area with no allowed function is hidden');
  nodes(tree).find(node => node.props?.accessibilityLabel === catalogs['zh-CN']['nav.payroll']).props.onPress();
  assert.deepEqual(opened, ['payroll']);
  assert.equal(closed, 1, 'opening a function closes the drawer');
});

test('home punch button reads 上班打卡 / 下班打卡 from today\'s valid marks and marks on press', () => {
  for (const [marks, key] of [[[], 'home.punch_in'], [[{ status: 'VALID', markedAt: '2026-12-20T11:00:00Z', timeZone: 'America/Sao_Paulo' }], 'home.punch_out'], [[{ status: 'VALID', markedAt: '2026-12-20T11:00:00Z' }, { status: 'DISREGARDED', markedAt: '2026-12-20T12:00:00Z' }], 'home.punch_out']]) {
    const { h, common, drawer } = env('zh-CN');
    let pressed = 0;
    const clock = { L: k => k, locale: 'zh-CN', busy: false, error: '', message: '', receipt: null, queue: [], employeeId: 'e1', profile: { data: null }, marks: { data: { items: marks } }, markNow: async () => { pressed += 1; } };
    const Home = load('../../mobile/components/HomeScreen.tsx', { ...common, './TimeClockScreen': { useTimeClock: () => clock }, './AttendanceCalendar': { AttendanceCalendar: () => React.createElement('text', null, '[calendar]') }, './AppDrawer': drawer }).HomeScreen;
    h.reset();
    const tree = Home({ onOpen() {}, onAttendance() {} });
    const output = text(tree);
    assert.ok(output.includes(catalogs['zh-CN'][key]), `${marks.length} marks → ${key}`);
    assert.match(output, /\[calendar\]/);
    assert.ok(output.includes(catalogs['zh-CN']['home.all_apps']));
    nodes(tree).find(node => node.type === 'button' && text(node).includes(catalogs['zh-CN'][key])).props.onPress();
    assert.equal(pressed, 1);
  }
  const { h, common, drawer } = env('zh-CN', ['payroll.read_self']);
  const Home = load('../../mobile/components/HomeScreen.tsx', { ...common, './TimeClockScreen': { useTimeClock: () => { throw new Error('no punch permission, no clock'); } }, './AttendanceCalendar': { AttendanceCalendar: () => null }, './AppDrawer': drawer }).HomeScreen;
  h.reset();
  assert.doesNotMatch(text(Home({ onOpen() {}, onAttendance() {} })), /上班打卡|下班打卡/);
});

test('approvals hub: done, mine and carbon copies; reading a copy marks it read', async () => {
  const reads = [], posts = [];
  const data = { '/workflow-tasks?status=APPROVED': [{ id: 't1', status: 'APPROVED', assignedAt: '2026-12-01T00:00:00Z', instance: { businessType: 'LEAVE_REQUEST', submittedAt: '2026-12-01T00:00:00Z' } }], '/workflow-tasks?status=REJECTED': [{ id: 't2', status: 'REJECTED', assignedAt: '2026-12-02T00:00:00Z', instance: { businessType: 'ATTENDANCE_CORRECTION', submittedAt: '2026-12-02T00:00:00Z' } }],
    '/workflow-instances': [{ id: 'i1', businessType: 'LEAVE_REQUEST', status: 'PENDING', requesterUserId: 'me', submittedAt: '2026-12-03T00:00:00Z' }, { id: 'i2', businessType: 'HC_REQUEST', status: 'PENDING', requesterUserId: 'other', submittedAt: '2026-12-04T00:00:00Z' }],
    '/workflow-cc': [{ id: 'c1', instanceId: 'i9', businessType: 'LEAVE_REQUEST', businessId: 'b', status: 'APPROVED', submittedAt: '2026-12-05T00:00:00Z', requesterName: 'Bruno', readAt: null }] };
  const { h, common } = env('zh-CN', ALL, url => { reads.push(url); return { data: url ? data[url] : null, loading: false, error: '', reload() {} }; }, async (url, init) => { posts.push([url, init.method]); return {}; });
  const Hub = load('../../mobile/components/ApprovalsHub.tsx', { ...common, './ApprovalScreen': { ApprovalScreen: () => React.createElement('text', null, '[pending]') } }).ApprovalsHub;
  const render = () => { h.reset(); return Hub({}); };
  const tabs = () => nodes(render()).filter(node => node.props?.accessibilityRole === 'tab');
  assert.deepEqual(tabs().map(tab => text(tab)), ['pending', 'done', 'mine', 'cc'].map(key => catalogs['zh-CN'][`approvals.${key}`]));
  assert.match(text(render()), /\[pending\]/);
  tabs()[1].props.onPress();
  const done = text(render());
  assert.ok(done.includes(catalogs['zh-CN']['approvals.status_APPROVED']) && done.includes(catalogs['zh-CN']['approvals.status_REJECTED']));
  tabs()[2].props.onPress();
  assert.equal(nodes(render()).filter(node => node.type === 'button' && node.props.style && !node.props.accessibilityRole).length, 1, 'mine lists only my own requests');
  tabs()[3].props.onPress();
  const cc = render();
  assert.match(text(cc), /Bruno/);
  assert.match(text(cc), /●/);
  nodes(cc).find(node => node.type === 'button' && text(node).includes('Bruno')).props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(posts, [['/workflow-cc/c1/read', 'POST']]);
  const limited = env('zh-CN', ['workflows.tasks.read_self']);
  const LimitedHub = load('../../mobile/components/ApprovalsHub.tsx', { ...limited.common, './ApprovalScreen': { ApprovalScreen: () => null } }).ApprovalsHub;
  limited.h.reset();
  assert.equal(nodes(LimitedHub({})).filter(node => node.props?.accessibilityRole === 'tab').length, 3, 'no instance-read permission, no "my requests" tab');
});

test('attendance calendar loads the month up to today and opens the attendance tab from home', () => {
  const urls = [];
  const { h, common } = env('pt-BR', ALL, url => { urls.push(url); return { data: { items: [{ workDate: '2026-12-01', status: 'NORMAL', workedMinutes: 480, scheduledMinutes: 480, overtimeMinutes: 0, violations: [] }] }, loading: false, error: '', reload() {} }; });
  const Calendar = load('../../mobile/components/AttendanceCalendar.tsx', common).AttendanceCalendar;
  let opened = 0;
  h.reset();
  const tree = Calendar({ compact: true, onOpen: () => { opened += 1; } });
  const now = new Date(), pad = v => String(v).padStart(2, '0'), month = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  assert.equal(urls[0], `/time/me/days?from=${month}-01&to=${month}-${pad(now.getDate())}`);
  const days = nodes(tree).filter(node => /^\d{4}-\d{2}-\d{2}/.test(node.props?.accessibilityLabel ?? ''));
  assert.equal(days.length, new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate());
  days[0].props.onPress();
  assert.equal(opened, 1);
  nodes(tree).find(node => node.props?.accessibilityLabel === catalogs['pt-BR']['cal.next']).props.onPress();
  h.reset(); Calendar({ compact: true });
  assert.equal(urls.at(-1), null, 'a future month is not requested');
});
