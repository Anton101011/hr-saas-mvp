/* Authentication requests are intercepted; no real account, password or session is changed. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3021';
const temporary = 'TemporaryFixturePassword123';
const replacement = 'abcdefghijkl';
const normalReplacement = 'normalpasswordfixture';
let changed = false, activePassword = temporary, sessionVersion = 1;
const calls = [];
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname.replace('/api/v1', ''), body = req.method() === 'GET' ? null : req.postDataJSON();
    calls.push({ path, authorization: req.headers().authorization, body }); let status = 200, data;
    if (path === '/auth/login') {
      assert.equal(body.password, activePassword);
      data = { accessToken: changed ? `normal-fixture-token-${sessionVersion}` : 'limited-fixture-token', expiresIn: 900, user: { id: 'fixture', displayName: 'fixture', email: 'fixture@example.test', roleCodes: [] }, passwordChangeRequired: !changed };
    } else if (path === '/auth/password') {
      assert.equal(req.headers().authorization, changed ? `Bearer normal-fixture-token-${sessionVersion}` : 'Bearer limited-fixture-token');
      assert.equal(body.newPassword, changed ? normalReplacement : replacement);
      if (body.currentPassword !== activePassword) { status = 400; data = { message: '当前密码不正确' }; }
      else { changed = true; activePassword = body.newPassword; sessionVersion++; data = { changed: true, reauthenticate: true }; }
    } else if (path === '/me') {
      assert.equal(changed, true, 'limited login must never request me');
      assert.equal(req.headers().authorization, `Bearer normal-fixture-token-${sessionVersion}`);
      data = { user: { id: 'fixture', displayName: 'fixture', employeeId: null, orgUnitId: null, roleCodes: [] }, permissionCodes: ['notifications.read_self'], grants: [{ roleCode: 'SELF', source: 'DIRECT', sourceId: 'role', dataScope: 'SELF', orgUnitIds: [], permissionCodes: ['notifications.read_self'] }] };
    } else if (path === '/notifications') { assert.equal(changed, true); data = { items: [], page: 1, pageSize: 20, total: 0, unreadCount: 0 }; }
    else { assert.fail(`Unexpected restricted-session request: ${path}`); }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  const login = async password => {
    await page.getByLabel('工号 / 账号', { exact: true }).fill('fixture'); await page.getByLabel('密码', { exact: true }).fill(password); await page.getByRole('button', { name: '登录', exact: true }).click();
  };
  try {
    await page.goto(`${origin}/notifications`); await login(temporary);
    await page.getByRole('heading', { name: '必须修改密码', exact: true }).waitFor();
    assert.deepEqual(calls.map(call => call.path), ['/auth/login']);
    assert.equal(await page.getByRole('navigation', { name: '工作空间导航' }).count(), 0);
    for (const width of [320, 390]) { await page.setViewportSize({ width, height: 900 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Password screen fits ${width}px`); }
    await page.getByLabel('当前密码', { exact: true }).fill('wrong');
    await page.getByLabel('新密码', { exact: true }).fill(replacement); await page.getByLabel('确认新密码', { exact: true }).fill('mismatchedxxxx');
    await page.getByRole('button', { name: '修改密码并重新登录', exact: true }).click(); await page.getByText('两次填写的新密码不一致。', { exact: true }).waitFor();
    assert.equal(calls.length, 1);
    await page.getByLabel('确认新密码', { exact: true }).fill(replacement); await page.getByRole('button', { name: '修改密码并重新登录', exact: true }).click(); await page.getByText('当前密码不正确', { exact: true }).waitFor();
    assert.equal(calls.some(call => call.path === '/me'), false);
    await page.getByLabel('当前密码', { exact: true }).fill(temporary); await page.getByRole('button', { name: '修改密码并重新登录', exact: true }).click();
    await page.getByRole('heading', { name: '登录工作台', exact: true }).waitFor(); await page.getByText('密码已更新，请重新登录。', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('密码', { exact: true }).inputValue(), ''); assert.equal(calls.some(call => call.path === '/me'), false);
    await login(replacement); await page.getByRole('region', { name: '消息中心', exact: true }).getByText('暂无通知。', { exact: true }).waitFor();
    await page.getByRole('button', { name: '修改密码', exact: true }).click();
    const normal = page.getByRole('dialog', { name: '修改登录密码', exact: true });
    await normal.getByRole('heading', { name: '修改登录密码', exact: true }).waitFor();
    assert.equal(await normal.locator('.login-shell').count(), 0, 'ordinary password form uses compact drawer layout');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(() => { const sider = document.querySelector('.admin-sider'); return sider?.classList.contains('ant-layout-sider-collapsed') && !sider.getAnimations().some(animation => animation.playState === 'running' || animation.pending); }, undefined, { timeout: 5000 });
      await page.waitForFunction(() => {
        const drawer = document.querySelector('.ant-drawer-open .ant-drawer-content-wrapper');
        return !!drawer && !drawer.getAnimations({ subtree: true }).some(animation => animation.playState === 'running' || animation.pending);
      }, undefined, { timeout: 5000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Normal password layout fits ${width}px`);
      assert.equal(await normal.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
    }
    const meBeforeOrdinaryChange = calls.filter(call => call.path === '/me').length;
    await normal.getByLabel('当前密码', { exact: true }).fill(replacement);
    await normal.getByLabel('新密码', { exact: true }).fill(normalReplacement); await normal.getByLabel('确认新密码', { exact: true }).fill(normalReplacement);
    await normal.getByRole('button', { name: '修改密码并重新登录', exact: true }).click();
    await page.getByRole('heading', { name: '登录工作台', exact: true }).waitFor();
    assert.equal(calls.filter(call => call.path === '/me').length, meBeforeOrdinaryChange, 'old ACCESS is cleared without another business read');
    await login(normalReplacement); await page.getByRole('region', { name: '消息中心', exact: true }).getByText('暂无通知。', { exact: true }).waitFor();
    const stored = await page.evaluate(() => [...Object.values(localStorage), ...Object.values(sessionStorage)].join('\n'));
    for (const secret of [temporary, replacement, normalReplacement, 'limited-fixture-token', 'normal-fixture-token-']) assert.equal(stored.includes(secret), false);
    assert.deepEqual(errors, []); console.log('MILESTONE: 强制改密先于业务读取、受限令牌、确认校验、失败重试及清会话重新登录验证 PASS');
  } catch (error) {
    console.error('PASSWORD_GEOMETRY', JSON.stringify(await page.evaluate(() => ({ viewport: innerWidth, documentWidth: document.documentElement.scrollWidth, elements: [...document.querySelectorAll('body *')].map(el => { const rect = el.getBoundingClientRect(), style = getComputedStyle(el); return { tag: el.tagName, cls: el.className, name: el.getAttribute('name'), text: el.textContent?.slice(0, 70), rect: rect.toJSON(), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, minWidth: style.minWidth, whiteSpace: style.whiteSpace, overflowX: style.overflowX }; }).filter(item => item.rect.width > 0 && (item.rect.right > innerWidth + 1 || item.scrollWidth > item.clientWidth + 1 && item.clientWidth > 0)).slice(0, 50) }))));
    await page.screenshot({ path: '/tmp/auth-password-browser-failure.png', fullPage: true }); throw error; }
  finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
