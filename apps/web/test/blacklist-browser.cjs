/* Every business API is intercepted. No real blacklist or candidate data is read or changed. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3021';
const entries = Array.from({ length: 22 }, (_, index) => ({
  id: `entry-${index + 1}`, fullName: index === 0 ? '目标候选人' : index === 1 ? '已撤销人员' : index === 2 ? '已过期人员' : `人员 ${index + 1}`,
  phone: `+55110000${String(index).padStart(4, '0')}`, email: null, subjectType: 'CANDIDATE',
  reason: index === 0 ? '<img src=x onerror=alert(1)>仅按联系信息判断' : `审核原因 ${index + 1}`,
  status: index === 1 ? 'REVOKED' : 'ACTIVE', effective: index !== 1 && index !== 2,
  expiresOn: index === 2 ? '2020-01-01' : null, version: index === 0 ? 4 : 1,
  createdAt: '2026-01-01T00:00:00Z', revokedAt: index === 1 ? '2026-02-01T00:00:00Z' : null,
}));
let actor = 'manager', rejectCreate = true, rejectRevoke = true;
const reads = [], writes = [];
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.replace('/api/v1', ''), method = request.method();
    const body = method === 'GET' ? null : request.postDataJSON(); let data = [], status = 200;
    if (method === 'GET') reads.push({ path, query: Object.fromEntries(url.searchParams) });
    else if (path !== '/auth/login') writes.push({ path, method, body });
    if (path === '/auth/login') { actor = body.account; data = { accessToken: 'isolated-blacklist' }; }
    else if (path === '/me') {
      const grant = (dataScope, permissionCodes) => ({ roleCode: dataScope, source: 'DIRECT', sourceId: dataScope, dataScope, orgUnitIds: dataScope === 'TENANT' ? [] : ['org'], permissionCodes });
      const grants = actor === 'reader-wide-manage-narrow' ? [grant('TENANT', ['blacklist.read']), grant('ORG_SUBTREE', ['blacklist.manage'])]
        : actor === 'manage-only' ? [grant('TENANT', ['blacklist.manage'])]
        : actor === 'narrow-only' ? [grant('ORG_SUBTREE', ['blacklist.read', 'blacklist.manage'])]
        : actor === 'denied' ? [grant('SELF', ['notifications.read_self'])]
        : [grant('TENANT', ['blacklist.read', 'blacklist.manage'])];
      data = { user: { id: actor, displayName: actor, employeeId: null, orgUnitId: null, roleCodes: ['BLACKLIST'] }, permissionCodes: [...new Set(grants.flatMap(grant => grant.permissionCodes))], grants };
    } else if (path === '/blacklist' && method === 'GET') {
      assert.ok(['manager', 'reader-wide-manage-narrow'].includes(actor), 'list is only fetched with same-grant headquarters read');
      assert.equal(url.searchParams.get('pageSize'), '20');
      const search = url.searchParams.get('search') || '', filter = url.searchParams.get('status');
      const items = entries.filter(entry => (!filter || entry.status === filter) && (!search || [entry.fullName, entry.phone, entry.email].some(value => value?.includes(search))));
      const currentPage = Number(url.searchParams.get('page'));
      data = { items: items.slice((currentPage - 1) * 20, currentPage * 20), page: currentPage, pageSize: 20, total: items.length };
    } else if (path === '/blacklist' && method === 'POST') {
      assert.ok(['manager', 'manage-only'].includes(actor));
      assert.deepEqual(Object.keys(body).sort(), ['email', 'expiresOn', 'fullName', 'phone', 'reason', 'subjectType']);
      if (rejectCreate) { rejectCreate = false; status = 503; data = { message: '保存暂时失败，请保留输入后重试' }; }
      else { data = { ...body, id: `created-${entries.length}`, status: 'ACTIVE', effective: true, version: 1, createdAt: new Date().toISOString(), revokedAt: null }; entries.unshift(data); status = 201; }
    } else if (/^\/blacklist\/[^/]+\/revoke$/.test(path)) {
      assert.equal(method, 'POST'); assert.equal(actor, 'manager');
      const entry = entries.find(entry => entry.id === path.split('/')[2]);
      assert.deepEqual(body, { expectedVersion: entry.version });
      if (rejectRevoke) { rejectRevoke = false; status = 409; data = { message: '撤销失败，记录仍然保留，请刷新后重试' }; }
      else { entry.status = 'REVOKED'; entry.effective = false; entry.version++; entry.revokedAt = new Date().toISOString(); data = entry; }
    } else if (path === '/notifications') data = { items: [], page: 1, pageSize: 20, total: 0, unreadCount: 0 };
    else { status = 404; data = { message: `Unexpected isolated ${method} ${path}` }; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  const button = (scope, name) => scope.getByRole('button', { name: /^[\u4e00-\u9fa5]{2}$/.test(name) ? new RegExp(`^${[...name].join('\\s*')}$`) : name, exact: true });
  const login = async account => { await page.getByLabel('工号 / 账号', { exact: true }).fill(account); await page.getByLabel('密码', { exact: true }).fill('isolated-password'); await button(page, '登录').click(); await button(page, '退出登录').waitFor(); };
  const switchActor = async account => { await button(page, '退出登录').click(); await login(account); };
  const row = (panel, heading) => panel.locator('article').filter({ has: page.getByRole('heading', { name: heading, exact: true }) });
  const popup = () => page.locator('.ant-popconfirm:visible');
  try {
    await page.goto(`${origin}/blacklist`); await login('manager');
    const panel = page.getByRole('region', { name: '黑名单管理', exact: true });
    await row(panel, '目标候选人 · 候选人').waitFor();
    assert.equal(await panel.locator('img, a').count(), 0);
    await panel.getByText('<img src=x onerror=alert(1)>仅按联系信息判断', { exact: true }).waitFor();
    await row(panel, '已撤销人员 · 候选人').getByText(/^已撤销 ·/).waitFor();
    assert.equal(await button(row(panel, '已撤销人员 · 候选人'), '撤销记录').count(), 0);
    await row(panel, '已过期人员 · 候选人').getByText(/^已过期 ·/).waitFor();
    await button(panel, '下一页').click(); await panel.getByRole('heading', { name: '人员 21 · 候选人', exact: true }).waitFor();
    await panel.getByLabel('黑名单状态', { exact: true }).selectOption('REVOKED'); await panel.getByRole('heading', { name: '已撤销人员 · 候选人', exact: true }).waitFor();
    await panel.getByLabel('黑名单状态', { exact: true }).selectOption('');
    await panel.getByLabel('搜索姓名或联系信息', { exact: true }).fill('目标'); await button(panel, '查询黑名单').click();
    await row(panel, '目标候选人 · 候选人').waitFor();
    assert.ok(reads.some(read => read.path === '/blacklist' && read.query.search === '目标' && read.query.page === '1'));
    await button(row(panel, '目标候选人 · 候选人'), '撤销记录').click(); await button(popup(), '取消').click();
    assert.equal(writes.length, 0, 'canceling confirmation never submits');
    await button(row(panel, '目标候选人 · 候选人'), '撤销记录').click(); await button(popup(), '确认撤销').click();
    await panel.getByText('撤销失败，记录仍然保留，请刷新后重试', { exact: true }).waitFor();
    assert.equal(entries.find(entry => entry.id === 'entry-1').status, 'ACTIVE');
    assert.equal(await button(row(panel, '目标候选人 · 候选人'), '撤销记录').count(), 1);
    await button(row(panel, '目标候选人 · 候选人'), '撤销记录').click(); await button(popup(), '确认撤销').click();
    await row(panel, '目标候选人 · 候选人').getByText(/^已撤销 · 版本 5/).waitFor();
    assert.equal(await button(row(panel, '目标候选人 · 候选人'), '撤销记录').count(), 0);
    assert.deepEqual(writes.slice(0, 2), [{ path: '/blacklist/entry-1/revoke', method: 'POST', body: { expectedVersion: 4 } }, { path: '/blacklist/entry-1/revoke', method: 'POST', body: { expectedVersion: 4 } }]);
    await panel.locator('summary').filter({ hasText: '新增黑名单记录' }).click();
    const form = panel.getByRole('form', { name: '新增黑名单', exact: true });
    await form.getByLabel('姓名', { exact: true }).fill('  新建测试人员  '); await form.getByLabel('记录原因', { exact: true }).fill('有效审核原因');
    await button(form, '保存黑名单记录').click(); await panel.getByText('至少填写一种联系信息；系统不按姓名自动匹配', { exact: true }).waitFor();
    assert.equal(writes.filter(write => write.path === '/blacklist').length, 0);
    await form.getByLabel('联系电话', { exact: true }).fill('+551199998888'); await form.getByLabel('记录原因', { exact: true }).fill('   ');
    await button(form, '保存黑名单记录').click(); await panel.getByText('原因需填写1至1000个字符', { exact: true }).waitFor();
    await form.getByLabel('记录原因', { exact: true }).fill('  留存审核原因  '); await form.getByLabel('截止日期（含当日）', { exact: true }).fill('2030-12-01');
    await button(form, '保存黑名单记录').click(); await panel.getByText('保存暂时失败，请保留输入后重试', { exact: true }).waitFor();
    assert.equal(await form.getByLabel('姓名', { exact: true }).inputValue(), '  新建测试人员  '); assert.equal(await form.getByLabel('记录原因', { exact: true }).inputValue(), '  留存审核原因  ');
    await button(form, '保存黑名单记录').click(); await panel.getByText('记录已保存，招聘与建档会复核联系信息。', { exact: true }).waitFor();
    const creation = writes.at(-1);
    assert.deepEqual(creation, { path: '/blacklist', method: 'POST', body: { fullName: '新建测试人员', reason: '留存审核原因', phone: '+551199998888', email: null, subjectType: 'CANDIDATE', expiresOn: '2030-12-01' } });
    await panel.getByLabel('搜索姓名或联系信息', { exact: true }).fill(''); await button(panel, '查询黑名单').click(); await row(panel, '新建测试人员 · 候选人').waitFor();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(() => { const sider = document.querySelector('.admin-sider'); return sider?.classList.contains('ant-layout-sider-collapsed') && !sider.getAnimations().some(animation => animation.playState === 'running' || animation.pending); }, undefined, { timeout: 5000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `No document overflow at ${width}px`);
      assert.equal(await panel.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
    }
    await page.setViewportSize({ width: 1440, height: 1100 }); await switchActor('reader-wide-manage-narrow');
    await row(panel, '新建测试人员 · 候选人').waitFor();
    assert.equal(await panel.getByRole('form', { name: '新增黑名单', exact: true }).count(), 0); assert.equal(await button(panel, '撤销记录').count(), 0);
    let before = reads.filter(read => read.path === '/blacklist').length; await switchActor('manage-only');
    await panel.getByText('当前账号可新增记录，未获总部黑名单查看权限。', { exact: true }).waitFor();
    assert.equal(reads.filter(read => read.path === '/blacklist').length, before);
    await panel.locator('summary').filter({ hasText: '新增黑名单记录' }).click();
    const manageOnlyForm = panel.getByRole('form', { name: '新增黑名单', exact: true });
    await manageOnlyForm.getByLabel('姓名', { exact: true }).fill('仅维护人员');
    await manageOnlyForm.getByLabel('联系邮箱', { exact: true }).fill('manage-only@example.test');
    await manageOnlyForm.getByLabel('记录原因', { exact: true }).fill('独立维护原因');
    await button(manageOnlyForm, '保存黑名单记录').click();
    await panel.getByText('记录已保存，招聘与建档会复核联系信息。', { exact: true }).waitFor();
    assert.equal(reads.filter(read => read.path === '/blacklist').length, before, 'manage-only creates without fetching the directory');
    assert.deepEqual(writes.at(-1).body, { fullName: '仅维护人员', reason: '独立维护原因', phone: null, email: 'manage-only@example.test', subjectType: 'CANDIDATE', expiresOn: null });
    before = reads.filter(read => read.path === '/blacklist').length; await switchActor('narrow-only');
    await page.getByText('黑名单维护需要相应权限的总部数据范围授权。', { exact: true }).waitFor(); assert.equal(reads.filter(read => read.path === '/blacklist').length, before);
    await switchActor('denied'); await page.getByText('暂无此页面权限', { exact: true }).waitFor(); assert.equal(reads.filter(read => read.path === '/blacklist').length, before);
    assert.deepEqual(errors, []);
    console.log('MILESTONE: 黑名单同来源总部授权、创建校验与失败保留、分页搜索、撤销版本及历史、窄屏验证 PASS');
  } catch (error) { await page.screenshot({ path: '/tmp/blacklist-browser-failure.png', fullPage: true }); throw error; }
  finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
