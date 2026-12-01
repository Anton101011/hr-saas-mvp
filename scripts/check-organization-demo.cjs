/* Read-only acceptance for the explicitly installed local demo dataset. */
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'..');
(async()=>{
 const expected=JSON.parse(fs.readFileSync(path.join(root,'.local/organization-demo-summary.json'),'utf8'));
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'.local/organization-demo-manifest.json'),'utf8'));
 const account=JSON.parse(fs.readFileSync(path.join(root,'.local/demo-accounts.json'),'utf8')).accounts.admin;
 const base='http://127.0.0.1:4000/api/v1';let token;
 const api=async(route,body)=>{const response=await fetch(base+route,{method:body?'POST':'GET',headers:{...(token?{Authorization:`Bearer ${token}`}:{ }),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});assert.equal(response.status,200,`Unexpected status for ${route.split('?')[0]}`);return response.json();};
 token=(await api('/auth/login',{account:account.email,password:account.password})).accessToken;assert.ok(token);
 const at=new Date().toISOString(),query=new URLSearchParams({asOf:at});
 const [snapshot,chart,rollup,employees,budgets]=await Promise.all([api('/organization/snapshot?'+query),api('/organization/chart?'+query),api('/organization/chart?'+query+'&capacityMode=POSITION_ROLLUP'),api('/employees?page=1&pageSize=100'),api('/hc-budgets')]);
 assert.equal(snapshot.units.length,expected.organizationCount);assert.equal(snapshot.positions.length,expected.positionCount);assert.equal(chart.nodes.length,expected.organizationCount);
 assert.equal(employees.total,expected.employeeCount);assert.ok(employees.items.some(e=>e.employeeNo.startsWith('D50-')));
 assert.equal(chart.summary.approvedHc,expected.approvedHc);assert.equal(rollup.summary.approvedHc,expected.approvedHc);
 assert.equal(chart.summary.onPostCount,expected.active+expected.pendingExit);assert.equal(chart.summary.occupiedHc,expected.employeeCount);
 for(const node of chart.nodes){assert.equal(node.approvedHc,rollup.nodes.find(n=>n.id===node.id).approvedHc);assert.ok(node.approvedHc>=node.occupiedHc);assert.ok(node.onPostCount>0);}
 const rd=chart.nodes.find(n=>n.id===manifest.rdId);assert.ok(rd.approvedHc>0);assert.equal(chart.nodes.filter(n=>n.parentId===rd.id).length,8);
 const scoped=await api('/organization/chart?'+query+'&rootId='+rd.id);assert.equal(scoped.nodes.filter(n=>n.departmentDepth===3&&!n.contextOnly).length,12);assert.equal(scoped.summary.approvedHc,rd.approvedHc);
 const allBudgets=Array.isArray(budgets)?budgets:budgets.items;for(const id of manifest.positionIds)assert.ok(allBudgets.some(b=>b.positionId===id));
 console.log('MILESTONE: 真实API组织图、职位、人员与HC预算关联一致 PASS');
 const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 try{
  const page=await browser.newPage({viewport:{width:1600,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:3000/org/overview');await page.waitForLoadState('networkidle');
  await page.getByLabel('工号 / 账号',{exact:true}).fill(account.email);await page.getByLabel('密码',{exact:true}).fill(account.password);await page.getByRole('button',{name:'登录',exact:true}).click();
  await page.getByRole('button',{name:'查看组织全景图',exact:true}).waitFor();await page.getByRole('button',{name:'查看组织全景图',exact:true}).click();
  const diagram=page.locator('[data-testid="organization-chart"]');await diagram.locator('svg').waitFor();
  assert.match(await diagram.textContent(),/iOS研发部/);assert.match(await diagram.textContent(),/星河智能制造有限公司/);assert.match(await diagram.textContent(),/核定编制 \d+ 人/);
  await page.screenshot({path:path.join(root,'docs/screenshots/organization-demo-all.png'),fullPage:true});
  await page.locator('.ant-select[aria-label="查看范围"]').click();await page.getByRole('combobox',{name:'查看范围',exact:true}).fill('LOCAL-RD');
  const scopedRead=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/organization/chart')&&new URL(r.url()).searchParams.get('rootId')===manifest.rdId);
  await page.locator('.ant-select-tree-node-content-wrapper:visible').filter({hasText:'产品研发部 · 一级部门'}).first().click();
  assert.equal((await scopedRead).status(),200);
  await diagram.locator('svg').waitFor();await page.waitForFunction(()=>document.querySelector('[data-testid="organization-chart"]')?.textContent.includes('iOS研发部'));
  assert.doesNotMatch(await diagram.textContent(),/星河云服务有限公司/);
  await page.screenshot({path:path.join(root,'docs/screenshots/organization-demo-rd.png'),fullPage:true});
  assert.deepEqual(errors,[]);console.log('MILESTONE: 3000页面真实演示组织与研发下级图谱展示 PASS');
 }finally{await browser.close();}
 console.log(JSON.stringify(expected));
})().catch(error=>{console.error('Demo data acceptance failed:',error.message);process.exitCode=1;});
