/* Every business API is intercepted. No real audit log is read and no business record is modified. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3021';
const actorA = '11111111-1111-4111-8111-111111111111';
const actorB = '22222222-2222-4222-8222-222222222222';
const resourceId = index => `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
const entries = Array.from({ length: 22 }, (_, index) => ({
  id: `audit-${index + 1}`,
  actor: { id: index === 0 ? actorA : actorB, displayName: index === 0 ? '<img src=x onerror=alert(1)>安全操作者' : '其他操作者', email: 'CANARY_PRIVATE_ACTOR@example.test' },
  action: index === 0 ? 'employee.create' : 'employee.update', resourceType: 'employee', resourceId: resourceId(index),
  createdAt: new Date(Date.UTC(2026, 10, 18, 12, 30 + index)).toISOString(),
  summary: 'CANARY_PRIVATE_SUMMARY_9831', ipAddress: '203.0.113.73', email: 'CANARY_PRIVATE_RECORD@example.test',
}));
let actor = 'auditor', failRead = false, empty = false;
const reads = [], writes = [];
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, timezoneId: 'America/Sao_Paulo' });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.replace('/api/v1', ''), method = request.method();
    let data = [], status = 200;
    if (method === 'GET') reads.push({ path, query: Object.fromEntries(url.searchParams) });
    else if (path !== '/auth/login') writes.push({ path, method });
    if (path === '/auth/login') { actor = request.postDataJSON().account; data = { accessToken: 'isolated-audit-browser' }; }
    else if (path === '/me') {
      const grant = (scope, permissionCodes) => ({ roleCode: scope, source: 'DIRECT', sourceId: scope, dataScope: scope, orgUnitIds: scope === 'TENANT' ? [] : ['org'], permissionCodes });
      const grants = actor === 'narrow-auditor' ? [grant('ORG_SUBTREE', ['audit.read']), grant('TENANT', ['notifications.read_self'])]
        : actor === 'denied' ? [grant('SELF', ['notifications.read_self'])]
        : [grant('TENANT', ['audit.read'])];
      data = { user: { id: actor, displayName: actor, employeeId: null, orgUnitId: null, roleCodes: ['AUDIT'] }, permissionCodes: [...new Set(grants.flatMap(grant => grant.permissionCodes))], grants };
    } else if (path === '/audit-logs') {
      assert.equal(actor, 'auditor', 'audit queries require audit.read and TENANT from the same grant');
      assert.equal(method, 'GET', 'audit endpoint is read-only');
      assert.equal(url.searchParams.get('pageSize'), '20');
      if (failRead) { status = 503; data = { message: '审计日志读取暂时失败，请刷新重试' }; }
      else {
        const items = (empty ? [] : entries).filter(item => {
          for (const key of ['resourceType', 'resourceId', 'action']) if (url.searchParams.get(key) && item[key] !== url.searchParams.get(key)) return false;
          if (url.searchParams.get('actorUserId') && item.actor.id !== url.searchParams.get('actorUserId')) return false;
          if (url.searchParams.get('from') && item.createdAt < url.searchParams.get('from')) return false;
          if (url.searchParams.get('to') && item.createdAt >= url.searchParams.get('to')) return false;
          return true;
        });
        const pageNo = Number(url.searchParams.get('page'));
        data = { items: items.slice((pageNo - 1) * 20, pageNo * 20), page: pageNo, pageSize: 20, total: items.length };
      }
    } else if (path === '/notifications') data = { items: [], page: 1, pageSize: 20, total: 0, unreadCount: 0 };
    else { status = 404; data = { message: `Unexpected isolated ${method} ${path}` }; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const login = async account => {
    await page.getByLabel('工号 / 账号', { exact: true }).fill(account);
    await page.getByLabel('密码', { exact: true }).fill('isolated-password');
    await button(page, '登录').click(); await button(page, '退出登录').waitFor();
  };
  const waitAudit = () => page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/audit-logs'));
  const actAndRead = async action => { await Promise.all([waitAudit(), action()]); };
  try {
    await page.goto(`${origin}/audit`); await login('auditor');
    const panel = page.getByRole('region', { name: '审计日志', exact: true });
    await panel.getByRole('heading', { name: 'employee.create', exact: true }).waitFor();
    await panel.getByText('<img src=x onerror=alert(1)>安全操作者', { exact: false }).waitFor();
    assert.equal(await panel.locator('img, a').count(), 0);
    assert.doesNotMatch(await panel.innerText(), /CANARY_PRIVATE_|203\.0\.113\.73/);
    assert.equal(await panel.getByRole('button', { name: /编辑|删除|新增|撤销/ }).count(), 0);
    await actAndRead(() => button(panel, '下一页').click());
    await panel.getByText(resourceId(20), { exact: true }).waitFor();
    assert.ok(reads.some(read => read.path === '/audit-logs' && read.query.page === '2'));
    await actAndRead(() => button(panel, '上一页').click());
    const first = panel.locator('article').filter({ has: page.getByRole('heading', { name: 'employee.create', exact: true }) });
    await actAndRead(() => button(first, '只看此操作者').click());
    await panel.getByText('第1页 · 共1条', { exact: true }).waitFor();
    const filters = panel.getByRole('form', { name: '审计筛选', exact: true });
    assert.equal(await filters.getByLabel('操作者编号', { exact: true }).inputValue(), actorA, 'row shortcut synchronizes controlled actor input');
    await filters.getByLabel('业务类型', { exact: true }).fill('employee');
    await filters.getByLabel('业务记录编号', { exact: true }).fill(resourceId(0));
    await filters.getByLabel('操作代码', { exact: true }).fill('employee.create');
    await filters.getByLabel('开始时间', { exact: true }).fill('2026-11-18T09:00');
    await filters.getByLabel('结束时间', { exact: true }).fill('2026-11-18T10:00');
    await actAndRead(() => button(filters, '查询审计日志').click());
    await first.waitFor();
    assert.deepEqual(reads.filter(read => read.path === '/audit-logs').at(-1).query, {
      page: '1', pageSize: '20', actorUserId: actorA, resourceType: 'employee', resourceId: resourceId(0), action: 'employee.create', from: '2026-11-18T12:00:00.000Z', to: '2026-11-18T13:00:00.000Z',
    });
    await filters.getByLabel('结束时间', { exact: true }).fill('2026-11-18T08:00');
    const beforeInvalid = reads.filter(read => read.path === '/audit-logs').length;
    await button(filters, '查询审计日志').click(); await panel.getByText('结束时间必须晚于开始时间', { exact: true }).waitFor();
    assert.equal(reads.filter(read => read.path === '/audit-logs').length, beforeInvalid, 'invalid interval never fetches');
    assert.equal(await filters.getByLabel('操作者编号', { exact: true }).inputValue(), actorA);
    await actAndRead(() => button(filters, '清空筛选').click());
    await panel.getByText('第1页 · 共22条', { exact: true }).waitFor();
    assert.equal(await filters.getByLabel('操作者编号', { exact: true }).inputValue(), '');
    assert.equal(await filters.getByLabel('开始时间', { exact: true }).inputValue(), '');
    assert.deepEqual(reads.filter(read => read.path === '/audit-logs').at(-1).query, { page: '1', pageSize: '20' });
    failRead = true; await actAndRead(() => button(panel, '刷新审计日志').click());
    await panel.getByText('审计日志读取暂时失败，请刷新重试', { exact: true }).waitFor();
    failRead = false; empty = true; await actAndRead(() => button(panel, '刷新审计日志').click());
    await panel.getByText('当前条件下暂无操作记录。', { exact: true }).waitFor();
    empty = false; await actAndRead(() => button(panel, '刷新审计日志').click()); await first.waitFor();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(() => {
        const sider = document.querySelector('.admin-sider');
        return sider?.classList.contains('ant-layout-sider-collapsed') && !sider.getAnimations().some(animation => animation.playState === 'running' || animation.pending);
      }, undefined, { timeout: 5000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `No document overflow at ${width}px`);
      assert.equal(await panel.evaluate(element => element.scrollWidth > element.clientWidth + 1), false);
    }
    assert.doesNotMatch(await panel.innerText(), /CANARY_PRIVATE_|203\.0\.113\.73/);
    await page.setViewportSize({ width: 1440, height: 1100 }); await button(page, '退出登录').click();
    const beforeNarrow = reads.filter(read => read.path === '/audit-logs').length; await login('narrow-auditor');
    await page.getByText('审计查询需要 audit.read 的总部范围授权。', { exact: true }).waitFor();
    assert.equal(reads.filter(read => read.path === '/audit-logs').length, beforeNarrow, 'an unrelated tenant grant cannot elevate narrow audit.read');
    await button(page, '退出登录').click(); await login('denied'); await page.getByText('暂无此页面权限', { exact: true }).waitFor();
    assert.equal(reads.filter(read => read.path === '/audit-logs').length, beforeNarrow);
    assert.deepEqual(writes, [], 'audit UI must never write a business record'); assert.deepEqual(errors, []);
    console.log('MILESTONE: 审计同来源总部权限、安全元数据、筛选时间偏移、操作者同步、分页重试及窄屏只读验证 PASS');
  } catch (error) {
    console.error('AUDIT_OVERFLOW_GEOMETRY', JSON.stringify(await page.evaluate(() => {
      const panel = document.querySelector('section[aria-label="审计日志"]');
      const bounds = panel?.getBoundingClientRect();
      return { viewport: innerWidth, documentWidth: document.documentElement.scrollWidth, panel: bounds?.toJSON(), panelScrollWidth: panel?.scrollWidth, panelClientWidth: panel?.clientWidth, children: panel ? [...panel.querySelectorAll('*')].map(el => {
        const rect = el.getBoundingClientRect(), style = getComputedStyle(el);
        return { tag: el.tagName, className: el.className, name: el.getAttribute('name'), text: el.textContent?.slice(0, 100), bounds: rect.toJSON(), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, minWidth: style.minWidth, width: style.width, whiteSpace: style.whiteSpace, overflowX: style.overflowX };
      }).filter(item => item.bounds.width > 0 && (item.bounds.right > bounds.right + 0.5 || item.scrollWidth > item.clientWidth + 0.5)).slice(0, 60) : [] };
    })));
    await page.screenshot({ path: '/tmp/audit-browser-failure.png', fullPage: true }); throw error;
  }
  finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
