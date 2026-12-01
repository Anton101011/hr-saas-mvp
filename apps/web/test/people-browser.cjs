/* All APIs are intercepted. Employee, account and password values below are test fixtures only. */
const assert = require('node:assert/strict'), fs = require('node:fs/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3021';
const policy = (readMode, editable) => ({ readMode, editable, source: 'FIELD_POLICY', writeSource: 'FIELD_POLICY' });
const base = { status: 'PRE_ONBOARDING', hireDate: '2026-11-01', profileVersion: 7, canEditProfile: true, canConfirmArrival: false, canManageAccount: false, orgUnit: { id: 'org', name: '测试组织' }, position: { id: 'position', code: 'POS', title: '测试岗位' } };
const employees = [
  { ...base, id: 'hidden', employeeNo: 'E100', fullName: '隐藏字段员工', canConfirmArrival: true, email: 'CANARY_HIDDEN_EMAIL', phone: 'CANARY_MASKED_PHONE', fieldAccess: { email: policy('HIDDEN', true), phone: policy('MASKED', true) } },
  { ...base, id: 'full', employeeNo: 'E200', fullName: '可维护员工', canManageAccount: true, email: 'original@example.test', phone: '+551100000000', fieldAccess: { email: policy('FULL', true), phone: policy('FULL', false) } },
  { ...base, id: 'link', employeeNo: 'E300', fullName: '绑定账号员工', canManageAccount: true, email: null, phone: null, fieldAccess: { email: policy('HIDDEN', false), phone: policy('HIDDEN', false) } },
];
const accounts = new Map();
const existing = { id: 'existing', displayName: '既有未绑定账号', email: 'existing@example.test', status: 'ACTIVE', sessionVersion: 4, mustChangePassword: false };
const selfProfile = { id: 'self-employee', employeeNo: 'SELF1', fullName: '本人档案', email: 'self@example.test', phone: '+551188888888', hireDate: '2026-01-01', status: 'ACTIVE', profileVersion: 3, organization: { id: 'org', code: 'ORG', name: '本人组织', type: 'TEAM' }, position: { id: 'position', code: 'POS', title: '本人岗位', grade: null } };
let actor = 'admin', failProfile = true;
const reads = [], writes = [];
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, acceptDownloads: true });
  await page.addInitScript(() => { localStorage.setItem('northstar.uiLocale', 'zh-CN'); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { window.__copiedFixture = value; } } }); });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname.replace('/api/v1', ''), method = req.method(), body = method === 'GET' ? null : req.postDataJSON();
    let data = [], status = 200;
    if (method === 'GET') reads.push({ path, query: Object.fromEntries(url.searchParams) }); else if (path !== '/auth/login') writes.push({ path, method, body });
    if (path === '/auth/login') { actor = body.account; data = { accessToken: 'people-fixture-token', passwordChangeRequired: false }; }
    else if (path === '/me') {
      const permissionCodes = actor === 'admin' ? ['employees.read', 'employees.create', 'employees.update', 'rbac.users.assign_roles'] : actor === 'creator' ? ['employees.create'] : actor === 'viewer' ? ['employees.read'] : ['notifications.read_self'];
      data = { user: { id: actor, displayName: actor, employeeId: actor === 'self' ? 'self-employee' : null, orgUnitId: null, roleCodes: ['PEOPLE'] }, permissionCodes, grants: [{ roleCode: 'PEOPLE', source: 'DIRECT', sourceId: 'role', dataScope: 'TENANT', orgUnitIds: [], permissionCodes }] };
    } else if (path === '/employees/form-metadata') { assert.ok(['admin', 'creator'].includes(actor)); data = { canCreate: true, fields: { email: { editable: false }, phone: { editable: false } } }; }
    else if (path === '/employees/form-options') { assert.ok(['admin', 'creator'].includes(actor)); data = { orgUnits: [{ id: 'org', code: 'ORG', name: '测试组织', type: 'TEAM' }], positions: [{ id: 'position', code: 'POS', title: '测试岗位', orgUnitId: 'org' }] }; }
    else if (path === '/employees' && method === 'GET') {
      assert.ok(['admin', 'viewer'].includes(actor));
      const q = url.searchParams.get('q') || ''; const items = employees.filter(employee => (!q || employee.employeeNo.includes(q) || employee.fullName.includes(q)) && (!url.searchParams.get('status') || employee.status === url.searchParams.get('status')));
      data = { items, page: Number(url.searchParams.get('page')), pageSize: 20, total: items.length };
    } else if (path === '/employees' && method === 'POST') {
      assert.ok(['admin', 'creator'].includes(actor)); assert.equal('email' in body, false); assert.equal('phone' in body, false);
      data = { ...base, id: `created-${employees.length}`, employeeNo: body.employeeNo, fullName: body.fullName, hireDate: body.hireDate || null, profileVersion: 1, email: null, phone: null, canConfirmArrival: true, fieldAccess: { email: policy('HIDDEN', false), phone: policy('HIDDEN', false) } }; employees.push(data); status = 201;
    } else if (path === '/employee-accounts/eligible') {
      assert.equal(actor, 'admin'); assert.equal(url.searchParams.get('employeeId'), 'link'); data = url.searchParams.get('search') === 'existing' ? [existing] : [];
    } else if (/^\/employees\/[^/]+\/account(?:\/(link|reset-password))?$/.test(path)) {
      assert.equal(actor, 'admin'); const [, , employeeId, , action] = path.split('/');
      if (method === 'GET') data = { linked: accounts.has(employeeId), account: accounts.get(employeeId) ?? null };
      else if (action === 'link') { assert.deepEqual(body, { userId: 'existing', expectedSessionVersion: 4 }); existing.sessionVersion++; accounts.set(employeeId, existing); data = { account: existing }; }
      else if (action === 'reset-password') { const account = accounts.get(employeeId); assert.equal(body.expectedSessionVersion, account.sessionVersion); account.sessionVersion++; account.mustChangePassword = true; data = { account, temporaryPassword: 'ResetFixturePassword1234567' }; }
      else { assert.deepEqual(Object.keys(body), ['email']); const account = { id: 'provisioned', displayName: '可维护员工', email: body.email, status: 'ACTIVE', sessionVersion: 1, mustChangePassword: true }; accounts.set(employeeId, account); data = { account, temporaryPassword: 'ProvisionFixturePassword123456' }; status = 201; }
    } else if (/^\/employees\/[^/]+(?:\/(profile|confirm-arrival))?$/.test(path)) {
      const [, , id, action] = path.split('/'); const employee = employees.find(employee => employee.id === id);
      if (action === 'profile') {
        assert.equal(actor, 'admin'); assert.equal(body.expectedVersion, employee.profileVersion);
        for (const key of Object.keys(body)) assert.ok(['expectedVersion', 'reason', 'fullName', 'email', 'phone'].includes(key));
        if (failProfile) { failProfile = false; status = 409; data = { message: '资料版本冲突，请刷新重试' }; }
        else { for (const key of ['fullName', 'email', 'phone']) if (key in body) employee[key] = body[key]; employee.profileVersion++; data = { id, profileVersion: employee.profileVersion }; }
      } else if (action === 'confirm-arrival') { assert.equal(actor, 'admin'); employee.status = 'ACTIVE'; employee.canConfirmArrival = false; data = { id, status: 'ACTIVE' }; }
      else data = actor === 'viewer' ? { ...employee, canEditProfile: false, canConfirmArrival: false, canManageAccount: false } : employee;
    } else if (path === '/me/profile' || path === '/me/profile/download') data = actor === 'unlinked' ? { linked: false, asOf: '2026-11-19T00:00:00Z', profile: null } : { linked: true, asOf: '2026-11-19T00:00:00Z', profile: { ...selfProfile, privateDebug: 'CANARY_PROFILE_EXTRA' }, privateAudit: 'CANARY_TOP_EXTRA' };
    else if (path === '/notifications') data = { items: [], page: 1, pageSize: 20, total: 0, unreadCount: 0 };
    else { status = 404; data = { message: `Unexpected isolated ${method} ${path}` }; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const login = async account => { await page.getByLabel('工号 / 账号', { exact: true }).fill(account); await page.getByLabel('密码', { exact: true }).fill('people-fixture-password'); await button(page, '登录').click(); await button(page, '退出登录').waitFor(); };
  const open = async (panel, employeeNo) => { const row = panel.locator('article').filter({ has: page.getByRole('heading', { name: new RegExp(`^${employeeNo} ·`) }) }); await button(row, '查看员工档案').click(); const detail = panel.getByRole('region', { name: '员工档案详情', exact: true }); await detail.getByRole('heading', { name: new RegExp(`^${employeeNo} ·`) }).waitFor(); return detail; };
  try {
    await page.goto(`${origin}/people`); await login('admin'); const panel = page.getByRole('region', { name: '员工档案管理', exact: true });
    let detail = await open(panel, 'E100'); assert.doesNotMatch(await detail.innerText(), /CANARY_HIDDEN_EMAIL|CANARY_MASKED_PHONE/);
    assert.equal(await detail.locator('input[name=email], input[name=phone]').count(), 0); assert.equal(reads.some(read => read.path === '/employees/hidden/account'), false);
    await button(detail, '确认到岗').click(); await detail.getByText(/^在职 ·/).waitFor(); assert.equal(await button(detail, '确认到岗').count(), 0);
    detail = await open(panel, 'E200'); let form = detail.getByRole('form', { name: '修改员工资料', exact: true });
    assert.equal(await form.locator('input[name=employeeNo], input[name=phone]').count(), 0);
    await form.getByLabel('员工姓名', { exact: true }).fill('更正后的姓名'); await form.getByLabel('资料修改原因', { exact: true }).fill('更正姓名'); await button(form, '保存资料修改').click(); await panel.getByText('资料版本冲突，请刷新重试', { exact: true }).waitFor(); assert.equal(await form.getByLabel('员工姓名', { exact: true }).inputValue(), '更正后的姓名');
    await button(form, '保存资料修改').click(); await detail.getByText(/资料版本 8/).waitFor(); assert.deepEqual(writes.filter(write => write.path.endsWith('/profile')).at(-1).body, { expectedVersion: 7, reason: '更正姓名', fullName: '更正后的姓名' });
    form = detail.getByRole('form', { name: '修改员工资料', exact: true }); await form.getByLabel('明确清空邮箱', { exact: true }).check(); await form.getByLabel('资料修改原因', { exact: true }).fill('主动清空'); await button(form, '保存资料修改').click(); await detail.getByText(/资料版本 9/).waitFor(); assert.deepEqual(writes.filter(write => write.path.endsWith('/profile')).at(-1).body, { expectedVersion: 8, reason: '主动清空', email: null });
    const accountPanel = detail.getByRole('region', { name: '员工账号维护', exact: true }); await accountPanel.getByLabel('新账号登录邮箱', { exact: true }).fill('new@example.test'); await button(accountPanel, '开通本地账号').click(); await accountPanel.getByText('ProvisionFixturePassword123456', { exact: true }).waitFor(); await button(accountPanel, '复制临时密码并清除').click(); assert.equal(await accountPanel.getByText('ProvisionFixturePassword123456', { exact: true }).count(), 0); assert.equal(await page.evaluate(() => window.__copiedFixture), 'ProvisionFixturePassword123456');
    await Promise.all([page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/employees/full/account')), button(accountPanel, '刷新账号资料').click()]); assert.equal(await accountPanel.getByText('ProvisionFixturePassword123456', { exact: true }).count(), 0);
    accounts.get('full').status = 'DISABLED'; await accountPanel.getByLabel('重置密码原因', { exact: true }).fill('协助本人重置'); await button(accountPanel, '重置为临时密码').click(); await accountPanel.getByText('ResetFixturePassword1234567', { exact: true }).waitFor(); await accountPanel.getByText(/状态：DISABLED/).waitFor(); await button(accountPanel, '已交付，清除临时密码').click(); assert.equal(await accountPanel.getByText('ResetFixturePassword1234567', { exact: true }).count(), 0);
    detail = await open(panel, 'E300'); const link = detail.getByRole('region', { name: '员工账号维护', exact: true }); await link.getByLabel('查找既有未绑定账号', { exact: true }).fill('existing'); await button(link, '查询可绑定账号').click(); await link.getByLabel('可绑定账号', { exact: true }).selectOption('existing'); await button(link, '绑定既有账号').click(); await link.getByText(/会话版本 5/).waitFor(); assert.equal(await button(link, '绑定既有账号').count(), 0); assert.equal(reads.some(read => read.path === '/users'), false);
    await panel.locator('summary').filter({ hasText: '新增待入职档案' }).click(); const creation = panel.getByRole('form', { name: '新增员工档案', exact: true });
    assert.equal(await creation.getByLabel('新员工邮箱', { exact: true }).count(), 0); assert.equal(await creation.getByLabel('新员工电话', { exact: true }).count(), 0);
    await creation.getByLabel('入职组织', { exact: true }).selectOption('org'); await creation.getByLabel('入职岗位', { exact: true }).selectOption('position'); await creation.getByLabel('计划入职日期', { exact: true }).fill('2030-01-01'); assert.equal(await creation.getByLabel('入职组织', { exact: true }).inputValue(), ''); assert.equal(await creation.getByLabel('入职岗位', { exact: true }).inputValue(), '');
    await creation.getByLabel('新员工工号', { exact: true }).fill('E400'); await creation.getByLabel('新员工姓名', { exact: true }).fill('新建待入职员工'); await creation.getByLabel('入职组织', { exact: true }).selectOption('org'); await creation.getByLabel('入职岗位', { exact: true }).selectOption('position'); await creation.getByLabel('入职工作量 FTE', { exact: true }).fill('0.5'); await creation.getByLabel('入职占编 HC', { exact: true }).selectOption('0'); await button(creation, '保存待入职档案').click(); await panel.getByRole('region', { name: '员工档案详情', exact: true }).getByRole('heading', { name: 'E400 · 新建待入职员工', exact: true }).waitFor();
    assert.deepEqual(writes.filter(write => write.path === '/employees').at(-1).body, { employeeNo: 'E400', fullName: '新建待入职员工', orgUnitId: 'org', positionId: 'position', workloadFte: 0.5, hcUnits: 0, hireDate: '2030-01-01' }); assert.equal(reads.some(read => ['/org-units', '/positions'].includes(read.path)), false);
    for (const width of [320, 390]) { await page.setViewportSize({ width, height: 1000 }); await page.waitForFunction(() => { const sider = document.querySelector('.admin-sider'); return sider?.classList.contains('ant-layout-sider-collapsed') && !sider.getAnimations().some(animation => animation.playState === 'running' || animation.pending); }, undefined, { timeout: 5000 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `People fits ${width}px`); assert.equal(await panel.evaluate(element => element.scrollWidth > element.clientWidth + 1), false); }
    await page.setViewportSize({ width: 1440, height: 1100 }); await button(page, '退出登录').click(); await login('viewer'); detail = await open(panel, 'E200'); assert.equal(await detail.getByRole('form', { name: '修改员工资料', exact: true }).count(), 0); assert.equal(await detail.getByRole('region', { name: '员工账号维护', exact: true }).count(), 0);
    await button(page, '退出登录').click(); const listCount = reads.filter(read => read.path === '/employees').length; await login('creator');
    await panel.locator('summary').filter({ hasText: '新增待入职档案' }).click();
    const createOnly = panel.getByRole('form', { name: '新增员工档案', exact: true });
    await createOnly.getByLabel('新员工工号', { exact: true }).fill('E500'); await createOnly.getByLabel('新员工姓名', { exact: true }).fill('只创建权限建档');
    await createOnly.getByLabel('入职组织', { exact: true }).selectOption('org'); await createOnly.getByLabel('入职岗位', { exact: true }).selectOption('position'); await button(createOnly, '保存待入职档案').click();
    await panel.getByText('已保存，员工资料已刷新。', { exact: true }).waitFor(); assert.equal(reads.filter(read => read.path === '/employees').length, listCount); assert.equal(await panel.getByRole('region', { name: '员工档案详情', exact: true }).count(), 0);
    await button(page, '退出登录').click(); await login('unlinked'); await button(page, '我的个人信息').click();
    const unlinked = page.getByRole('dialog', { name: '我的个人信息', exact: true }); await unlinked.getByText('账号尚未绑定员工档案。', { exact: true }).waitFor(); assert.equal(await button(unlinked, '下载本人信息 JSON').count(), 0); await unlinked.locator('.ant-drawer-close').click();
    await button(page, '退出登录').click(); await login('self'); await button(page, '我的个人信息').click(); const mine = page.getByRole('dialog', { name: '我的个人信息', exact: true }); await mine.getByText('SELF1 · 本人档案 · 在职', { exact: true }).waitFor(); const download = page.waitForEvent('download'); await button(mine, '下载本人信息 JSON').click(); const file = await download; assert.equal(file.suggestedFilename(), 'my-profile.json'); const target = '/tmp/my-profile-ui-fixture.json'; await file.saveAs(target); const exported = JSON.parse(await fs.readFile(target, 'utf8')); assert.deepEqual(exported, { linked: true, asOf: '2026-11-19T00:00:00Z', profile: selfProfile }); assert.doesNotMatch(JSON.stringify(exported), /CANARY_/);
    assert.deepEqual(errors, []); console.log('MILESTONE: 员工字段授权、dirty修改与显式清空、账号开通绑定重置、日期选项及本人JSON下载验证 PASS');
  } catch (error) {
    console.error('PEOPLE_GEOMETRY', JSON.stringify(await page.evaluate(() => ({ viewport: innerWidth, documentWidth: document.documentElement.scrollWidth, elements: [...document.querySelectorAll('body *')].map(el => { const rect = el.getBoundingClientRect(), style = getComputedStyle(el); return { tag: el.tagName, cls: el.className, name: el.getAttribute('name'), text: el.textContent?.slice(0, 70), rect: rect.toJSON(), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, minWidth: style.minWidth, whiteSpace: style.whiteSpace, overflowX: style.overflowX }; }).filter(item => item.rect.width > 0 && (item.rect.right > innerWidth + 1 || item.scrollWidth > item.clientWidth + 1 && item.clientWidth > 0)).slice(0, 50) }))));
    await page.screenshot({ path: '/tmp/people-browser-failure.png', fullPage: true }); throw error; }
  finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
