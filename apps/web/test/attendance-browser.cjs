/* All business APIs are intercepted; no real attendance or leave data is modified. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3021';
const employee = { id: 'e1', employeeNo: 'E100', fullName: '考勤测试员工' };
const settings = { timeZone: 'UTC', version: 2 };
const types = [{ id: 'annual', code: 'ANNUAL', name: '当前年假', active: true, version: 1 }, { id: 'disabled', code: 'OLD', name: '已停用假别', active: false, version: 3 }];
const punches = [{ id: 'old', employee, type: 'IN', occurredAt: '2026-11-01T09:00:00Z', source: 'IOS', workDate: null, businessTimeZone: null, recordedAt: null }];
const leaves = [], corrections = [], writes = [], reads = [];
let actor = 'hr', failPunch = true;
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  await page.addInitScript(() => localStorage.setItem("northstar.uiLocale", "zh-CN"));
  page.setDefaultTimeout(6000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.replace('/api/v1', ''), method = request.method();
    const body = method === 'GET' ? null : request.postDataJSON();
    let data = [], status = 200;
    if (method === 'GET') reads.push({ path, query: url.search }); else if (path !== '/auth/login') writes.push({ path, method, body });
    if (path === '/auth/login') { actor = body.account; data = { accessToken: 'isolated-attendance' }; }
    else if (path === '/me') {
      const permissionCodes = actor === 'denied' ? ['notifications.read_self'] : ['attendance.read', 'attendance.punch', 'attendance.correct', 'leave.read', 'leave.create', 'organization.update'];
      data = { user: { id: actor, displayName: actor, employeeId: actor === 'unlinked' ? null : employee.id, orgUnitId: null, roleCodes: ['HR'] }, permissionCodes, grants: [{ roleCode: 'HR', source: 'DIRECT', sourceId: 'r', dataScope: 'TENANT', orgUnitIds: [], permissionCodes }] };
    } else if (path === '/attendance/settings') {
      if (method === 'PUT') { assert.equal(body.expectedVersion, settings.version); settings.timeZone = body.timeZone; settings.version++; }
      data = settings;
    } else if (path === '/leave-types') {
      if (method === 'POST') { data = { ...body, id: `type${types.length}`, active: true, version: 1 }; types.push(data); }
      else data = url.searchParams.get('includeInactive') === 'true' ? types : types.filter(type => type.active);
    } else if (path.startsWith('/leave-types/') && method === 'PATCH') {
      const type = types.find(type => type.id === path.split('/')[2]); assert.equal(body.expectedVersion, type.version);
      Object.assign(type, { name: body.name, active: body.active, version: type.version + 1 }); data = type;
    } else if (['/attendance/punches', '/leave-requests', '/attendance/corrections'].includes(path)) {
      const items = path === '/attendance/punches' ? punches : path === '/leave-requests' ? leaves : corrections;
      if (method === 'GET') {
        assert.equal(url.searchParams.get('pageSize'), '20');
        const visible = actor === 'unlinked' && url.searchParams.get('mine') === 'true' ? [] : items;
        data = { items: visible.slice((Number(url.searchParams.get('page')) - 1) * 20, Number(url.searchParams.get('page')) * 20), page: Number(url.searchParams.get('page')), pageSize: 20, total: visible.length, linked: actor !== 'unlinked', timeZone: settings.timeZone };
      } else if (path === '/attendance/punches') {
        assert.deepEqual(Object.keys(body).sort(), ['idempotencyKey', 'type']);
        assert.match(body.idempotencyKey, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        if (failPunch) { failPunch = false; status = 503; data = { code: 'INTERNAL_ERROR' }; }
        else { data = { id: 'new', employee, type: body.type, occurredAt: new Date().toISOString(), source: 'SELF_SERVICE', workDate: '2026-11-15', businessTimeZone: settings.timeZone, recordedAt: new Date().toISOString() }; items.push(data); status = 201; }
      } else {
        assert.equal('employeeId' in body, false); assert.equal('status' in body, false);
        assert.match(body.startAt || body.requestedAt, /[+-]\d\d:\d\d$/);
        data = { ...body, id: path === '/leave-requests' ? `leave${leaves.length}` : `correction${corrections.length}`, employee, status: 'PENDING', workflowId: 'workflow', createdAt: new Date().toISOString(), ...(path === '/leave-requests' ? { leaveTypeName: '申请时年假', leaveTypeNameSnapshot: '申请时年假' } : { businessTimeZone: settings.timeZone }) }; items.push(data); status = 201;
      }
    } else if (/\/(leave-requests|attendance\/corrections)\/[^/]+\/withdraw$/.test(path)) {
      assert.equal(method, 'POST'); const items = path.startsWith('/leave-requests') ? leaves : corrections;
      data = items.find(item => item.id === path.split('/').at(-2)); assert.equal(data.status, 'PENDING'); data.status = 'WITHDRAWN';
    } else if (path === '/notifications') data = { items: [], page: 1, pageSize: 20, total: 0, unreadCount: 0 };
    else { status = 404; data = { message: `Unexpected isolated ${method} ${path}` }; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const login = async account => { const language = button(page, 'Idioma: Português (Brasil)'); if (account !== 'hr') await language.click(); await page.getByLabel('工号 / 账号', { exact: true }).fill(account); await page.getByLabel('密码', { exact: true }).fill('isolated-password'); await button(page, '登录工作台').click(); await button(page, '退出登录').waitFor(); };
  try {
    await page.goto(`${origin}/attendance`); await login('hr');
    const panel = page.getByRole('region', { name: '考勤与假期', exact: true });
    await panel.getByText(/记录业务日[:：]\s*旧记录未保存/).waitFor();
    await button(panel, '上班打卡').click(); await panel.getByText('暂时无法完成请求，请稍后重试。', { exact: true }).waitFor();
    const meReads = reads.filter(item => item.path === '/me').length;
    await button(panel, '上班打卡').click(); await panel.getByText(/来源 本人打卡/).waitFor();
    assert.equal(writes[0].body.idempotencyKey, writes[1].body.idempotencyKey);
    assert.equal(reads.filter(item => item.path === '/me').length, meReads, 'attendance writes only refresh local data');
    await panel.getByLabel('公司日期从', { exact: true }).fill('2026-11-01'); await panel.getByLabel('公司日期至', { exact: true }).fill('2026-11-15');
    await Promise.all([page.waitForResponse(response => response.url().includes('from=2026-11-01') && response.url().includes('to=2026-11-15')), button(panel, '查询打卡日期').click()]);
    await Promise.all([page.waitForResponse(response => response.url().includes('/attendance/punches?mine=false')), button(panel, '查看授权范围记录').click()]);
    await button(panel, '返回本人记录').click();
    await button(panel, '请假').click();
    const leaveForm = panel.getByRole('form', { name: '本人请假申请', exact: true });
    await leaveForm.getByLabel('假别', { exact: true }).selectOption('annual');
    await leaveForm.getByLabel('请假开始时间（设备本地）', { exact: true }).fill('2030-01-01T10:00');
    await leaveForm.getByLabel('请假结束时间（设备本地）', { exact: true }).fill('2030-01-01T09:00');
    await leaveForm.getByLabel('请假原因', { exact: true }).fill('本人年假申请'); await button(leaveForm, '提交请假申请').click();
    await panel.getByText('结束时间必须晚于开始时间。', { exact: true }).waitFor();
    assert.equal(await leaveForm.getByLabel('请假原因', { exact: true }).inputValue(), '本人年假申请');
    await leaveForm.getByLabel('请假结束时间（设备本地）', { exact: true }).fill('2030-01-01T11:00'); await button(leaveForm, '提交请假申请').click();
    await button(panel, '撤回请假').waitFor(); await button(panel, '撤回请假').click(); await panel.getByText(/已撤回 ·/).waitFor();
    await button(panel, '补卡').click(); const correctionForm = panel.getByRole('form', { name: '本人补卡申请', exact: true });
    await correctionForm.getByLabel('补卡公司业务日', { exact: true }).fill('2026-11-01');
    await correctionForm.getByLabel('补卡时间（设备本地）', { exact: true }).fill('2026-11-01T09:00');
    await correctionForm.getByLabel('补卡原因', { exact: true }).fill('本人漏卡补正'); await button(correctionForm, '提交补卡申请').click();
    await button(panel, '撤回补卡').waitFor(); await panel.getByText(/时区快照 UTC/).waitFor();
    await button(panel, '撤回补卡').click(); await panel.getByText(/已撤回 ·/).waitFor();
    await button(panel, '基础配置').click();
    await panel.getByLabel('公司 IANA 时区', { exact: true }).fill('Asia/Shanghai'); await button(panel, '保存公司时区').click();
    await panel.getByText(/公司当前业务时区：Asia\/Shanghai/).waitFor();
    await panel.getByLabel('ANNUAL 名称', { exact: true }).fill('更名后年假'); await button(panel, '保存假别 ANNUAL').click();
    await panel.getByLabel('ANNUAL 名称', { exact: true }).waitFor();
    await panel.getByLabel('OLD 状态', { exact: true }).selectOption('true'); await button(panel, '保存假别 OLD').click();
    await button(panel, '请假').click(); await panel.getByRole('heading', { name: /申请时年假/ }).waitFor();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(() => { const sider = document.querySelector('.admin-sider'); return sider?.classList.contains('ant-layout-sider-collapsed') && !sider.getAnimations().some(animation => animation.playState === 'running' || animation.pending); }, undefined, { timeout: 5000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `No document overflow at ${width}px`);
    }
    await page.setViewportSize({ width: 1440, height: 1100 }); await button(page, '退出登录').click(); await login('unlinked');
    await panel.getByText(/账号尚未绑定员工档案/).waitFor(); await button(panel, '打卡记录').click(); assert.equal(await button(panel, '上班打卡').isDisabled(), true);
    await button(page, '退出登录').click(); const count = reads.filter(item => item.path.startsWith('/attendance')).length; await login('denied');
    await page.getByText('暂无此页面权限', { exact: true }).waitFor(); assert.equal(reads.filter(item => item.path.startsWith('/attendance')).length, count);
    assert.deepEqual(errors, []);
    console.log('MILESTONE: 打卡幂等重试、本人申请撤回、范围查询、总部配置、窄屏和权限验证 PASS');
  } catch (error) { await page.screenshot({ path: '/tmp/attendance-browser-failure.png', fullPage: true }); throw error; }
  finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
