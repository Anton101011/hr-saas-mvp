/* All business requests are intercepted. No real employee or cost data is modified. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3021';
const centers = [{ id: 'cc1', code: 'CC1', name: '当前财务中心', active: true }, { id: 'cc2', code: 'CC2', name: '当前研发中心', active: true }];
const record = { id: 'allocation-old', versionNo: 1, validFrom: '2026-01-01T00:00:00Z', validTo: null, cancelledAt: null, items: [{ costCenterId: 'cc1', code: 'OLD', name: '发布时旧中心名称', basisPoints: 10000 }] };
const state = { actor: 'author', changes: [], history: [record], allocation: record, self: 'configured', writes: [], reads: [] };
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const endpoint = url.pathname.replace('/api/v1', '');
    const method = request.method();
    const body = method === 'GET' ? null : request.postDataJSON();
    let data = [], status = 200;
    if (method === 'GET') state.reads.push(endpoint);
    else if (endpoint !== '/auth/login') state.writes.push({ endpoint, body });
    if (endpoint === '/auth/login') { state.actor = body.account; data = { accessToken: 'isolated-cost-allocation' }; }
    else if (endpoint === '/me') {
      const permissionCodes = ['organization.read', 'organization.update', 'organization.changes.approve', 'employees.read'];
      data = { user: { id: state.actor, displayName: state.actor, employeeId: 'employee', roleCodes: ['HR'] }, permissionCodes, grants: [{ roleCode: 'HR', source: 'DIRECT', sourceId: 'hr', dataScope: 'TENANT', orgUnitIds: [], permissionCodes }] };
    } else if (endpoint === '/employees') data = { items: [{ id: 'employee', employeeNo: 'E100', fullName: '成本测试员工' }], total: 1 };
    else if (endpoint === '/cost-centers') data = centers;
    else if (endpoint === '/organization/catalog') data = { families: [], categories: [], sequences: [], grades: [], jds: [], virtualOrgs: [], salaryBands: [] };
    else if (endpoint === '/organization/snapshot') data = { asOf: '2026-11-13T00:00:00Z', units: [], positions: [], migrationIssues: [] };
    else if (endpoint === '/organization/employees/employee/cost-allocations') data = { employeeId: 'employee', timelineVersion: 1, asOf: url.searchParams.get('asOf') || new Date().toISOString(), state: 'CONFIGURED', metadataScope: 'CONFIGURATION_SNAPSHOT', allocation: url.searchParams.has('asOf') ? record : state.allocation, history: state.history };
    else if (endpoint === '/organization/changes' && method === 'GET') data = state.changes;
    else if (endpoint === '/organization/changes' && method === 'POST') {
      assert.equal(body.kind, 'COST_ALLOCATION');
      assert.equal(body.resourceId, 'employee');
      assert.equal(body.payload.items.reduce((sum, item) => sum + item.basisPoints, 0), 10000);
      data = { ...body, id: `change-${state.changes.length + 1}`, status: 'DRAFT', version: 1, requestedById: state.actor };
      state.changes.push(data); status = 201;
    } else if (/^\/organization\/changes\/[^/]+\/(submit|approve|reject|withdraw)$/.test(endpoint)) {
      const [, , , id, action] = endpoint.split('/');
      const change = state.changes.find(item => item.id === id);
      assert.equal(body.expectedVersion, change.version);
      if (action === 'submit') { assert.equal(state.actor, change.requestedById); change.status = 'PENDING'; }
      else if (action === 'withdraw') { assert.equal(state.actor, change.requestedById); assert.ok(['DRAFT', 'PENDING'].includes(change.status)); change.status = 'WITHDRAWN'; }
      else {
        assert.notEqual(state.actor, change.requestedById);
        change.status = action === 'approve' ? 'PUBLISHED' : 'REJECTED';
        if (action === 'approve') {
          state.allocation = { ...record, id: 'allocation-new', versionNo: 2, validFrom: change.effectiveAt || new Date().toISOString(), items: change.payload.items.map(item => ({ ...item, code: centers.find(center => center.id === item.costCenterId).code, name: centers.find(center => center.id === item.costCenterId).name })) };
          state.history.push(state.allocation);
        }
      }
      change.version++; data = change;
    } else if (endpoint === '/me/cost-allocations') {
      if (state.self === 'error') { status = 503; data = { message: '成本分配读取暂时失败' }; }
      else data = { linked: state.self !== 'unlinked', asOf: new Date().toISOString(), state: state.self === 'unconfigured' ? 'UNCONFIGURED' : 'CONFIGURED', metadataScope: 'CONFIGURATION_SNAPSHOT', allocation: ['unlinked', 'unconfigured'].includes(state.self) ? null : state.allocation };
    } else if (!['/org-units', '/jobs', '/positions', '/hc-budgets'].includes(endpoint)) { status = 404; data = { message: `Unexpected isolated ${method} ${endpoint}` }; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const login = async actor => {
    await page.getByLabel('工号 / 账号').fill(actor);
    await page.getByLabel('密码', { exact: true }).fill('isolated-password');
    await button(page, '登录').click();
    await button(page, '退出登录').waitFor();
  };
  const openCosts = async () => {
    await page.getByRole('tab', { name: '成本分配', exact: true }).click();
    const panel = page.getByRole('region', { name: '员工成本分配管理', exact: true });
    await panel.getByLabel('成本分配员工', { exact: true }).selectOption('employee');
    await panel.getByText('发布时旧中心名称', { exact: false }).first().waitFor();
    return panel;
  };
  try {
    await page.goto(`${origin}/org/settings`);
    await login('author');
    let panel = await openCosts();
    await panel.getByLabel('搜索成本分配员工', { exact: true }).fill('其他员工');
    await button(panel, '查询成本分配员工').click();
    assert.equal(await panel.getByLabel('成本分配员工', { exact: true }).inputValue(), '');
    assert.equal(await panel.getByRole('form', { name: '成本分配草稿', exact: true }).count(), 0);
    await panel.getByLabel('成本分配员工', { exact: true }).selectOption('employee');
    let form = panel.getByRole('form', { name: '成本分配草稿', exact: true });
    await form.getByLabel('成本中心 1', { exact: true }).selectOption('cc1');
    await form.getByLabel('分配比例 1（%）', { exact: true }).fill('33.33');
    await button(form, '添加分配成本中心').click();
    await form.getByLabel('成本中心 2', { exact: true }).selectOption('cc2');
    await form.getByLabel('分配比例 2（%）', { exact: true }).fill('66.66');
    await form.getByLabel('成本分配原因', { exact: true }).fill('完整成本分配变更');
    await button(form, '保存成本分配草稿').click();
    await panel.getByRole('alert').filter({ hasText: '合计必须为 100%' }).waitFor();
    assert.equal(state.writes.length, 0);
    await form.getByLabel('分配比例 2（%）', { exact: true }).fill('66.67');
    const meReads = state.reads.filter(endpoint => endpoint === '/me').length;
    await button(form, '保存成本分配草稿').click();
    await button(panel, '提交成本分配审批').waitFor();
    assert.equal(await panel.getByLabel('成本分配员工', { exact: true }).inputValue(), 'employee');
    assert.equal(state.reads.filter(endpoint => endpoint === '/me').length, meReads, 'mutation refresh stays local');
    assert.deepEqual(state.changes[0].payload.items, [{ costCenterId: 'cc1', basisPoints: 3333 }, { costCenterId: 'cc2', basisPoints: 6667 }]);
    await button(panel, '撤回成本分配').click();
    await panel.getByRole('heading', { name: '已撤回 · 申请版本 2', exact: true }).waitFor();
    assert.equal(state.changes[0].status, 'WITHDRAWN');
    assert.deepEqual(state.writes.at(-1), { endpoint: '/organization/changes/change-1/withdraw', body: { expectedVersion: 1 } });
    assert.equal(await button(panel, '撤回成本分配').count(), 0);
    await button(form, '保存成本分配草稿').click();
    await button(panel, '提交成本分配审批').click();
    await panel.getByText('本人申请不能自审，请由另一位有权限的管理员审批。', { exact: true }).waitFor();
    await button(panel, '撤回成本分配').click();
    await panel.getByRole('heading', { name: '已撤回 · 申请版本 3', exact: true }).waitFor();
    assert.equal(state.changes[1].status, 'WITHDRAWN');
    assert.deepEqual(state.writes.at(-1), { endpoint: '/organization/changes/change-2/withdraw', body: { expectedVersion: 2 } });
    await button(form, '保存成本分配草稿').click();
    await button(panel, '提交成本分配审批').click();
    await panel.getByText('本人申请不能自审，请由另一位有权限的管理员审批。', { exact: true }).waitFor();
    assert.equal(await button(panel, '批准成本分配').count(), 0);
    await button(page, '退出登录').click();
    await login('reviewer');
    panel = await openCosts();
    await button(panel, '批准成本分配').click();
    await panel.getByRole('heading', { name: '已批准发布 · 申请版本 3', exact: true }).waitFor();
    centers[0].name = '事后改名财务中心';
    await button(panel, '刷新成本分配').click();
    await panel.getByText('CC1 · 当前财务中心：33.33%', { exact: true }).first().waitFor();
    await panel.getByLabel('成本分配查询时点', { exact: true }).fill('2026-02-01T09:00');
    await button(panel, '查询成本分配时点').click();
    await panel.getByRole('heading', { name: '所选时点成本分配', exact: true }).waitFor();
    assert.equal(await panel.getByRole('form', { name: '成本分配草稿', exact: true }).count(), 0);
    await panel.getByText('OLD · 发布时旧中心名称：100.00%', { exact: true }).first().waitFor();
    await button(page, '我的成本分配').click();
    const dialog = page.getByRole('dialog', { name: '我的成本分配', exact: true });
    await dialog.getByText('CC1 · 当前财务中心：33.33%', { exact: true }).waitFor();
    for (const [mode, expected] of [['error', '成本分配读取暂时失败'], ['unlinked', '账号尚未绑定员工档案，暂无法查询成本分配。'], ['unconfigured', '尚未配置成本分配。']]) {
      state.self = mode;
      await button(dialog, '刷新我的成本分配').click();
      await dialog.getByText(expected, { exact: true }).waitFor();
    }
    state.self = 'configured';
    await button(dialog, '刷新我的成本分配').click();
    await dialog.getByText('CC1 · 当前财务中心：33.33%', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log('MILESTONE: 成本分配完整比例草稿、独立审批、名称快照、历史与本人重试浏览器验证 PASS');
  } catch (error) {
    await page.screenshot({ path: '/tmp/cost-allocation-browser-failure.png', fullPage: true });
    throw error;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
