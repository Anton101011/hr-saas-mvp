/* Every business API request is intercepted; no tenant records are modified. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3021';
const project = { id: 'project', code: 'P1', name: '计划投入项目', type: 'PROJECT', active: true };
const committee = { id: 'committee', code: 'C1', name: '技术委员会', type: 'COMMITTEE', active: true };
const active = { id: 'active', employeeId: 'employee', employee: { fullName: '投入测试员工', employeeNo: 'E1' }, memberRole: '开发', validFrom: '2026-01-01T00:00:00Z', validTo: null, cancelledAt: null, plannedFte: null, version: 4 };
const members = [active, { ...active, id: 'ended', memberRole: '历史成员', validTo: '2026-01-02T00:00:00Z', plannedFte: 0.1 }, { ...active, id: 'cancelled', memberRole: '取消成员', cancelledAt: '2026-01-01T00:00:00Z' }];
const writes = [];
let rejectWrite = false;
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const method = request.method();
    let status = 200, data = [];
    if (path === '/auth/login') data = { accessToken: 'isolated-allocation' };
    else if (path === '/me') {
      const permissionCodes = ['organization.read', 'organization.update', 'employees.read'];
      data = { user: { id: 'hr', displayName: '测试HR', employeeId: 'employee', roleCodes: ['HR'] }, permissionCodes, grants: [{ roleCode: 'HR', source: 'DIRECT', sourceId: 'hr', dataScope: 'TENANT', orgUnitIds: [], permissionCodes }] };
    } else if (path === '/organization/catalog') data = { families: [], categories: [], sequences: [], grades: [], jds: [], salaryBands: [], virtualOrgs: [project, committee] };
    else if (path === '/organization/snapshot') data = { asOf: new Date().toISOString(), units: [], positions: [], migrationIssues: [] };
    else if (path === '/organization/virtual-orgs/project/members') data = members;
    else if (path === '/organization/virtual-orgs/committee/members') data = [{ ...active, id: 'committee-member' }];
    else if (path === '/employees') data = { items: [], total: 0 };
    else if (path === '/organization/virtual-memberships/active/allocation' && method === 'POST') {
      const body = request.postDataJSON();
      writes.push(body);
      assert.equal(body.expectedVersion, active.version);
      if (rejectWrite) { status = 409; data = { message: '已知项目投入超出主岗容量，请刷新后重试' }; }
      else { active.plannedFte = body.plannedFte; active.version++; data = active; }
    } else if (path === '/me/virtual-organizations') data = {
      evaluatedAt: new Date().toISOString(), linked: true, catalogMetadataScope: 'CURRENT_CATALOG',
      allocation: { primaryFte: 0.8, knownProjectFte: active.plannedFte ?? 0, unknownProjectCount: active.plannedFte == null ? 1 : 0, availableFte: active.plannedFte == null ? null : 0.8 - active.plannedFte, status: active.plannedFte == null ? 'UNKNOWN' : 'AVAILABLE' },
      items: [{ ...active, organization: project }],
    };
    else if (!['/org-units', '/cost-centers', '/jobs', '/positions', '/hc-budgets', '/organization/changes'].includes(path)) { status = 404; data = { message: `Unexpected isolated ${method} ${path}` }; }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  try {
    await page.goto(`${origin}/org/settings`);
    await page.getByLabel('工号 / 账号').fill('allocation-hr');
    await page.getByLabel('密码', { exact: true }).fill('isolated-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('tab', { name: '全局字典与虚拟组织', exact: true }).click();
    await page.getByRole('button', { name: '虚拟组织', exact: true }).click();
    const openOrg = async name => {
      const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: new RegExp(name) }) });
      await row.getByRole('button', { name: '查看 / 维护', exact: true }).click();
    };
    await openOrg('计划投入项目');
    let form = page.getByRole('form', { name: '维护项目计划投入', exact: true });
    await form.waitFor();
    assert.equal(await form.count(), 1, 'ended and cancelled membership rows have no allocation editor');
    await page.getByText('计划投入：未知', { exact: true }).first().waitFor();
    await form.getByLabel('计划投入 FTE', { exact: true }).fill('0');
    await form.getByLabel('投入调整原因').fill('明确零计划投入');
    await form.getByRole('button', { name: '保存计划投入', exact: true }).click();
    await page.getByText('计划投入：0 FTE', { exact: true }).waitFor();
    assert.deepEqual(writes.at(-1), { expectedVersion: 4, plannedFte: 0, reason: '明确零计划投入' });
    form = page.getByRole('form', { name: '维护项目计划投入', exact: true });
    await form.getByLabel('计划投入 FTE', { exact: true }).fill('0.375');
    await form.getByLabel('投入生效时间').fill('2027-06-01T09:00');
    await form.getByLabel('投入调整原因').fill('预约未来计划投入');
    await form.getByRole('button', { name: '保存计划投入', exact: true }).click();
    await page.getByText('计划投入：0.375 FTE', { exact: true }).waitFor();
    assert.match(writes.at(-1).effectiveAt, /Z$/);
    assert.equal(writes.at(-1).expectedVersion, 5);
    rejectWrite = true;
    form = page.getByRole('form', { name: '维护项目计划投入', exact: true });
    await form.getByLabel('计划投入 FTE', { exact: true }).fill('1');
    await form.getByLabel('投入调整原因').fill('触发容量冲突');
    await form.getByRole('button', { name: '保存计划投入', exact: true }).click();
    await page.getByText('已知项目投入超出主岗容量，请刷新后重试', { exact: true }).waitFor();
    await page.getByText('计划投入：0.375 FTE', { exact: true }).waitFor();
    rejectWrite = false;
    await form.getByLabel('计划投入 FTE', { exact: true }).fill('');
    await form.getByLabel('投入生效时间').fill('');
    await form.getByLabel('投入调整原因').fill('恢复未知计划投入');
    await form.getByRole('button', { name: '保存计划投入', exact: true }).click();
    await page.getByText('计划投入：未知', { exact: true }).first().waitFor();
    assert.equal(writes.at(-1).plannedFte, null);
    assert.equal('effectiveAt' in writes.at(-1), false);
    await openOrg('技术委员会');
    await page.getByRole('heading', { name: '维护 · 技术委员会', exact: true }).waitFor();
    assert.equal(await page.getByRole('form', { name: '维护项目计划投入', exact: true }).count(), 0);
    await page.getByRole('button', { name: '我的项目', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '我的项目', exact: true });
    await dialog.getByText('主岗容量：0.8 FTE', { exact: true }).waitFor();
    await dialog.getByText('可用容量：未知', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log('MILESTONE: 项目计划投入零/未知、版本、生效时间、冲突反馈及自助汇总浏览器验证 PASS');
  } catch (error) {
    await page.screenshot({ path: '/tmp/project-allocation-browser-failure.png', fullPage: true });
    throw error;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
