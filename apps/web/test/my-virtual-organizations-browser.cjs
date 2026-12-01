/* All API calls are intercepted. No real tenant data is created or changed. */
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin=process.env.ORGANIZATION_UI_URL||'http://127.0.0.1:3021';
const view={evaluatedAt:'2026-11-01T00:00:00Z',catalogMetadataScope:'CURRENT_CATALOG',linked:true,items:[{id:'m1',memberRole:'技术顾问',validFrom:'2026-01-01T00:00:00Z',validTo:null,organization:{id:'p1',code:'PROJECT-1',name:'平台升级项目',type:'PROJECT'}},{id:'m2',memberRole:'委员',validFrom:'2026-01-01T00:00:00Z',validTo:'2027-01-01T00:00:00Z',organization:{id:'p2',code:'COMMITTEE-1',name:'技术委员会',type:'COMMITTEE'}}]};
async function main(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[],writes=[],reads=[];let mode='normal';
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/api/**',async route=>{const req=route.request(),url=new URL(req.url()),path=url.pathname.replace('/api/v1','');let body,status=200;reads.push(path);if(req.method()!=='GET'&&path!=='/auth/login')writes.push(path);
 if(path==='/auth/login')body={accessToken:'mock-self-project-token'};
 else if(path==='/me')body={user:{id:'u1',displayName:'项目测试员',employeeId:'e1',orgUnitId:null,roleCodes:['HR']},permissionCodes:['rbac.roles.read'],dataScopes:['TENANT'],grants:[{roleCode:'HR',source:'DIRECT',sourceId:'r',dataScope:'TENANT',orgUnitIds:[],permissionCodes:['rbac.roles.read']}]};
 else if(path==='/roles'||path==='/permissions')body=[];
 else if(path==='/me/virtual-organizations'){if(mode==='error'){status=503;body={message:'项目读取暂时失败'};}else body=mode==='unlinked'?{...view,linked:false,items:[]}:mode==='empty'?{...view,items:[]}:view;}
 else {status=404;body={message:'Unexpected isolated request'};}
 await route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 });
 try{
 await page.goto(`${origin}/roles`);await page.getByLabel('工号 / 账号').fill('isolated-self-project');await page.getByLabel('密码',{exact:true}).fill('isolated-self-project-password');await page.getByRole('button',{name:'登录',exact:true}).click();
 for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});await page.waitForTimeout(400);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Header overflow at ${width}px`);}
 await page.getByRole('button',{name:'我的项目',exact:true}).click();const dialog=page.getByRole('dialog',{name:'我的项目',exact:true});
 await dialog.getByRole('heading',{name:'平台升级项目',exact:true}).waitFor();await dialog.getByRole('heading',{name:'技术委员会',exact:true}).waitFor();
 await dialog.getByText('成员角色：技术顾问',{exact:true}).waitFor();await dialog.getByText(/不占用 HC/).waitFor();assert.ok(reads.includes('/me/virtual-organizations'));
 mode='error';await dialog.getByRole('button',{name:'刷新我的项目',exact:true}).click();await dialog.getByRole('alert').filter({hasText:'项目读取暂时失败'}).waitFor();assert.equal(await dialog.getByRole('heading',{name:'平台升级项目',exact:true}).count(),0);
 mode='unlinked';await dialog.getByRole('button',{name:'刷新我的项目',exact:true}).click();await dialog.getByText('账号尚未绑定员工档案，暂无法查询成员关系。',{exact:true}).waitFor();
 mode='empty';await dialog.getByRole('button',{name:'刷新我的项目',exact:true}).click();await dialog.getByText('暂无有效的项目或虚拟组织关系。',{exact:true}).waitFor();
 mode='normal';await page.setViewportSize({width:390,height:844});await dialog.getByRole('button',{name:'刷新我的项目',exact:true}).click();await dialog.getByRole('heading',{name:'平台升级项目',exact:true}).waitFor();
 const overflow=await dialog.evaluate(el=>el.scrollWidth>el.clientWidth+2);assert.equal(overflow,false);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
 await page.screenshot({path:'/tmp/my-virtual-organizations-browser.png',fullPage:true});console.log('MILESTONE: 本人项目抽屉、失败重试、未绑定空态及窄屏只读交互 PASS');
 }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
