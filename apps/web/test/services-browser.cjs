/* All APIs are intercepted. No real service request or private conversation is read or changed. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3021';
const requester = { id: 'requester', displayName: '未绑定员工的申请人' };
const requests = Array.from({ length: 22 }, (_, i) => ({ id: `seed-${i + 1}`, requestNo: `SR-${i + 1}`, category: 'PEOPLE', subject: `既有服务请求 ${i + 1}`, status: 'OPEN', version: 1, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', requester, assignee: null }));
requests[1] = { ...requests[1], id: 'race', subject: '关闭竞争案例', status: 'RESOLVED', version: 5 };
const history = new Map(requests.map(request => [request.id, Array.from({ length: 22 }, (_, i) => ({ id: `${request.id}-m${i + 1}`, body: i === 21 ? '<img src=x onerror=alert(1)>最新纯文本消息' : `历史消息 ${i + 1}`, createdAt: new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString(), sender: requester })).reverse()]));
let actor = 'requester', failCreate = true, raceClosed = false;
const reads = [], writes = [];
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname.replace('/api/v1', ''), method = req.method(), body = method === 'GET' ? null : req.postDataJSON();
    let data = [], status = 200;
    if (method === 'GET') reads.push({ path, query: Object.fromEntries(url.searchParams) }); else if (path !== '/auth/login') writes.push({ path, body, actor });
    if (path === '/auth/login') { actor = body.account; data = { accessToken: 'isolated-services' }; }
    else if (path === '/me') {
      const grant = (scope, codes) => ({ dataScope: scope, permissionCodes: codes, roleCode: scope, source: 'DIRECT', sourceId: scope, orgUnitIds: scope === 'TENANT' ? [] : ['org'] });
      const grants = actor === 'hr' ? [grant('TENANT', ['services.manage'])] : actor === 'create-only' ? [grant('SELF', ['services.create_self'])] : actor === 'narrow' ? [grant('ORG_SUBTREE', ['services.manage']), grant('TENANT', ['notifications.read_self'])] : actor === 'denied' ? [grant('SELF', ['notifications.read_self'])] : [grant('SELF', ['services.read_self', 'services.create_self'])];
      data = { user: { id: actor, displayName: actor, employeeId: null, orgUnitId: null, roleCodes: ['SERVICES'] }, permissionCodes: [...new Set(grants.flatMap(grant => grant.permissionCodes))], grants };
    } else if (path === '/service-requests' && method === 'GET') {
      const scope = url.searchParams.get('scope'); assert.ok(scope === 'mine' ? ['requester', 'other'].includes(actor) : actor === 'hr');
      const items = requests.filter(item => (scope === 'queue' || item.requester.id === actor) && (!url.searchParams.get('status') || item.status === url.searchParams.get('status')));
      const pageNo = Number(url.searchParams.get('page')); assert.equal(url.searchParams.get('pageSize'), '20');
      data = { items: items.slice((pageNo - 1) * 20, pageNo * 20), page: pageNo, pageSize: 20, total: items.length };
    } else if (path === '/service-requests' && method === 'POST') {
      assert.ok(['requester', 'create-only'].includes(actor)); assert.deepEqual(Object.keys(body).sort(), ['body', 'category', 'subject']);
      if (failCreate) { failCreate = false; status = 503; data = { message: '服务提交暂时失败，请保留输入重试' }; }
      else {
        const person = { id: actor, displayName: actor }, createdAt = new Date().toISOString();
        data = { id: `created-${requests.length}`, requestNo: `SR-${requests.length + 1}`, category: body.category, subject: body.subject, status: 'OPEN', version: 1, requester: person, assignee: null, createdAt, updatedAt: createdAt };
        requests.unshift(data); history.set(data.id, [{ id: `${data.id}-first`, body: body.body, createdAt, sender: person }]); status = 201;
      }
    } else if (/^\/service-requests\/[^/]+(?:\/(messages|claim|status))?$/.test(path)) {
      const [, , id, operation] = path.split('/'), request = requests.find(item => item.id === id);
      assert.ok(actor === 'hr' || actor === request.requester.id, 'third-party UI cannot read a private conversation');
      if (method === 'GET' && !operation) data = request;
      else if (operation === 'messages' && method === 'GET') {
        const items = history.get(id), pageNo = Number(url.searchParams.get('page')); data = { items: items.slice((pageNo - 1) * 20, pageNo * 20), page: pageNo, pageSize: 20, total: items.length };
      } else {
        assert.equal(body.expectedVersion, request.version);
        if (operation === 'messages') {
          if (id === 'race' && !raceClosed) { raceClosed = true; request.status = 'CLOSED'; request.version++; status = 409; data = { message: '请求已在另一会话关闭，草稿未发送' }; }
          else {
            assert.notEqual(request.status, 'CLOSED'); const message = { id: `${id}-reply-${request.version}`, body: body.body, createdAt: new Date().toISOString(), sender: { id: actor, displayName: actor } };
            history.get(id).unshift(message); if (actor === request.requester.id && ['WAITING_EMPLOYEE', 'RESOLVED'].includes(request.status)) request.status = 'IN_PROGRESS'; request.version++; data = { request, message }; status = 201;
          }
        } else if (operation === 'claim') {
          assert.equal(actor, 'hr'); assert.equal(request.status, 'OPEN'); assert.equal(request.assignee, null); request.assignee = { id: actor, displayName: '服务 HR' }; request.status = 'IN_PROGRESS'; request.version++; data = request;
        } else if (operation === 'status') {
          const allowed = actor === 'hr' ? { IN_PROGRESS: ['WAITING_EMPLOYEE', 'RESOLVED'], WAITING_EMPLOYEE: ['IN_PROGRESS', 'RESOLVED'], RESOLVED: ['IN_PROGRESS', 'CLOSED'] }[request.status] : request.status === 'RESOLVED' ? ['CLOSED'] : [];
          assert.ok(allowed.includes(body.status)); request.status = body.status; request.version++; data = request;
        }
      }
    } else if (path === '/notifications') data = { items: [], page: 1, pageSize: 20, total: 0, unreadCount: 0 };
    else { status = 404; data = { message: `Unexpected isolated ${method} ${path}` }; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const login = async account => { await page.getByLabel('工号 / 账号', { exact: true }).fill(account); await page.getByLabel('密码', { exact: true }).fill('isolated-password'); await button(page, '登录').click(); await button(page, '退出登录').waitFor(); };
  const switchActor = async account => { await button(page, '退出登录').click(); await login(account); };
  const row = (panel, subject) => panel.locator('article').filter({ has: page.getByRole('heading', { name: subject, exact: true }) });
  const open = async (panel, subject) => { await button(row(panel, subject), '打开会话').click(); const thread = panel.getByRole('region', { name: '服务请求会话', exact: true }); await thread.getByRole('heading', { name: subject, exact: true }).waitFor(); return thread; };
  try {
    await page.goto(`${origin}/services`); await login('requester'); const panel = page.getByRole('region', { name: '员工服务中心', exact: true });
    await row(panel, '既有服务请求 1').waitFor(); await button(panel, '下一页').click(); await row(panel, '既有服务请求 21').waitFor(); await button(panel, '上一页').click();
    let thread = await open(panel, '既有服务请求 1'); await thread.getByText('<img src=x onerror=alert(1)>最新纯文本消息', { exact: true }).waitFor();
    assert.equal(await thread.locator('img').count(), 0); let text = await thread.innerText(); assert.ok(text.indexOf('历史消息 3') < text.indexOf('最新纯文本消息'));
    await button(thread, '更早消息').click(); await thread.getByText('历史消息 1', { exact: true }).waitFor(); await button(thread, '更新消息').click(); await thread.getByText('历史消息 3', { exact: true }).waitFor(); await button(thread, '收起会话').click();
    await panel.locator('summary').filter({ hasText: '提交服务请求' }).click(); const form = panel.getByRole('form', { name: '提交服务请求', exact: true });
    await form.getByLabel('服务主题', { exact: true }).fill('   '); await form.getByLabel('问题描述', { exact: true }).fill('工资单问题'); await button(form, '提交给 HR').click(); await panel.getByText('主题需填写 1 至 200 个字符。', { exact: true }).waitFor();
    assert.equal(writes.length, 0); await form.getByLabel('服务主题', { exact: true }).fill('工资单咨询'); await form.getByLabel('问题描述', { exact: true }).fill('<img src=x>本人问题正文');
    await button(form, '提交给 HR').click(); await panel.getByText('服务提交暂时失败，请保留输入重试', { exact: true }).waitFor(); assert.equal(await form.getByLabel('问题描述', { exact: true }).inputValue(), '<img src=x>本人问题正文');
    const meReads = reads.filter(read => read.path === '/me').length; await button(form, '提交给 HR').click(); thread = panel.getByRole('region', { name: '服务请求会话', exact: true }); await thread.getByText('<img src=x>本人问题正文', { exact: true }).waitFor(); assert.equal(reads.filter(read => read.path === '/me').length, meReads);
    const id = requests[0].id; await switchActor('hr'); thread = await open(panel, '工资单咨询'); assert.ok(reads.some(read => read.path === '/service-requests' && read.query.scope === 'queue'));
    await button(thread, '接单处理').click(); await button(thread, '等待员工补充').waitFor(); await button(thread, '等待员工补充').click(); await thread.getByText(/等待员工补充 · 版本 3/).waitFor();
    await thread.getByLabel('服务回复内容', { exact: true }).fill('请补充月份'); await button(thread, '发送回复').click(); await thread.getByText('请补充月份', { exact: true }).waitFor();
    await switchActor('requester'); thread = await open(panel, '工资单咨询'); await thread.getByLabel('服务回复内容', { exact: true }).fill('补充月份为十一月'); await button(thread, '发送回复').click(); await thread.getByText(/处理中 · 版本 5/).waitFor();
    await switchActor('hr'); thread = await open(panel, '工资单咨询'); await button(thread, '标记已解决').click(); await thread.getByText(/已解决 · 版本 6/).waitFor();
    await switchActor('requester'); thread = await open(panel, '工资单咨询'); await button(thread, '确认关闭').click(); await thread.getByText(/已关闭 · 版本 7/).waitFor(); assert.equal(await button(thread, '发送回复').isDisabled(), true); assert.equal(requests.find(request => request.id === id).status, 'CLOSED');
    await button(thread, '收起会话').click(); thread = await open(panel, '关闭竞争案例'); await thread.getByLabel('服务回复内容', { exact: true }).fill('关闭竞争未发送草稿'); await button(thread, '发送回复').click(); await panel.getByText('请求已在另一会话关闭，草稿未发送', { exact: true }).waitFor();
    assert.equal(await thread.getByLabel('服务回复内容', { exact: true }).inputValue(), '关闭竞争未发送草稿');
    await button(panel, '刷新服务请求').click(); await thread.getByText(/已关闭 · 版本 6/).waitFor(); assert.equal(await button(thread, '发送回复').isDisabled(), true); assert.equal(await thread.getByLabel('服务回复内容', { exact: true }).inputValue(), '关闭竞争未发送草稿');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 }); await page.waitForFunction(() => { const sider = document.querySelector('.admin-sider'); return sider?.classList.contains('ant-layout-sider-collapsed') && !sider.getAnimations().some(animation => animation.playState === 'running' || animation.pending); }, undefined, { timeout: 5000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `No document overflow at ${width}px`); assert.equal(await panel.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
    }
    await page.setViewportSize({ width: 1440, height: 1100 }); await switchActor('other'); await panel.getByText('暂无服务请求。', { exact: true }).waitFor(); assert.equal(await panel.getByText('本人问题正文', { exact: false }).count(), 0);
    const beforeCreate = reads.filter(read => read.path.startsWith('/service-requests')).length; await switchActor('create-only'); await panel.getByText('当前账号未开通服务请求查看权限；可提交时不读取服务列表。', { exact: true }).waitFor();
    await panel.locator('summary').filter({ hasText: '提交服务请求' }).click(); await form.getByLabel('服务主题', { exact: true }).fill('仅创建问题'); await form.getByLabel('问题描述', { exact: true }).fill('无员工绑定也可提交'); await button(form, '提交给 HR').click(); await panel.getByText('服务请求已提交。', { exact: true }).waitFor();
    assert.equal(reads.filter(read => read.path.startsWith('/service-requests')).length, beforeCreate);
    await switchActor('narrow'); assert.equal(await button(panel, '共享服务队列').count(), 0); assert.equal(reads.filter(read => read.path.startsWith('/service-requests')).length, beforeCreate);
    await switchActor('denied'); await page.getByText('暂无此页面权限', { exact: true }).waitFor(); assert.equal(reads.filter(read => read.path.startsWith('/service-requests')).length, beforeCreate);
    assert.deepEqual(errors, []); console.log('MILESTONE: 服务提交、总部接单、员工补充、解决关闭、409草稿保留、范围隔离与窄屏验证 PASS');
  } catch (error) { await page.screenshot({ path: '/tmp/services-browser-failure.png', fullPage: true }); throw error; }
  finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
