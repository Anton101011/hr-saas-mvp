/* Every API request is intercepted; no real employee or learning plan is read or changed. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3021';
const worker = { id: 'worker', employeeNo: 'E200', fullName: '学习测试员工' };
const plans = [], writes = [], reads = [];
let actor = 'assigner', staleOnce = true;
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, timezoneId: 'America/Los_Angeles' });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.replace('/api/v1', ''), method = request.method();
    const body = method === 'GET' ? null : request.postDataJSON(); let data = [], status = 200;
    if (method === 'GET') reads.push(path); else if (path !== '/auth/login') writes.push({ path, method, body });
    if (path === '/auth/login') { actor = body.account; data = { accessToken: 'isolated-learning' }; }
    else if (path === '/me') {
      const permissionCodes = actor === 'denied' ? ['notifications.read_self'] : actor === 'worker' ? ['learning.read', 'learning.update_self'] : ['learning.read', 'learning.assign'];
      data = { user: { id: actor, displayName: actor, employeeId: actor === 'unlinked' ? null : actor, orgUnitId: null, roleCodes: ['LEARNING'] }, permissionCodes, grants: [{ roleCode: 'LEARNING', source: 'DIRECT', sourceId: 'r', dataScope: actor === 'worker' ? 'SELF' : 'TENANT', orgUnitIds: [], permissionCodes }] };
    } else if (path === '/learning-assignments/eligible-employees') {
      assert.notEqual(actor, 'worker'); assert.ok(url.searchParams.get('search'));
      data = url.searchParams.get('search') === '无结果' ? [] : [worker];
    } else if (path === '/learning-assignments' && method === 'POST') {
      assert.equal(body.employeeId, 'worker'); assert.equal(body.dueDate, '2026-12-01'); assert.equal(body.estimatedMinutes, 60);
      data = { id: `plan-${plans.length + 1}`, title: body.title, summary: body.summary ?? null, dueDate: body.dueDate ?? null, estimatedMinutes: body.estimatedMinutes ?? null, status: 'ASSIGNED', completedAt: null, assignedAt: new Date().toISOString(), version: 1, employee: worker };
      plans.push(data); status = 201;
    } else if ((path === '/learning-assignments' || path === '/learning-assignments/mine') && method === 'GET') {
      let items = plans.filter(item => path.endsWith('/mine') ? item.employee.id === actor : !url.searchParams.get('employeeId') || item.employee.id === url.searchParams.get('employeeId'));
      if (url.searchParams.get('status')) items = items.filter(item => item.status === url.searchParams.get('status'));
      const pageNumber = Number(url.searchParams.get('page')); assert.equal(url.searchParams.get('pageSize'), '20');
      data = { items: items.slice((pageNumber - 1) * 20, pageNumber * 20), page: pageNumber, pageSize: 20, total: items.length, ...(path.endsWith('/mine') ? { linked: actor !== 'unlinked' } : {}) };
    } else if (/^\/learning-assignments\/[^/]+$/.test(path) && method === 'PATCH') {
      const plan = plans.find(item => item.id === path.split('/')[2]); assert.equal(actor, plan.employee.id); assert.equal(body.expectedVersion, plan.version);
      if (staleOnce) { staleOnce = false; plan.version++; status = 409; data = { message: '学习计划版本已变更，请刷新后重试' }; }
      else { assert.equal(body.status, plan.status === 'ASSIGNED' ? 'IN_PROGRESS' : 'COMPLETED'); plan.status = body.status; plan.version++; if (body.status === 'COMPLETED') plan.completedAt = new Date().toISOString(); data = plan; }
    } else if (/^\/learning-assignments\/[^/]+\/cancel$/.test(path)) {
      const plan = plans.find(item => item.id === path.split('/')[2]); assert.notEqual(actor, 'worker'); assert.equal(body.expectedVersion, plan.version); assert.ok(['ASSIGNED', 'IN_PROGRESS'].includes(plan.status)); plan.status = 'CANCELLED'; plan.version++; data = plan;
    } else if (path === '/notifications') data = { items: [], page: 1, pageSize: 20, total: 0, unreadCount: 0 };
    else { status = 404; data = { message: `Unexpected isolated ${method} ${path}` }; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const login = async account => { await page.getByLabel('工号 / 账号', { exact: true }).fill(account); await page.getByLabel('密码', { exact: true }).fill('isolated-password'); await button(page, '登录').click(); await button(page, '退出登录').waitFor(); };
  const searchEmployee = async panel => {
    await panel.getByLabel('搜索学习计划员工', { exact: true }).fill('E200'); await button(panel, '查询学习员工').click();
    await panel.getByLabel('学习计划员工', { exact: true }).selectOption('worker');
  };
  const assign = async (panel, title) => {
    const form = panel.getByRole('form', { name: '分配学习计划', exact: true });
    await form.getByLabel('学习计划标题', { exact: true }).fill(title); await form.getByLabel('学习说明', { exact: true }).fill('<img src=x>纯文本说明');
    await form.getByLabel('截止日期', { exact: true }).fill('2026-12-01'); await form.getByLabel('预计分钟', { exact: true }).fill('60'); await button(form, '分配学习计划').click();
    await panel.getByRole('heading', { name: title, exact: true }).waitFor();
  };
  try {
    await page.goto(`${origin}/learning`); await login('assigner');
    const panel = page.getByRole('region', { name: '学习计划', exact: true });
    await searchEmployee(panel); const meReads = reads.filter(path => path === '/me').length;
    await assign(panel, '第一份学习计划'); assert.equal(reads.filter(path => path === '/me').length, meReads);
    await panel.getByText('截止日期：2026-12-01 · 预计时长：60 分钟', { exact: true }).waitFor();
    assert.equal(await panel.locator('img').count(), 0); assert.equal(await button(panel, '取消分配').count(), 1);
    await panel.getByLabel('搜索学习计划员工', { exact: true }).fill('无结果'); await button(panel, '查询学习员工').click();
    await panel.getByText('没有可分配的匹配员工。', { exact: true }).waitFor();
    assert.equal(await panel.getByLabel('学习计划员工', { exact: true }).inputValue(), '');
    assert.equal(await panel.getByRole('form', { name: '分配学习计划', exact: true }).count(), 0); assert.equal(await button(panel, '取消分配').count(), 0);
    await button(page, '退出登录').click(); await login('worker');
    await button(panel, '开始学习').waitFor(); await button(panel, '开始学习').click();
    await panel.getByText('学习计划版本已变更，请刷新后重试', { exact: true }).waitFor(); assert.equal(await button(panel, '开始学习').count(), 1);
    await Promise.all([page.waitForResponse(response => response.url().includes('/learning-assignments/mine?')), button(panel, '刷新学习计划').click()]); await button(panel, '开始学习').click(); await button(panel, '标记完成').waitFor();
    await button(panel, '标记完成').click(); await panel.getByText(/^已完成 ·/).waitFor(); assert.equal(plans[0].version, 4);
    assert.equal(await button(panel, '开始学习').count(), 0); assert.equal(await button(panel, '标记完成').count(), 0);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(() => { const sider = document.querySelector('.admin-sider'); return sider?.classList.contains('ant-layout-sider-collapsed') && !sider.getAnimations().some(animation => animation.playState === 'running' || animation.pending); }, undefined, { timeout: 5000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `No document overflow at ${width}px`);
    }
    await page.setViewportSize({ width: 1440, height: 1100 }); await button(page, '退出登录').click(); await login('second-assigner');
    await searchEmployee(panel); assert.equal(await button(panel, '取消分配').count(), 0, 'completed plan cannot be cancelled');
    await assign(panel, '可取消的学习计划'); await button(panel, '取消分配').click(); await panel.getByText(/^已取消 ·/).waitFor();
    assert.deepEqual(writes.at(-1), { path: '/learning-assignments/plan-2/cancel', method: 'POST', body: { expectedVersion: 1 } });
    assert.equal(await button(panel, '取消分配').count(), 0);
    await button(page, '退出登录').click(); await login('unlinked'); await panel.getByText('账号尚未绑定员工档案，暂无法查询本人学习计划。', { exact: true }).waitFor();
    await button(page, '退出登录').click(); const count = reads.filter(path => path.startsWith('/learning-assignments')).length; await login('denied');
    await page.getByText('暂无此页面权限', { exact: true }).waitFor(); assert.equal(reads.filter(path => path.startsWith('/learning-assignments')).length, count);
    assert.deepEqual(errors, []); console.log('MILESTONE: 学习分配、本人开始完成、过期版本、范围限定取消、日期原样及窄屏权限验证 PASS');
  } catch (error) { await page.screenshot({ path: '/tmp/learning-browser-failure.png', fullPage: true }); throw error; }
  finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
