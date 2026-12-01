/* All business APIs are intercepted; no real candidate, Offer, employee or account is read or changed. */
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin=process.env.ORGANIZATION_UI_URL||'http://127.0.0.1:3021';
const hc={id:'hc',requestNo:'HC-招聘',requestedCount:5,neededBy:'2026-12-01',orgUnit:{id:'org',name:'示例公司'},position:{id:'position',title:'运营专员'}};
const candidates=Array.from({length:22},(_,i)=>({id:`candidate-${i}`,hcRequestId:'hc',fullName:i===0?'<img src=x>候选人甲':`候选人${i}`,email:i===0?'alpha@example.test':null,phone:null,status:'NEW',version:i===0?7:1}));
const offers=[{id:'existing-sent',candidateId:'sent-person',hcRequestId:'hc',plannedHireDate:'2026-12-01',employmentType:'FULL_TIME',workLocation:'办公室',workloadFte:1,status:'SENT',employeeId:null,sentAt:'2026-11-01T00:00:00Z',acceptedAt:null,version:3,candidate:{id:'sent-person',fullName:'已有已发送人员'}}];
let actor='full',rejectCreate=true,rejectEdit=true,rejectOfferCreate=true,rejectSend=true,rejectCancel=true;
const reads=[],writes=[];
async function main(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];await page.addInitScript(()=>localStorage.setItem('northstar.uiLocale','zh-CN'));page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/api/**',async route=>{
  const request=route.request(),url=new URL(request.url()),path=url.pathname.replace('/api/v1',''),method=request.method(),body=method==='GET'?null:request.postDataJSON();let status=200,data=[];
  if(method==='GET')reads.push({actor,path,query:Object.fromEntries(url.searchParams)});else if(path!=='/auth/login')writes.push({actor,path,method,body});
  const pageOf=items=>{const n=Number(url.searchParams.get('page')||1),size=Number(url.searchParams.get('pageSize')||20);return {items:items.slice((n-1)*size,n*size),page:n,pageSize:size,total:items.length};};
  if(path==='/auth/login'){actor=body.account;data={accessToken:'isolated-recruiting',passwordChangeRequired:false};}
  else if(path==='/me'){
   const grant=(dataScope,permissionCodes)=>({roleCode:dataScope,source:'DIRECT',sourceId:dataScope,dataScope,orgUnitIds:dataScope==='TENANT'?[]:['org'],permissionCodes});
   const all=['recruiting.read','recruiting.create','recruiting.update','recruiting.offer'];
   const grants=actor==='read-narrow-write'?[grant('TENANT',['recruiting.read']),grant('ORG_SUBTREE',all.slice(1))]:actor==='create-only'?[grant('TENANT',['recruiting.create'])]:actor==='narrow-only'?[grant('ORG_SUBTREE',all)]:[grant('TENANT',all)];
   data={user:{id:actor,displayName:actor,employeeId:null,orgUnitId:null,roleCodes:['RECRUITING']},permissionCodes:[...new Set(grants.flatMap(g=>g.permissionCodes))],dataScopes:grants.map(g=>g.dataScope),grants};
  }else if(path==='/notifications')data={items:[],page:1,pageSize:20,total:0,unreadCount:0};
  else if(path==='/recruiting/hc-options'&&method==='GET'){assert.ok(['full','read-narrow-write'].includes(actor));data=pageOf([hc]);}
  else if(path==='/recruiting/candidates'&&method==='GET'){const search=url.searchParams.get('search'),filter=url.searchParams.get('status');data=pageOf(candidates.filter(c=>(!search||c.fullName.includes(search))&&(!filter||c.status===filter)));}
  else if(path==='/recruiting/offers'&&method==='GET'){const filter=url.searchParams.get('status');data=pageOf(offers.filter(o=>!filter||o.status===filter));}
  else if(path==='/recruiting/candidates'&&method==='POST'){
   assert.equal(actor,'full');assert.equal(body.hcRequestId,'hc');
   if(rejectCreate){rejectCreate=false;status=503;data={message:'候选人保存暂时失败，请保留输入重试'};}
   else{data={id:'created-candidate',hcRequestId:body.hcRequestId,fullName:body.fullName,email:body.email??null,phone:body.phone??null,status:'NEW',version:1};candidates.unshift(data);status=201;}
  }else if(/^\/recruiting\/candidates\/[^/]+$/.test(path)&&method==='PATCH'){
   assert.equal(actor,'full');const entry=candidates.find(c=>c.id===path.split('/')[3]);assert.equal(body.expectedVersion,entry.version);
   if(rejectEdit){rejectEdit=false;entry.version++;status=409;data={message:'候选人版本已变化，请刷新后重新打开编辑'};}
   else{Object.assign(entry,Object.fromEntries(Object.entries(body).filter(([key])=>key!=='expectedVersion')));entry.version++;data=entry;}
  }else if(path==='/recruiting/offers'&&method==='POST'){
   assert.equal(actor,'full');assert.equal(body.hcRequestId,'hc');
   if(rejectOfferCreate){rejectOfferCreate=false;status=503;data={message:'Offer保存暂时失败，请保留输入重试'};}
   else{const candidate=candidates.find(c=>c.id===body.candidateId);candidate.status='OFFERED';candidate.version++;data={...body,id:'new-offer',candidate:{id:candidate.id,fullName:candidate.fullName},employeeId:null,status:'DRAFT',sentAt:null,acceptedAt:null,version:1};offers.unshift(data);status=201;}
  }else if(/^\/recruiting\/offers\/[^/]+\/status$/.test(path)&&method==='POST'){
   assert.equal(actor,'full');const entry=offers.find(o=>o.id===path.split('/')[3]);assert.equal(body.expectedVersion,entry.version);
   if(body.status==='SENT'&&rejectSend){rejectSend=false;entry.version++;status=409;data={message:'Offer版本已变化，请刷新后重试'};}
   else if(body.status==='CANCELLED'&&entry.status==='ACCEPTED'&&rejectCancel){rejectCancel=false;assert.ok(body.reason.trim());status=409;data={message:'取消暂未完成，请确认待入职状态后重试'};}
   else{entry.status=body.status;entry.version++;if(body.status==='SENT')entry.sentAt=new Date().toISOString();if(body.status==='ACCEPTED'){entry.acceptedAt=new Date().toISOString();entry.employeeId='employee';}data=entry;}
  }else{status=404;data={message:`Unexpected intercepted ${method} ${path}`};}
  await route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
 });
 const button=(scope,name)=>scope.getByRole('button',{name:/^[\u4e00-\u9fa5]{2}$/.test(name)?new RegExp(`^${[...name].join('\\s*')}$`):name,exact:true});
 const login=async account=>{await page.getByLabel('工号 / 账号',{exact:true}).fill(account);await page.getByLabel('密码',{exact:true}).fill('isolated-password');await button(page,'登录').click();await button(page,'退出登录').waitFor();};
 const switchActor=async account=>{await button(page,'退出登录').click();await login(account);};
 const card=(scope,heading)=>scope.locator('article').filter({has:page.getByRole('heading',{name:heading,exact:true})});
 try{
  await page.goto(`${origin}/recruiting`);await login('full');
  const panel=page.getByRole('region',{name:'招聘管理',exact:true}),candidateRegion=page.getByRole('region',{name:'候选人列表',exact:true}),offerRegion=page.getByRole('region',{name:'Offer列表',exact:true});
  await candidateRegion.getByRole('heading',{name:'<img src=x>候选人甲',exact:true}).waitFor();assert.equal(await candidateRegion.locator('img').count(),0);
  assert.equal(reads.some(r=>r.path==='/hc-requests'),false);
  await button(panel.getByRole('navigation',{name:'候选人分页'}),'下一页').click();await candidateRegion.getByRole('heading',{name:'候选人20',exact:true}).waitFor();
  await button(panel.getByRole('navigation',{name:'候选人分页'}),'上一页').click();await candidateRegion.getByRole('heading',{name:'<img src=x>候选人甲',exact:true}).waitFor();
  await panel.getByLabel('已批准HC申请',{exact:true}).selectOption('hc');
  await panel.locator('summary').filter({hasText:'新增候选人'}).click();const create=panel.getByRole('form',{name:'新增候选人',exact:true});
  await create.getByLabel('候选人姓名',{exact:true}).fill(' 新增候选人 ');await create.getByLabel('候选人邮箱',{exact:true}).fill('new@example.test');
  await button(create,'保存候选人').click();await panel.getByText('候选人保存暂时失败，请保留输入重试',{exact:true}).waitFor();assert.equal(await create.getByLabel('候选人姓名',{exact:true}).inputValue(),' 新增候选人 ');
  await button(create,'保存候选人').click();await candidateRegion.getByRole('heading',{name:'新增候选人',exact:true}).waitFor();assert.equal(await create.getByLabel('候选人姓名',{exact:true}).inputValue(),'');
  await button(card(candidateRegion,'<img src=x>候选人甲'),'编辑候选人').click();let edit=panel.getByRole('form',{name:'编辑候选人',exact:true});await edit.getByLabel('编辑姓名',{exact:true}).fill('更新候选人');
  await button(edit,'保存候选人修改').click();await panel.getByText('候选人版本已变化，请刷新后重新打开编辑',{exact:true}).waitFor();assert.equal(await edit.getByLabel('编辑姓名',{exact:true}).inputValue(),'更新候选人');
  await button(edit,'取消编辑').click();await button(panel,'刷新招聘').click();await card(candidateRegion,'<img src=x>候选人甲').getByText(/版本8/).waitFor();
  await button(card(candidateRegion,'<img src=x>候选人甲'),'编辑候选人').click();edit=panel.getByRole('form',{name:'编辑候选人',exact:true});await edit.getByLabel('编辑姓名',{exact:true}).fill('更新候选人');await edit.getByLabel('筛选操作',{exact:true}).selectOption('SCREENING');await button(edit,'保存候选人修改').click();await candidateRegion.getByRole('heading',{name:'更新候选人',exact:true}).waitFor();
  assert.deepEqual(writes.filter(w=>w.method==='PATCH').map(w=>w.body.expectedVersion),[7,8]);
  await panel.locator('summary').filter({hasText:'创建Offer'}).click();const offerCreate=panel.getByRole('form',{name:'创建Offer',exact:true});
  await offerCreate.getByLabel('Offer候选人',{exact:true}).selectOption('candidate-0');await offerCreate.getByLabel('工作地点',{exact:true}).fill(' 测试办公室 ');
  await button(offerCreate,'保存Offer草稿').click();await panel.getByText('Offer保存暂时失败，请保留输入重试',{exact:true}).waitFor();assert.equal(await offerCreate.getByLabel('工作地点',{exact:true}).inputValue(),' 测试办公室 ');
  await button(offerCreate,'保存Offer草稿').click();await offerRegion.getByRole('heading',{name:'更新候选人 · 草稿',exact:true}).waitFor();
  let statusForm=panel.getByRole('form',{name:'Offer状态 new-offer',exact:true});await statusForm.getByLabel('Offer操作',{exact:true}).selectOption('SENT');await button(statusForm,'确认Offer操作').click();await panel.getByText('Offer版本已变化，请刷新后重试',{exact:true}).waitFor();assert.equal(await statusForm.getByLabel('Offer操作',{exact:true}).inputValue(),'SENT');
  await button(panel,'刷新招聘').click();await card(offerRegion,'更新候选人 · 草稿').getByText(/版本2/).waitFor();statusForm=panel.getByRole('form',{name:'Offer状态 new-offer',exact:true});await statusForm.getByLabel('Offer操作',{exact:true}).selectOption('SENT');await button(statusForm,'确认Offer操作').click();await offerRegion.getByRole('heading',{name:'更新候选人 · 已发送',exact:true}).waitFor();
  statusForm=panel.getByRole('form',{name:'Offer状态 new-offer',exact:true});await statusForm.getByLabel('Offer操作',{exact:true}).selectOption('ACCEPTED');await button(statusForm,'确认Offer操作').click();await offerRegion.getByRole('heading',{name:'更新候选人 · 已接受',exact:true}).waitFor();
  await card(offerRegion,'更新候选人 · 已接受').getByText(/已关联员工档案/).waitFor();statusForm=panel.getByRole('form',{name:'Offer状态 new-offer',exact:true});await statusForm.getByLabel('Offer操作',{exact:true}).selectOption('CANCELLED');const beforeCancel=writes.length;await button(statusForm,'确认Offer操作').click();assert.equal(writes.length,beforeCancel);
  await statusForm.getByLabel('取消原因（取消待入职时必填）',{exact:true}).fill('候选人待入职撤回');await button(statusForm,'确认Offer操作').click();await panel.getByText('取消暂未完成，请确认待入职状态后重试',{exact:true}).waitFor();assert.equal(await statusForm.getByLabel('取消原因（取消待入职时必填）',{exact:true}).inputValue(),'候选人待入职撤回');
  await button(statusForm,'确认Offer操作').click();await offerRegion.getByRole('heading',{name:'更新候选人 · 已取消',exact:true}).waitFor();assert.equal(await panel.getByRole('form',{name:'Offer状态 new-offer',exact:true}).count(),0);
  const existing=panel.getByRole('form',{name:'Offer状态 existing-sent',exact:true});await existing.getByLabel('Offer操作',{exact:true}).selectOption('DECLINED');await button(existing,'确认Offer操作').click();await offerRegion.getByRole('heading',{name:'已有已发送人员 · 已拒绝',exact:true}).waitFor();
  assert.deepEqual(writes.filter(w=>w.path==='/recruiting/offers/new-offer/status').map(w=>w.body.expectedVersion),[1,2,3,4,4]);
  for(const width of [320,390]){await page.setViewportSize({width,height:900});await page.waitForFunction(()=>{const sider=document.querySelector('.admin-sider');return sider?.classList.contains('ant-layout-sider-collapsed')&&!sider.getAnimations().some(a=>a.playState==='running'||a.pending);});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`No overflow at ${width}`);assert.equal(await panel.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);}
  await page.setViewportSize({width:1440,height:1100});await switchActor('read-narrow-write');await candidateRegion.getByRole('heading',{name:'新增候选人',exact:true}).waitFor();assert.equal(await panel.locator('summary').count(),0);assert.equal(await button(panel,'编辑候选人').count(),0);assert.equal(await panel.locator('form[aria-label^="Offer状态 "]').count(),0);
  const beforeReads=reads.filter(r=>r.path.startsWith('/recruiting/')).length;await switchActor('create-only');await panel.getByText(/需要招聘查看权限的总部授权/).waitFor();assert.equal(reads.filter(r=>r.path.startsWith('/recruiting/')).length,beforeReads);
  await switchActor('narrow-only');await panel.getByText(/需要招聘查看权限的总部授权/).waitFor();assert.equal(reads.filter(r=>r.path.startsWith('/recruiting/')).length,beforeReads);
  assert.deepEqual(errors,[]);console.log('MILESTONE: 招聘Web分页/候选人版本编辑/Offer建发接拒取消/失败留值/权限来源/窄屏浏览器 PASS');
 }finally{await browser.close();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
