const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const root=path.resolve(__dirname,'../../..');
(async()=>{
 const account=JSON.parse(fs.readFileSync(path.join(root,'.local/demo-accounts.json'),'utf8')).accounts.admin;
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE_PATH?{executablePath:process.env.CHROME_EXECUTABLE_PATH}:{})});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];let reads=0;page.on('request',r=>{if(new URL(r.url()).pathname.endsWith('/organization/snapshot'))reads++;});page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto((process.env.ORGANIZATION_UI_URL||'http://127.0.0.1:3000')+'/org/departments');
  await page.getByLabel('工号 / 账号',{exact:true}).fill(account.email);await page.getByLabel('密码',{exact:true}).fill(account.password);
  const auth=page.waitForResponse(r=>r.url().endsWith('/auth/login')),remote=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/organization/snapshot'));
  await page.getByRole('button',{name:'登录',exact:true}).click();assert.equal((await auth).status(),200);
  const response=await remote;assert.equal(response.status(),200);const snapshot=await response.json();assert.ok(snapshot.historyStartsAt);assert.ok(Array.isArray(snapshot.units));
  await page.getByRole('heading',{name:'部门管理',exact:true}).waitFor();
  if(snapshot.units.length)await page.locator('table tbody').getByText(snapshot.units[0].name,{exact:true}).first().waitFor();
  const navigation=page.getByRole('navigation',{name:'工作空间导航'});
  const overviewRead=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/organization/snapshot'));
  await navigation.getByRole('menuitem',{name:'架构总览',exact:true}).click();await page.waitForURL('**/org/overview');
  const overviewSnapshot=await (await overviewRead).json();
  await page.getByRole('button',{name:'查看组织全景图',exact:true}).waitFor();assert.equal(await page.getByRole('img',{name:'组织全景树，显示组织名称、层级、编制和在岗',exact:true}).count(),0);
  await page.waitForFunction(()=>!document.querySelector('.ant-spin-spinning'));
  await page.screenshot({path:path.join(root,'docs/screenshots/organization-overview-live.png'),fullPage:true});
  const chartRead=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/organization/chart'));
  await page.getByRole('button',{name:'查看组织全景图',exact:true}).click();
  const chartResponse=await chartRead;assert.equal(chartResponse.status(),200);const graph=await chartResponse.json();assert.equal(graph.asOf,overviewSnapshot.asOf);assert.equal(graph.capacityMode,'ORG_APPROVED_SUBTREE');
  if(graph.nodes.length){const chart=page.getByRole('img',{name:'组织全景树，显示组织名称、层级、编制和在岗',exact:true});await chart.locator('svg').waitFor();assert.doesNotMatch(await chart.textContent(),/负责人|直属|下级人数/);await page.screenshot({path:path.join(root,'docs/screenshots/organization-chart-live.png'),fullPage:true});}
  await page.getByRole('button',{name:'收起组织全景图',exact:true}).click();
  await navigation.getByRole('menuitem',{name:'部门管理',exact:true}).click();await page.waitForURL('**/org/departments');
  await page.waitForFunction(()=>!document.querySelector('.ant-spin-spinning'));
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(button=>button.textContent.replace(/\s/g,'')==='新增组织单元'&&!button.disabled));
  await page.screenshot({path:path.join(root,'docs/screenshots/organization-departments-live.png'),fullPage:true});
  const settled=reads;await page.waitForTimeout(1000);assert.equal(reads,settled,'Snapshot requests must settle');
  assert.equal(await page.getByLabel('企业租户',{exact:true}).count(),0);assert.deepEqual(errors,[]);
  console.log('MILESTONE: 新路由真实账号、部门表格、默认收起及真实四字段组织图联通 PASS');
 }finally{await browser.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
