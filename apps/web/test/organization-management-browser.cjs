const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
// Isolated transport fixtures verify UI contracts; no fixture is shipped with the application.
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_EXECUTABLE_PATH ? { executablePath: process.env.CHROME_EXECUTABLE_PATH } : {}) });
  const page = await browser.newPage(); const errors = []; const writes = []; let delayed = false;
  page.on('pageerror', error => errors.push(error.message));
  const grant = ['organization.read', 'organization.create', 'organization.update', 'organization.changes.approve', 'workflows.templates.read', 'workflows.templates.manage'];
  const context = { user: { id: 'reviewer', displayName: '组织管理员', employeeId: null, orgUnitId: null, uiLocale: 'zh-CN' }, permissionCodes: grant, grants: [{ dataScope: 'TENANT', permissionCodes: grant }] };
  const capacity = { approvedHc: 3, approvedFte: 3, actualCount: 1, occupancyHc: 1, occupancyFte: 1, reservedHc: 0, pendingHc: 0, availableHc: 2, vacancyHc: 2, overHc: 0, staffingStatus: 'UNDER' };
  const unit = { id: 'org', code: 'ORG', name: '组织快照', parentId: null, active: true, type: 'COMPANY', level: 1, costCenterId: null, costCenter: null, directCount: 1, subtreeCount: 1, activeCount: 1, suspendedCount: 0, pendingExitCount: 0, capacity: { direct: capacity, subtree: null }, leadership: [{ id: 'binding', kind: 'PRIMARY', positionId: 'position', positionTitle: '负责人岗位', holders: [{ id: 'employee', fullName: '有效任职人', employeeNo: 'E1' }], vacant: false, selection: 'PRIMARY_HOLDER', validTo: null }] };
  const position = { ...capacity, id: 'position', code: 'POS', title: '负责人岗位', orgUnitId: 'org', jobId: null, gradeId: null, costCenterId: null, active: true, allowMultipleHolders: true, reporting: [], jdAssignments: [] };
  const changes = [{ id: 'own', requestedById: 'reviewer', kind: 'ORG', resourceId: 'org', status: 'PENDING', version: 2, reason: '本人变更', payload: { name: '本人变更' }, effectiveAt: null }, { id: 'other', requestedById: 'another-admin', kind: 'ORG', resourceId: 'org', status: 'PENDING', version: 5, reason: '他人变更', payload: { name: '他人变更' }, effectiveAt: null }];
  await page.route('**/api/v1/**', async route => {
    const request = route.request(); const url = new URL(request.url()); const path = url.pathname.replace('/api/v1', ''); let body = [];
    if (request.method() !== 'GET') { const data = request.postDataJSON(); writes.push({ path, data }); if (path === '/auth/login') body = { accessToken: 'isolated-test-token' }; else if (path === '/workflow-templates') body = { id: 'workflow', name: data.name, version: 2, active: true, steps: data.steps }; else body = { id: 'created' }; }
    else if (path === '/me') body = context;
    else if (path === '/organization/snapshot') { const date = url.searchParams.get('asOf'); if (delayed && date?.startsWith('2027')) await new Promise(resolve => setTimeout(resolve, 500)); body = { asOf: date || '2026-10-28T10:00:00Z', historyStartsAt: '2026-01-01T00:00:00Z', units: [{ ...unit, name: date?.startsWith('2027') ? '旧延迟快照' : date?.startsWith('2028') ? '最新查询快照' : unit.name }], positions: [position], migrationIssues: [] }; }
    else if (path === '/organization/catalog') body = { families: [], categories: [], sequences: [], grades: [], jds: [], virtualOrgs: [], salaryBands: [] };
    else if (path === '/organization/changes') body = changes;
    else if (path === '/workflow-templates') body = [{ id: 'workflow', name: '动态负责人审批', version: 1, active: true, steps: [{ name: '组织负责人', stepOrder: 1, approverUserId: null, approverRoleId: null, approverOrgLeader: true }] }];
    else if (path === '/org-units') body = [unit];
    else if (path === '/positions') body = [position];
    else if (path === '/organization/org-units/org/versions') body = [{ id: 'historical-version', orgUnitId: 'org', parentOrgUnitId: null, name: '历史组织名称', type: 'COMPANY', active: true, costCenterId: null, revision: 1, validFrom: '2026-01-01T00:00:00Z', validTo: null, recordedTo: null }];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  try {
    await page.goto(process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3017'); await page.waitForLoadState('networkidle');
    await page.getByLabel('工号 / 账号').fill('ui-test'); await page.getByLabel('密码', { exact: true }).fill('ui-test-pass'); await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('heading', { name: '行政组织树', exact: true }).waitFor();
    assert.equal(await page.locator('[data-chart-node]').count(), 1); assert.ok((await page.locator('body').innerText()).includes('有效任职人'));
    await page.getByRole('button', { name: '查看 / 维护', exact: true }).first().click();
    assert.equal(await page.locator('select[name="positionId"]').count(), 1); assert.equal(await page.locator('select[name="employeeId"]').count(), 0);
    assert.ok((await page.locator('body').innerText()).includes('未核定，不代表零编制'));
    await page.getByText('更正历史组织版本', { exact: true }).click(); await page.getByLabel('待更正生效期间').selectOption('historical-version'); await page.getByLabel('历史组织名称', { exact: true }).fill('已更正历史名称'); await page.getByLabel('更正原因', { exact: true }).fill('修正历史记录'); await page.getByRole('button', { name: '保存历史更正草稿', exact: true }).click();
    await page.waitForFunction(() => document.body.innerText.includes('已保存，请查看最新记录')); const correction = writes.find(w => w.path === '/organization/changes' && w.data.payload?.correctVersionId); assert.equal(correction.data.payload.correctVersionId, 'historical-version'); assert.equal(correction.data.payload.name, '已更正历史名称');
    await page.getByRole('button', { name: '行政变更', exact: true }).click(); await page.getByText('原因：他人变更', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: '批准', exact: true }).count(), 1, 'self approval must be absent');
    await page.getByRole('button', { name: '批准', exact: true }).click();
    await page.waitForFunction(() => document.body.innerText.includes('已保存，请查看最新记录'));
    const approval = writes.find(w => w.path.endsWith('/approve')); assert.equal(approval.path, '/organization/changes/other/approve'); assert.equal(approval.data.expectedVersion, 5);
    await page.getByRole('button', { name: '全局字典与虚拟组织', exact: true }).click(); await page.getByRole('button', { name: '虚拟组织', exact: true }).click();
    await page.getByText('新增虚拟组织', { exact: true }).click(); const create = page.locator('form').filter({ has: page.locator('input[name="code"]') });
    await create.getByLabel('编码', { exact: true }).fill('PROJECT'); await create.getByLabel('名称', { exact: true }).fill('协作组'); await create.getByLabel('组织类型').selectOption('COMMITTEE'); await create.getByRole('button', { name: '新增配置', exact: true }).click();
    await page.waitForFunction(() => document.body.innerText.includes('已保存，请查看最新记录'));
    const virtual = writes.find(w => w.path === '/organization/catalog/virtual-orgs'); assert.equal(virtual.data.type, 'COMMITTEE');
    await page.getByRole('button', { name: '组织全景', exact: true }).click(); delayed = true;
    await page.getByLabel('组织查询时点').fill('2027-01-01T09:00'); await page.getByRole('button', { name: '查询', exact: true }).click();
    await page.getByLabel('组织查询时点').fill('2028-01-01T09:00'); await page.getByRole('button', { name: '查询', exact: true }).click();
    await page.getByRole('cell', { name: '最新查询快照 ORG', exact: false }).waitFor(); await page.waitForTimeout(600);
    assert.equal(await page.getByText('旧延迟快照', { exact: true }).count(), 0, 'late snapshots must never replace current query');
    await page.getByRole('button', { name: '横向', exact: true }).click();
    for (const extension of ['SVG', 'PNG']) { const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: `下载 ${extension}`, exact: true }).click()]); assert.ok(download.suggestedFilename().endsWith(`.${extension.toLowerCase()}`)); }
    await page.getByRole('button', { name: '全屏', exact: true }).click(); await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: '/tmp/hr-org-ui-check-mobile.png', fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile page must fit viewport');
    await page.setViewportSize({ width: 1440, height: 1000 }); await page.locator('nav').getByRole('button', { name: '职位与编制', exact: false }).click();
    await page.getByRole('button', { name: '调整编制', exact: true }).click(); await page.getByLabel('核定人数 HC', { exact: true }).fill('4'); await page.getByLabel('核定 FTE', { exact: true }).fill('3.5'); await page.getByLabel('调整原因', { exact: true }).fill('编制审批回归');
    await page.getByRole('button', { name: '保存编制变更草稿', exact: true }).click({ timeout: 3000 });
    await page.getByText('已保存变更草稿，请到“组织架构 → 行政变更”提交审批。', { exact: true }).waitFor();
    const positionChange = writes.find(w => w.path === '/organization/changes' && w.data.kind === 'POSITION'); assert.equal(positionChange.data.resourceId, 'position'); assert.deepEqual(positionChange.data.payload, { approvedHc: 4, approvedFte: 3.5 }); assert.equal(writes.some(w => /^\/positions\/[^/]+\/(capacities|versions)$/.test(w.path)), false, 'legacy position editing cannot bypass change review');
    await page.locator('nav').getByRole('button', { name: '审批配置', exact: false }).click();
    await page.getByText('组织负责人（按岗位动态解析）', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('节点审批方式').inputValue(), 'ORG_LEADER');
    assert.equal(await page.getByLabel('节点审批成员', { exact: true }).count(), 0); assert.equal(await page.getByLabel('节点审批角色', { exact: true }).count(), 0);
    await page.getByRole('button', { name: '发布新版本', exact: true }).click();
    await page.getByText('基于当前 v2', { exact: false }).waitFor(); const flow = writes.find(w => w.path === '/workflow-templates'); assert.equal(flow.data.steps[0].approverOrgLeader, true); assert.equal('approverUserId' in flow.data.steps[0], false); assert.equal('approverRoleId' in flow.data.steps[0], false);
    assert.deepEqual(errors, []); console.log('Organization UI browser contract checks passed: position leaders, capacity, historical correction draft, legacy capacity approval draft, no self approval, expectedVersion, virtual type, stale snapshot protection, chart SVG/PNG downloads and controls, mobile width, dynamic workflow leader load/publish.');
  } catch (error) { console.error('Browser errors', errors); console.error((await page.locator('body').innerText()).slice(-6000)); await page.screenshot({ path: '/tmp/hr-org-ui-check-failure.png', fullPage: true }); throw error; } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
