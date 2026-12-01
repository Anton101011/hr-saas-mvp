const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORG_CHART_UI_URL || process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3030';
const forbidden = /负责人|直属|直辖|下级人数|李明|陈晨|负责人待配置/;
const units = [
  ['bu', null, '事业群', 'BUSINESS_UNIT', 1, null, 0, 10, 7, 8],
  ['company', 'bu', '测试公司', 'COMPANY', 2, null, 0, 10, 7, 8],
  ['nested-bu', 'company', '嵌套事业部', 'BUSINESS_UNIT', 3, null, 0, 10, 7, 8],
  ['d1', 'nested-bu', '研发一级部门', 'DEPARTMENT', 4, 1, 1, 10, 7, 8],
  ['d2', 'd1', '平台二级部门', 'DEPARTMENT', 5, 2, 2, 6, 4, 5],
  ['d3', 'd2', '基础三级部门', 'DEPARTMENT', 6, 3, 3, null, 2, 3],
  ['zero', 'd1', '零编制部门', 'DEPARTMENT', 5, 2, 2, 0, 0, 0],
].map(([id,parentId,name,orgType,treeDepth,departmentDepth,departmentBandDepth,approvedHc,onPostCount,occupiedHc]) => ({
  id,parentId,name,code:id.toUpperCase(),orgType,treeDepth,departmentDepth,departmentBandDepth,approvedHc,onPostCount,occupiedHc,
  hierarchyLabel:orgType === 'BUSINESS_UNIT' ? 'BU' : orgType === 'COMPANY' ? '公司' : `${['','一','二','三'][departmentDepth]}级部门`,
  contextOnly:false,hasChildren:['bu','company','nested-bu','d1','d2'].includes(id),costCenterCode:id === 'd2' ? 'PLATFORM-CC' : null,costCenterName:id === 'd2' ? '平台成本中心' : null,
}));
const snapshot = { asOf:'2026-10-28T00:00:00.000Z',historyStartsAt:'2020-01-01T00:00:00.000Z',migrationIssues:[],positions:[],units:units.map(unit => ({
  ...unit,type:unit.orgType,active:true,level:unit.treeDepth,costCenterId:null,costCenter:null,directCount:99,subtreeCount:199,
  activeCount:unit.id === 'd1' ? 7 : 0,suspendedCount:1,pendingExitCount:0,
  leadership:unit.id === 'd1' ? [{id:'leader',kind:'ACTING',holders:[{id:'person',fullName:'李明',employeeNo:'E1'}],positionTitle:'负责人岗位',vacant:false}] : [],capacity:{direct:null,subtree:null},
})) };
function chartResponse(url) {
  const rootId = url.searchParams.get('rootId');
  const mode = url.searchParams.get('capacityMode');
  const depth = Number(url.searchParams.get('maxDepartmentDepth') || Infinity);
  const descendants = new Set(rootId ? [rootId] : units.map(unit => unit.id));
  for (const unit of units) if (descendants.has(unit.parentId)) descendants.add(unit.id);
  const ancestors = new Set(); let parent = units.find(unit => unit.id === rootId)?.parentId;
  while (parent) { ancestors.add(parent); parent = units.find(unit => unit.id === parent)?.parentId; }
  const nodes = units.filter(unit => ancestors.has(unit.id) || (descendants.has(unit.id) && (unit.id === rootId || !unit.departmentBandDepth || unit.departmentBandDepth <= depth))).map(unit => ({
    ...unit,contextOnly:ancestors.has(unit.id),approvedHc:ancestors.has(unit.id) || unit.approvedHc === null ? null : mode === 'POSITION_ROLLUP' && ['bu','company','nested-bu','d1'].includes(unit.id) ? 12 : unit.approvedHc,onPostCount:ancestors.has(unit.id) ? null : unit.onPostCount,occupiedHc:ancestors.has(unit.id) ? null : unit.occupiedHc,
  }));
  return {asOf:url.searchParams.get('asOf'),historyStartsAt:snapshot.historyStartsAt,capacityMode:mode,scopeRootId:rootId,nodes,warnings:[],summary:{approvedHc:mode === 'POSITION_ROLLUP' ? 12 : 10,onPostCount:7,occupiedHc:8}};
}
(async () => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const requests = [],errors = []; let denied = false, failure = '', delayOld = false;
  const context = await browser.newContext({viewport:{width:1440,height:1050},acceptDownloads:true});
  // Capture the SVG blob actually rasterized by the PNG exporter, in addition to validating the downloaded PNG.
  await context.addInitScript(() => { window.__chartSvgBlobs = []; const original = URL.createObjectURL; URL.createObjectURL = function(blob) { if (blob.type?.includes('svg')) blob.text().then(text => window.__chartSvgBlobs.push(text)); return original.call(this,blob); }; });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url()), endpoint = url.pathname.replace('/api/v1',''); requests.push({endpoint,query:Object.fromEntries(url.searchParams)});
    let status = 200, data = [];
    if (endpoint === '/auth/login') data = {accessToken:'chart-isolated-test'};
    else if (endpoint === '/me') { const permissionCodes = denied ? ['hc.read'] : ['organization.read','hc.read']; data = {user:{id:'reviewer',displayName:'测试管理员'},permissionCodes,grants:[{dataScope:'TENANT',permissionCodes,orgUnitIds:[]}]}; }
    else if (endpoint === '/organization/snapshot') data = {...snapshot,asOf:url.searchParams.get('asOf') || snapshot.asOf};
    else if (endpoint === '/organization/chart') {
      if (failure) { status = 400; data = {message:failure}; }
      else { data = chartResponse(url); if (delayOld && url.searchParams.get('rootId') === 'company') { data.nodes = data.nodes.map(unit => ({...unit,name:unit.id === 'company' ? '迟到旧公司' : unit.name})); await new Promise(resolve => setTimeout(resolve,650)); } }
    } else if (endpoint === '/organization/catalog') data = {families:[],categories:[],sequences:[],grades:[],jds:[],virtualOrgs:[],salaryBands:[]};
    else if (endpoint === '/org-units') data = snapshot.units;
    else if (endpoint === '/hc-requests' || endpoint === '/workflows/tasks') data = {items:[]};
    await route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  });
  const button = name => page.getByRole('button',{name,exact:true});
  const login = async () => { await page.getByLabel('工号 / 账号').fill('chart-test'); await page.getByLabel('密码',{exact:true}).fill('chart-test-password'); await button('登录').click(); await button('退出登录').waitFor(); };
  const chart = page.getByRole('img',{name:/组织全景树/});
  const svgText = async () => (await chart.locator('svg').textContent()) || '';
  const waitChart = async () => { await page.waitForLoadState('networkidle'); await chart.locator('svg').waitFor(); await page.waitForFunction(() => [...document.querySelectorAll('[role="img"] svg text')].some(item => item.textContent.includes('核定编制'))); };
  const choose = async (label, text) => { await page.locator(`.ant-select[aria-label="${label}"]`).click(); await page.locator('.ant-select-dropdown:visible').getByText(text,{exact:true}).click(); };
  const assertPure = text => assert.doesNotMatch(text,forbidden,'ORG charts and image exports must contain only organization fields');
  try {
    await page.goto(`${origin}/org/overview`); await page.waitForLoadState('networkidle'); await login(); await button('查看组织全景图').waitFor();
    assert.equal(await chart.count(),0,'chart instance must be lazy'); assert.equal(requests.filter(item => item.endpoint === '/organization/chart').length,0,'collapsed overview cannot request chart data');
    await button('查看组织全景图').click(); await waitChart();
    let text = await svgText(); assertPure(text); assert.match(text,/研发一级部门/); assert.match(text,/一级部门/); assert.match(text,/核定编制 10 人/); assert.match(text,/在岗 7 人/); assert.doesNotMatch(text,/在岗 8 人/,'suspended staff must not be relabelled as on post'); assert.match(text,/核定编制 —/); assert.match(text,/核定编制 0 人/);
    assert.ok((await page.locator('body').innerText()).includes('代理负责人数'),'overview metric cards remain available outside the pure chart');
    const initial = requests.find(item => item.endpoint === '/organization/chart'); assert.equal(initial.query.capacityMode,'ORG_APPROVED_SUBTREE'); assert.match(initial.query.asOf,/T.*Z$/); assert.equal(initial.query.asOf,snapshot.asOf,'snapshot and chart must use one query instant');
    const search = page.getByLabel('搜索组织名称、编码或成本中心',{exact:true}); await search.fill('D2');
    await page.waitForFunction(() => !document.querySelector('[data-testid="organization-chart"]')?.textContent.includes('零编制部门'));
    text = await svgText(); for (const name of ['事业群','测试公司','嵌套事业部','研发一级部门','平台二级部门']) assert.ok(text.includes(name),`search must preserve the real ancestor ${name}`);
    assert.doesNotMatch(text,/核定编制 10 人/,'search ancestors are context only'); assert.match(text,/核定编制 6 人/); assertPure(text);
    await search.fill('PLATFORM-CC'); await waitChart(); assert.match(await svgText(),/平台二级部门/); assert.doesNotMatch(await svgText(),/PLATFORM-CC/);
    await search.fill(''); await waitChart();
    const departmentName = chart.locator('text').filter({hasText:'研发一级部门'}).first(); await departmentName.click(); await page.waitForFunction(() => !document.querySelector('[data-testid="organization-chart"]')?.textContent.includes('平台二级部门')); assert.match(await svgText(),/核定编制 10 人/); await chart.locator('text').filter({hasText:'研发一级部门'}).first().click(); await waitChart();
    await choose('编制口径','岗位汇总'); await page.waitForFunction(() => document.querySelector('[data-testid="organization-chart"]')?.textContent.includes('核定编制 12 人')); assert.doesNotMatch(await svgText(),/核定编制 10 人/);
    await choose('编制口径','组织核定'); await page.waitForFunction(() => document.querySelector('[data-testid="organization-chart"]')?.textContent.includes('核定编制 10 人'));
    await choose('展开到','一级部门'); await page.waitForFunction(() => !document.querySelector('[data-testid="organization-chart"]')?.textContent.includes('平台二级部门'));
    text = await svgText(); assert.match(text,/研发一级部门/,'department level is semantic, even at structural depth 4'); assert.match(text,/核定编制 10 人/,'fold depth cannot recompute parent capacity');
    await choose('展开到','全部');
    await choose('范围类型','部门'); await page.locator('.ant-select[aria-label="查看范围"]').click(); await page.getByText('平台二级部门 · 二级部门',{exact:true}).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="organization-chart"]')?.textContent.includes('平台二级部门'));
    text = await svgText(); assert.match(text,/二级部门/,'selecting D2 cannot rename it to D1'); assert.match(text,/核定编制 6 人/);
    assert.ok(requests.some(item => item.endpoint === '/organization/chart' && item.query.rootId === 'd2' && item.query.asOf === initial.query.asOf),'scoping must query the API at the same instant');
    await choose('展开到','一级部门'); await waitChart(); text = await svgText(); assert.match(text,/平台二级部门/); assert.match(text,/二级部门/); assert.doesNotMatch(text,/基础三级部门/,'selected D2 survives the D1 limit but its descendants do not'); assert.doesNotMatch(text,/核定编制 10 人/,'context ancestors must have null metrics'); assert.match(text,/核定编制 6 人/); await choose('展开到','全部'); await waitChart();
    await choose('范围类型','BU'); await page.locator('.ant-select[aria-label="查看范围"]').click(); await page.getByText('嵌套事业部 · BU',{exact:true}).click(); await waitChart(); assert.match(await svgText(),/嵌套事业部/);
    await choose('范围类型','公司'); await page.locator('.ant-select[aria-label="查看范围"]').click();
    assert.ok(await page.getByText('事业群 · BU',{exact:true}).count(),'company picker retains actual BU parent path'); await page.getByText('测试公司 · 公司',{exact:true}).click(); await waitChart();
    await page.getByText('横向',{exact:true}).click(); await button('放大组织图').click(); await page.getByText('110%',{exact:true}).waitFor(); await button('重置缩放').click(); await page.getByText('100%',{exact:true}).waitFor();
    await button(/^全\s*屏$/).click(); await page.waitForFunction(() => Boolean(document.fullscreenElement)); await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.fullscreenElement); assertPure(await svgText());
    const download = async format => { const waiting = page.waitForEvent('download'); await button(`导出 ${format}`).click(); const file = await waiting; const target = path.join('/tmp',`org-chart-regression.${format.toLowerCase()}`); await file.saveAs(target); return target; };
    const exported = await fs.readFile(await download('SVG'),'utf8'); assert.match(exported,/<svg/); assert.match(exported,/测试公司/); assert.match(exported,/核定编制/); assertPure(exported);
    const beforePng = await page.evaluate(() => window.__chartSvgBlobs.length); const png = await fs.readFile(await download('PNG')); assert.equal(png.subarray(1,4).toString(),'PNG'); assert.ok(png.readUInt32BE(16) >= 800); assert.ok(png.readUInt32BE(20) >= 500); assert.ok(png.length > 1000);
    const rasterSource = await page.evaluate(index => window.__chartSvgBlobs.slice(index),beforePng); assert.ok(rasterSource.length,'PNG must rasterize an actual SVG source'); for (const source of rasterSource) { assertPure(source); assert.match(source,/核定编制/); assert.match(source,/在岗/); }
    // Start the delayed request through an explicit scope change; keep the
    // full hierarchy picker available so a second selection can supersede it.
    await choose('范围类型','部门'); await page.locator('.ant-select[aria-label="查看范围"]').click(); await page.getByText('平台二级部门 · 二级部门',{exact:true}).click(); await waitChart();
    delayOld = true; await choose('范围类型','公司'); await page.locator('.ant-select[aria-label="查看范围"]').click();
    await Promise.all([page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/organization/chart') && new URL(request.url()).searchParams.get('rootId') === 'company'), page.getByText('测试公司 · 公司',{exact:true}).click()]);
    await choose('范围类型','部门'); await page.locator('.ant-select[aria-label="查看范围"]').click(); await page.getByText('平台二级部门 · 二级部门',{exact:true}).click(); await waitChart(); await page.waitForTimeout(750); assert.doesNotMatch(await svgText(),/迟到旧公司/);
    const heavyBeforeErrors = requests.filter(item => ['/organization/snapshot','/org-units','/positions'].includes(item.endpoint)).length; failure = 'capacityMode 参数无效'; await choose('编制口径','岗位汇总'); await page.getByText('capacityMode 参数无效',{exact:false}).waitFor(); assert.equal(await chart.count(),0,'server validation failure must not fall back to the heavy snapshot graph');
    failure = 'rootId 不存在'; await choose('编制口径','组织核定'); await page.getByText('rootId 不存在',{exact:false}).waitFor(); assert.equal(requests.filter(item => ['/organization/snapshot','/org-units','/positions'].includes(item.endpoint)).length,heavyBeforeErrors,'chart failures cannot trigger a snapshot/positions fallback'); failure = ''; await choose('编制口径','岗位汇总'); await waitChart();
    await choose('编制口径','组织核定'); await waitChart(); await page.locator('.ant-tree-select .ant-select-clear').click({force:true}); await waitChart(); await choose('范围类型','全部类型');
    await page.screenshot({path:path.resolve(__dirname,'../../../docs/screenshots/org-chart-planning.png'),fullPage:true});
    await button('退出登录').click(); denied = true; const chartCount = requests.filter(item => item.endpoint === '/organization/chart').length; await login(); await page.getByText('暂无此页面权限',{exact:true}).waitFor(); await page.waitForLoadState('networkidle'); assert.equal(requests.filter(item => item.endpoint === '/organization/chart').length,chartCount); assert.equal(await chart.count(),0);
    assert.deepEqual(errors,[]); console.log('PASS: ORG chart planning browser regression: lazy API, consistent instant, semantic depth, scope paths, immutable aggregates, missing/zero capacity, global modes, pure SVG/PNG, search context, zoom/fullscreen, stale responses, errors and permission gating.');
  } catch (error) { await page.screenshot({path:'/tmp/org-chart-regression-failure.png',fullPage:true}); console.error((await page.locator('body').innerText()).slice(-10000)); throw error; }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
