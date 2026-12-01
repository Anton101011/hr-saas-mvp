const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORG_PLANNING_UI_URL || process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3000';
const grade = {id:'grade-p4',code:'P4',name:'高级工程师',rank:4,active:true};
const metrics = {approvedHc:2,onPostCount:4,occupiedHc:5,reservedHc:2,pendingHc:1,overHc:3,budgetOverHc:6};
const positions = [{id:'position-p4',orgUnitId:'dept',code:'ENG-P4',title:'平台开发工程师',gradeId:grade.id,gradeCode:grade.code,gradeName:grade.name,gradeRank:grade.rank,...metrics}];
const nodes = [
  {id:'company',parentId:null,name:'规划测试公司',orgType:'COMPANY',hierarchyLabel:'公司',treeDepth:1,departmentDepth:null,departmentBandDepth:null,hasChildren:true},
  {id:'dept',parentId:'company',name:'平台规划部门',orgType:'DEPARTMENT',hierarchyLabel:'一级部门',treeDepth:2,departmentDepth:1,departmentBandDepth:1,hasChildren:true},
  {id:'child',parentId:'dept',name:'服务规划组',orgType:'DEPARTMENT',hierarchyLabel:'二级部门',treeDepth:3,departmentDepth:2,departmentBandDepth:2,hasChildren:false},
  {id:'missing',parentId:'company',name:'未配编制部门',orgType:'DEPARTMENT',hierarchyLabel:'一级部门',treeDepth:2,departmentDepth:1,departmentBandDepth:1,hasChildren:false,approvedHc:null},
  {id:'zero',parentId:'company',name:'零编制部门',orgType:'DEPARTMENT',hierarchyLabel:'一级部门',treeDepth:2,departmentDepth:1,departmentBandDepth:1,hasChildren:false,approvedHc:0},
].map(node => ({...metrics,code:node.id.toUpperCase(),contextOnly:false,costCenterCode:null,costCenterName:null,gradeSummary:[{gradeId:grade.id,code:grade.code,name:grade.name,rank:grade.rank,positionCount:1}],ungradedPositionCount:0,...node})).map(node => ({...node,overHc:node.approvedHc === null ? null : node.overHc,budgetOverHc:node.approvedHc === null ? null : node.budgetOverHc,metrics:{...metrics,approvedHc:node.approvedHc,overHc:node.approvedHc === null ? null : node.overHc,budgetOverHc:node.approvedHc === null ? null : node.budgetOverHc}}));
const snapshot = {asOf:'2026-10-28T00:00:00.000Z',historyStartsAt:'2020-01-01T00:00:00.000Z',migrationIssues:[],positions,units:nodes.map(node => ({...node,type:node.orgType,active:true,level:node.treeDepth,directCount:0,subtreeCount:0,activeCount:4,suspendedCount:1,pendingExitCount:0,leadership:[],capacity:{direct:null,subtree:null},costCenterId:null,costCenter:null}))};
function chartResponse(url) {
  const rootId = url.searchParams.get('rootId');
  const included = new Set(rootId ? [rootId] : nodes.map(node => node.id));
  for (const node of nodes) if (included.has(node.parentId)) included.add(node.id);
  const ancestors = new Set(); let parentId = nodes.find(node => node.id === rootId)?.parentId;
  while (parentId) { ancestors.add(parentId); parentId = nodes.find(node => node.id === parentId)?.parentId; }
  const depth = Number(url.searchParams.get('maxDepartmentDepth') || Infinity);
  return {asOf:url.searchParams.get('asOf'),historyStartsAt:snapshot.historyStartsAt,capacityMode:url.searchParams.get('capacityMode'),scopeRootId:rootId,warnings:[],summary:metrics,positions:positions.filter(position => included.has(position.orgUnitId)),nodes:nodes.filter(node => ancestors.has(node.id) || included.has(node.id) && (!node.departmentBandDepth || node.departmentBandDepth <= depth || node.id === rootId)).map(node => ancestors.has(node.id) ? {...node,contextOnly:true,approvedHc:null,onPostCount:null,occupiedHc:null,metrics:null,gradeSummary:[],ungradedPositionCount:0} : node)};
}
(async () => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const context = await browser.newContext({viewport:{width:1600,height:1150}});
  const page = await context.newPage(), requests = [], errors = [];
  page.on('pageerror',error => errors.push(error.message));
  await context.route('**/api/v1/**',async route => {
    const request = route.request(), url = new URL(request.url()), endpoint = url.pathname.replace('/api/v1','');
    requests.push({endpoint,query:Object.fromEntries(url.searchParams),method:request.method(),body:request.postDataJSON()});
    let data = [];
    if (endpoint === '/auth/login') data = {accessToken:'isolated-planning-test'};
    else if (endpoint === '/me') { const permissionCodes = ['organization.read','organization.create','organization.update','hc.read']; data = {user:{id:'planner',displayName:'规划测试员'},permissionCodes,grants:[{dataScope:'TENANT',permissionCodes,orgUnitIds:[]}]}; }
    else if (endpoint === '/organization/snapshot') data = snapshot;
    else if (endpoint === '/organization/chart') data = chartResponse(url);
    else if (endpoint === '/organization/catalog') data = {families:[],categories:[],sequences:[],grades:[grade,{id:'inactive-grade',code:'OLD',name:'停用职级',rank:1,active:false}],jds:[],virtualOrgs:[],salaryBands:[]};
    else if (endpoint === '/org-units') data = snapshot.units;
    else if (endpoint === '/positions') data = request.method() === 'POST' ? {id:'created-position',...request.postDataJSON()} : positions.map(position => ({...position,approvedFte:2,allowMultipleHolders:true,active:true}));
    else if (endpoint === '/hc-requests' || endpoint === '/workflows/tasks') data = {items:[]};
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
  });
  const button = name => page.getByRole('button',{name,exact:true});
  const chart = page.getByRole('img',{name:/组织全景树/});
  const chartText = async () => await chart.locator('svg').textContent() || '';
  const nameText = name => chart.locator('svg text').filter({hasText:name}).first();
  const waitChart = async () => { await page.waitForLoadState('networkidle'); await nameText('规划测试公司').waitFor(); };
  const choose = async (label,text) => { await page.locator(`.ant-select[aria-label="${label}"]`).click(); await page.locator('.ant-select-dropdown:visible').getByText(text,{exact:true}).click(); };
  const dimensions = async name => nameText(name).evaluate(element => {const box = element.getBoundingClientRect(); return {width:box.width,height:box.height};});
  const setZoom = async target => {
    await button('重置缩放').click();
    for (let value = 100; value !== target; value += target < 100 ? -10 : 10) await button(target < 100 ? '缩小组织图' : '放大组织图').click();
    await page.getByText(`${target}%`,{exact:true}).waitFor();
  };
  try {
    await page.goto(`${origin}/org/overview`); await page.waitForLoadState('networkidle');
    await page.getByLabel('工号 / 账号').fill('planning'); await page.getByLabel('密码',{exact:true}).fill('planning-password'); await button('登录').click(); await button('退出登录').waitFor();
    await button('查看组织全景图').click(); await waitChart();
    // Check rendered text geometry, since a percentage change alone misses ECharts' fixed-size labels.
    for (const direction of ['纵向','横向']) {
      await page.getByText(direction,{exact:true}).click(); await setZoom(100);
      const baseline = await dimensions('规划测试公司');
      for (const percent of [30,50,100,200]) {
        await setZoom(percent);
        const actual = await dimensions('规划测试公司');
        for (const dimension of ['width','height']) assert.ok(Math.abs(actual[dimension] / baseline[dimension] - percent / 100) < .06,`${direction} text ${dimension} must scale to ${percent}%, got ${actual[dimension] / baseline[dimension]}`);
      }
      await setZoom(100);
      // A real wheel event must scale labels by the same amount reported by the toolbar.
      await nameText('平台规划部门').hover(); await page.mouse.wheel(0,-180);
      await page.waitForFunction(() => [...document.querySelectorAll('[aria-live="polite"]')].some(element => /^\d+%$/.test(element.textContent || '') && element.textContent !== '100%'));
      const percent = await page.locator('[aria-live="polite"]').filter({hasText:/^\d+%$/}).innerText();
      const actual = await dimensions('规划测试公司'); assert.ok(Math.abs(actual.width / baseline.width - Number.parseInt(percent) / 100) < .06,'native wheel text scale must agree with toolbar');
      await setZoom(100);
      const labelBoxes = await Promise.all(nodes.map(async node => ({name:node.name,box:await nameText(node.name).boundingBox()})));
      for (let first = 0; first < labelBoxes.length; first++) for (let second = first + 1; second < labelBoxes.length; second++) {
        const a = labelBoxes[first].box, b = labelBoxes[second].box;
        assert.ok(a && b && !(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height),`${direction}: organization names must not overlap (${labelBoxes[first].name}, ${labelBoxes[second].name})`);
      }
      await page.screenshot({path:`/tmp/org-planning-${direction === '纵向' ? 'vertical' : 'horizontal'}.png`,fullPage:true});
    }
    let text = await chartText();
    assert.match(text,/职级/); assert.match(text,/P4/); assert.match(text,/超编\s*(?:HC\s*)?3/); assert.match(text,/预算超额\s*(?:HC\s*)?6/); assert.match(text,/核定编制 —/); assert.match(text,/核定编制 0 人/);
    await nameText('平台规划部门').click(); await page.waitForFunction(() => !document.querySelector('[data-testid="organization-chart"]')?.textContent.includes('服务规划组'));
    await nameText('平台规划部门').click(); await nameText('服务规划组').waitFor();
    await button('查看职位与预算').click();
    const drawer = page.getByRole('dialog').filter({hasText:'职位与预算明细'}); await drawer.waitFor();
    for (const heading of ['职级','核定HC','占编HC','预留HC','审批中HC','超编HC','预算超额HC']) assert.ok((await drawer.getByRole('columnheader').allTextContents()).some(value => value.replace(/\s/g,'') === heading),`detail must show ${heading}`);
    const row = drawer.getByRole('row').filter({hasText:'平台开发工程师'}); await row.waitFor();
    assert.match(await row.innerText(),/P4/);
    for (const number of [2,5,1,3,6]) assert.ok((await row.getByRole('cell').allTextContents()).some(value => value.trim() === String(number)),`position detail must contain metric ${number}`);
    await drawer.getByRole('button',{name:/close|关闭/i}).click();
    await choose('范围类型','部门'); await page.locator('.ant-select[aria-label="查看范围"]').click(); await page.getByText('零编制部门 · 一级部门',{exact:true}).click(); await waitChart();
    await button('查看职位与预算').click(); await drawer.waitFor(); assert.equal(await drawer.getByRole('row').filter({hasText:'平台开发工程师'}).count(),0,'details must follow selected scope'); await drawer.getByRole('button',{name:/close|关闭/i}).click();
    assert.ok(requests.some(request => request.endpoint === '/organization/chart' && request.query.rootId === 'zero' && request.query.asOf === snapshot.asOf),'scope must retain snapshot instant');
    await page.getByRole('navigation',{name:'工作空间导航'}).getByRole('menuitem',{name:'岗位与编制',exact:true}).click(); await page.waitForURL('**/org/positions'); await page.waitForLoadState('networkidle');
    const selector = page.getByLabel('职位职级',{exact:true}); await selector.waitFor();
    await page.waitForFunction(() => document.querySelector('select[aria-label="职位职级"]')?.querySelector('option[value="grade-p4"]'));
    assert.deepEqual(await selector.locator('option').allTextContents(),['不关联','P4 · 高级工程师']);
    const form = page.locator('form').filter({has:selector});
    await page.getByLabel('职位所属组织',{exact:true}).selectOption('dept'); await selector.selectOption(grade.id);
    await form.getByLabel('职位编码',{exact:true}).fill('TEST-P4'); await form.getByLabel('职位名称',{exact:true}).fill('测试职级职位');
    await Promise.all([page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/positions')),button('新增职位').click()]);
    const created = requests.find(request => request.endpoint === '/positions' && request.method === 'POST'); assert.equal(created.body.gradeId,grade.id); assert.equal(created.body.orgUnitId,'dept');
    assert.deepEqual(errors,[]);
    await page.screenshot({path:'/tmp/org-planning-regression.png',fullPage:true});
    console.log('PASS: planning chart label scaling at 30/50/100/200%, both directions, native wheel, grade and HC summaries, scoped budget detail, collapse and position grade creation.');
  } catch (error) { await page.screenshot({path:'/tmp/org-planning-regression-failure.png',fullPage:true}); console.error((await page.locator('body').innerText()).slice(-7000)); throw error; }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
