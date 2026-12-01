// Runs the exact mobile ApiClient against the real local API; no native UI claim.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
if (process.env.ALLOW_LOCAL_HTTP_TESTS !== 'yes' && process.env.CHECK_LOGIN_ONLY !== 'yes') throw Error('Set ALLOW_LOCAL_HTTP_TESTS=yes for local development writes');
const { ApiClient } = require(process.env.MOBILE_API_BUILD || path.resolve(__dirname, '../.local/runtime/mobile-api.js'));
const credentials = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../.local/demo-accounts.json'), 'utf8'));
(async () => {
  const base = 'http://127.0.0.1:4000/api/v1';
  async function login(name) {
    const result = await new ApiClient(base, null).request('/auth/login', { method: 'POST', body: JSON.stringify({ account: credentials.accounts[name].email, password: credentials.accounts[name].password }) });
    return new ApiClient(base, result.accessToken);
  }
  const manager = await login('manager'), approver = await login('approver');
  const profile = await manager.request('/me/employment'); assert.ok(profile.employee); assert.ok(profile.assignments.length);
  if (process.env.CHECK_LOGIN_ONLY === 'yes') {
    const numbered = await new ApiClient(base, null).request('/auth/login', { method: 'POST', body: JSON.stringify({ account: 'LOCAL-M001', password: credentials.accounts.manager.password }) });
    assert.ok(numbered.accessToken);
    assert.ok(Array.isArray(await manager.request('/hc-budgets')));
    assert.ok(Array.isArray(await approver.request('/workflow-tasks')));
    console.log('Mobile ApiClient: account/employee-number login, current employment and authorized reads passed without creating business data.');
    return;
  }
  const budget = (await manager.request('/hc-budgets')).find(b => b.remainingCount >= 2); assert.ok(budget, 'Create a scoped local budget with at least 2 spare seats');
  const before = budget.remainingCount;
  const request = await manager.request('/hc-requests', { method: 'POST', body: JSON.stringify({ budgetId: budget.id, orgUnitId: budget.orgUnitId, positionId: budget.positionId, requestedCount: 1, neededBy: `${budget.fiscalYear}-12-20`, reason: '移动端共用 API 客户端真实联调' }) });
  await manager.request(`/hc-requests/${request.id}/submit`, { method: 'POST' });
  const task = (await approver.request('/workflow-tasks')).find(t => t.instance.businessId === request.id); assert.ok(task);
  const detail = await approver.request(`/workflow-tasks/${task.id}`); assert.equal(detail.business.requestedCount, 1);
  await approver.request(`/workflow-tasks/${task.id}/decision`, { method: 'POST', body: JSON.stringify({ decision: 'APPROVED', comment: '移动端 API 客户端验证通过' }) });
  assert.equal((await manager.request('/hc-requests')).items.find(r => r.id === request.id).status, 'APPROVED');
  assert.equal((await manager.request('/hc-budgets')).find(b => b.id === budget.id).remainingCount, before - 1);
  console.log('Mobile ApiClient: real login, employment, scoped budgets, HC submit, task detail/approve and quota refresh passed; native device UI not exercised.');
})().catch(error => { console.error(error.message); process.exit(1); });
