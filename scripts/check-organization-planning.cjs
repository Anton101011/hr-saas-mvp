/* Read-only verification of the locally configured demo's grade history and HC projection. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = name => JSON.parse(fs.readFileSync(path.join(root, '.local', name), 'utf8'));

(async () => {
  const account = read('demo-accounts.json').accounts.admin;
  const grades = read('demo-position-grades-summary.json');
  const manifest = read('organization-demo-manifest.json');
  const base = 'http://127.0.0.1:4000/api/v1';
  const login = await fetch(base + '/auth/login', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({account:account.email,password:account.password})});
  assert.equal(login.status, 200, 'Local login must succeed');
  const {accessToken} = await login.json();
  const chart = async (asOf, rootId) => {
    const query = new URLSearchParams({asOf,capacityMode:'POSITION_ROLLUP'});
    if (rootId) query.set('rootId', rootId);
    const response = await fetch(base + '/organization/chart?' + query, {headers:{Authorization:`Bearer ${accessToken}`}, signal:AbortSignal.timeout(30000)});
    assert.equal(response.status, 200, 'Chart query must succeed');
    return response.json();
  };
  const at = new Date().toISOString();
  const [before, current, scoped] = await Promise.all([
    chart(new Date(Date.parse(grades.effectiveAt) - 1).toISOString()), chart(at), chart(at, manifest.rdId),
  ]);
  assert.equal(grades.changedPositionIds.length, 102);
  for (const id of grades.changedPositionIds) {
    assert.equal(before.positions.find(position => position.id === id)?.gradeId, null, 'Previous grade binding must remain unchanged');
    const position = current.positions.find(position => position.id === id);
    assert.ok(position?.gradeId && position.gradeCode && position.gradeName, 'Current position must resolve its configured grade');
  }
  console.log('MILESTONE: 102个岗位职级版本生效与历史回溯 PASS');
  for (const projection of [before,current,scoped]) {
    assert.equal(new Set(projection.positions.map(position => position.id)).size, projection.positions.length, 'Position rows must not duplicate');
    for (const item of [projection.summary,...projection.positions,...projection.nodes.filter(node => !node.contextOnly)]) {
      assert.equal(item.overHc, item.approvedHc == null ? null : Math.max(item.occupiedHc - item.approvedHc, 0));
      assert.equal(item.budgetOverHc, item.approvedHc == null ? null : Math.max(item.occupiedHc + item.reservedHc + item.pendingHc - item.approvedHc, 0));
    }
  }
  const parent = new Map(current.nodes.map(node => [node.id,node.parentId]));
  for (const position of scoped.positions) {
    let org = position.orgUnitId;
    const seen = new Set();
    while (org && org !== manifest.rdId && !seen.has(org)) {seen.add(org);org = parent.get(org);}
    assert.equal(org, manifest.rdId, 'Scoped details must only contain the selected department and descendants');
  }
  assert.ok(scoped.nodes.some(node => !node.contextOnly && node.gradeSummary.length));
  console.log('MILESTONE: 真实组织图职级聚合、范围隔离与HC超额公式 PASS');
})().catch(error => {console.error('Organization planning check failed:', error.message);process.exitCode = 1;});
