/* All business API requests are intercepted; no real inbox is read or changed. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3021';
const notifications = Array.from({ length: 25 }, (_, index) => ({ id: `n${index + 1}`, eventType: 'APPROVAL_FINISHED', title: `通知 ${index + 1}`, body: index === 0 ? '<img src=x onerror=alert(1)>这是一条纯文本通知' : `通知正文 ${index + 1}`, businessType: 'UNRECOGNIZED_BUSINESS', businessId: 'arbitrary-id', readAt: index === 1 ? '2026-11-15T01:00:00Z' : null, createdAt: '2026-11-15T00:00:00Z' }));
let actor = 'reader', rejectMark = true, rejectList = false, empty = false;
const reads = [], writes = [];
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url());
    const path = url.pathname.replace('/api/v1', '');
    let data = [], status = 200;
    if (request.method() === 'GET') reads.push(path);
    if (path === '/auth/login') { actor = request.postDataJSON().account; data = { accessToken: 'isolated-notifications' }; }
    else if (path === '/me') {
      const permissionCodes = actor === 'denied' ? ['workflows.tasks.read_self'] : ['notifications.read_self'];
      data = { user: { id: actor, displayName: actor, employeeId: null, orgUnitId: null, roleCodes: ['READER'] }, permissionCodes, grants: [{ roleCode: 'READER', source: 'DIRECT', sourceId: 'reader', dataScope: 'SELF', orgUnitIds: [], permissionCodes }] };
    } else if (path === '/notifications') {
      assert.notEqual(actor, 'denied', 'denied route must not fetch the inbox');
      if (rejectList) { status = 503; data = { message: '消息读取暂时失败' }; }
      else {
        const pageNumber = Number(url.searchParams.get('page'));
        assert.equal(url.searchParams.get('pageSize'), '20');
        const items = empty ? [] : notifications.filter(item => url.searchParams.get('unreadOnly') !== 'true' || !item.readAt);
        data = { items: items.slice((pageNumber - 1) * 20, pageNumber * 20), page: pageNumber, pageSize: 20, total: items.length, unreadCount: empty ? 0 : notifications.filter(item => !item.readAt).length };
      }
    } else if (/^\/notifications\/[^/]+\/read$/.test(path)) {
      assert.equal(request.method(), 'POST');
      writes.push(path);
      if (rejectMark) { status = 503; data = { message: '标记已读失败，请稍后重试' }; }
      else { data = notifications.find(item => item.id === path.split('/')[2]); data.readAt ||= '2026-11-15T02:00:00Z'; }
    } else if (path !== '/workflow-tasks') { status = 404; data = { message: `Unexpected isolated ${request.method()} ${path}` }; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  const button = (scope, label) => scope.getByRole('button', { name: label, exact: true });
  const login = async account => {
    await page.getByLabel('工号 / 账号', { exact: true }).fill(account);
    await page.getByLabel('密码', { exact: true }).fill('isolated-password');
    await button(page, '登录').click();
    await button(page, '退出登录').waitFor();
  };
  try {
    await page.goto(`${origin}/notifications`);
    await login('reader');
    const panel = page.getByRole('region', { name: '消息中心', exact: true });
    await panel.getByRole('heading', { name: '通知 1', exact: true }).waitFor();
    await panel.getByText('<img src=x onerror=alert(1)>这是一条纯文本通知', { exact: true }).waitFor();
    assert.equal(await panel.locator('img, a').count(), 0, 'business identifiers and HTML cannot become links or markup');
    const first = panel.locator('article').filter({ has: page.getByRole('heading', { name: '通知 1', exact: true }) });
    const meReads = reads.filter(path => path === '/me').length;
    await button(first, '标记已读').click();
    await panel.getByText('标记已读失败，请稍后重试', { exact: true }).waitFor();
    assert.equal(await button(first, '标记已读').count(), 1, 'failed write preserves unread item');
    rejectMark = false;
    await button(first, '标记已读').click();
    await first.getByText(/^已读 ·/).waitFor();
    assert.equal(reads.filter(path => path === '/me').length, meReads, 'marking a notification does not refresh the global session');
    await button(panel, '下一页').click();
    await panel.getByRole('heading', { name: '通知 21', exact: true }).waitFor();
    await button(panel, '仅看未读').click();
    await panel.getByText('第 1 / 2 页', { exact: true }).waitFor();
    assert.equal(await panel.getByRole('heading', { name: '通知 1', exact: true }).count(), 0);
    assert.equal(await panel.getByRole('heading', { name: '通知 2', exact: true }).count(), 0);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await panel.getByRole('heading', { name: '通知 3', exact: true }).waitFor();
      // AntD's breakpoint changes collapsed state before its width transition
      // finishes. Measure the responsive layout after that transition; the
      // document and panel overflow assertions below remain unconditional.
      await page.waitForFunction(() => {
        const sider = document.querySelector('.admin-sider');
        const main = document.querySelector('.admin-main');
        if (!sider?.classList.contains('ant-layout-sider-collapsed') || !main) return false;
        const bounds = sider.getBoundingClientRect();
        if (sider.getAnimations().some(animation => animation.playState === 'running' || animation.pending)) return false;
        const targetWidth = parseFloat(getComputedStyle(sider).maxWidth);
        return Number.isFinite(targetWidth) && Math.abs(bounds.width - targetWidth) < 0.5 && Math.abs(main.getBoundingClientRect().left - bounds.right) < 0.5;
      }, undefined, { timeout: 5000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `No document overflow at ${width}px`);
      assert.equal(await panel.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
    }
    rejectList = true;
    await button(panel, '刷新消息').click();
    await panel.getByText('消息读取暂时失败', { exact: true }).waitFor();
    rejectList = false; empty = true;
    await button(panel, '重新加载消息').click();
    await panel.getByText('暂无未读通知。', { exact: true }).waitFor();
    empty = false;
    await button(panel, '刷新消息').click();
    await panel.getByRole('heading', { name: '通知 3', exact: true }).waitFor();
    await page.setViewportSize({ width: 1440, height: 1100 });
    await button(page, '退出登录').click();
    await page.goto(`${origin}/`);
    await login('reader');
    await page.waitForURL('**/notifications');
    await page.getByRole('region', { name: '消息中心', exact: true }).getByRole('heading', { name: '通知 1', exact: true }).waitFor();
    await button(page, '退出登录').click();
    await page.goto(`${origin}/notifications`);
    const inboxReadCount = reads.filter(path => path === '/notifications').length;
    await login('denied');
    await page.getByText('暂无此页面权限', { exact: true }).waitFor();
    assert.equal(await page.getByRole('navigation', { name: '工作空间导航' }).getByRole('menuitem', { name: '消息中心', exact: true }).count(), 0);
    assert.equal(reads.filter(path => path === '/notifications').length, inboxReadCount);
    assert.deepEqual(writes, ['/notifications/n1/read', '/notifications/n1/read']);
    assert.deepEqual(errors, []);
    console.log('MILESTONE: 通知未读筛选、分页、标记失败重试、正文转义、窄屏及权限入口验证 PASS');
  } catch (error) {
    await page.screenshot({ path: '/tmp/notifications-browser-failure.png', fullPage: true });
    throw error;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
