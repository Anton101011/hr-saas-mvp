/** Isolated UI regression. Every API request is fulfilled in memory; no backend is called. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/dongxuma/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin = process.env.ORGANIZATION_UI_URL || 'http://127.0.0.1:3030';
const permissions = ['organization.read','organization.update','employees.read','employees.transfer','employees.separate','workflows.tasks.read_self','workflows.tasks.decide','rbac.roles.read','rbac.roles.update','rbac.permissions.read'];
const asOf = '2026-10-29T00:00:00.000Z';
const capacity = { approvedHc:1,approvedFte:1,actualCount:2,occupancyHc:1,occupancyFte:1,reservedHc:0,pendingHc:0,availableHc:0,vacancyHc:0,overHc:0,overPeople:1,budgetOverHc:0,staffingStatus:'FULL' };
const zeroCapacity = {...capacity,approvedHc:0,approvedFte:0,actualCount:0,occupancyHc:0,occupancyFte:0,overPeople:0};
const unknownCapacity = {...zeroCapacity,approvedHc:null,approvedFte:null,availableHc:null,vacancyHc:null,overHc:null,overPeople:null,budgetOverHc:null,staffingStatus:'UNKNOWN'};
const definitions = [['company',null,'公司路径','COMPANY'],['owned','company','授权研发部门','DEPARTMENT'],['child','owned','授权平台小组','TEAM'],['outside','company','范围外销售部门','DEPARTMENT']];
const allUnits = definitions.map(([id,parentId,name,type]) => ({id,parentId,name,type,code:id.toUpperCase(),active:true,level:id==='company'?1:id==='child'?3:2,costCenterId:null,costCenter:null,directCount:id==='owned'?1:0,subtreeCount:id==='company'||id==='owned'?1:0,activeCount:id==='owned'?1:0,suspendedCount:0,pendingExitCount:0,leadership:[],capacity:{direct:id==='owned'?capacity:null,subtree:id==='owned'?capacity:null}}));
const allPositions = [['old','原任职岗位',capacity],['target','目标研发岗位',capacity],['unknown','未核定岗位',unknownCapacity],['zero','零核定岗位',zeroCapacity]].map(([id,title,metrics])=>({...metrics,id,title,code:id.toUpperCase(),orgUnitId:'owned',jobId:null,gradeId:'g1',grade:{id:'g1',code:'G1',name:'一级'},costCenterId:null,costCenter:null,active:true,allowMultipleHolders:true,reporting:[],jdAssignments:[]}));
const catalog = {families:[],categories:[],sequences:[],grades:[{id:'g1',code:'G1',name:'一级',rank:1,active:true}],jds:[],virtualOrgs:[],salaryBands:[]};
function createState(scoped = false) {
 return {scoped, role:{id:'role1',code:'HR_SCOPE_TEST',name:'浏览器测试角色',version:1,isSystem:false,active:true,dataScope:'ORG_SUBTREE',permissionCodes:['organization.read','employees.transfer'],orgUnitIds:['owned'],references:{assignments:1,positionMappings:1,workflowSteps:1}}, writes:[],requests:[],changes:[],employees:[{id:'employee1',employeeNo:'E001',fullName:'测试同事',status:'ACTIVE',orgUnitId:'owned',positionId:'old',orgUnit:{name:'授权研发部门'},position:{id:'old',title:'原任职岗位'}}], impactReads:0, forceImpactChange:true, listReads:0, nextId:1};
}
function impact(state) {
 const token = state.forceImpactChange && ++state.impactReads === 1 ? 'old-preview' : `role-${state.role.version}-current`;
 return {...state.role,directUsers:[{userId:'direct',displayName:'直接授权测试人',employeeNo:'D001',status:'ACTIVE'}],derivedUsers:[{userId:'derived',displayName:'职位授权测试人',employeeNo:'P001',status:'ACTIVE',assignmentId:'a1',positionId:'old',orgUnitId:'owned',kind:'PRIMARY'}],workflowReferences:[{stepId:'s1',templateId:'w1',name:'异动审批测试流程',version:1,active:true,stepOrder:1}],pendingTasks:[{id:'affected-task',instanceId:'wi1',assigneeUserId:'derived',stepOrder:1}],impactToken:token};
}
function task(change) {
 return {id:`task-${change.id}`,instanceId:`workflow-${change.id}`,stepOrder:1,status:change.workflow.status,assignedAt:asOf,instance:{id:`workflow-${change.id}`,businessType:change.type==='TRANSFER'?'EMPLOYEE_TRANSFER':'EMPLOYEE_SEPARATION',businessId:change.id,requesterUserId:'requester-other',submittedAt:asOf,status:change.workflow.status}};
}
function chart(state,url) {
 const units = allUnits.filter(unit=>!state.scoped||unit.id!=='outside');
 return {asOf:url.searchParams.get('asOf')||asOf,historyStartsAt:'2026-01-01T00:00:00Z',capacityMode:url.searchParams.get('capacityMode')||'ORG_APPROVED_SUBTREE',scopeRootId:state.scoped?'owned':null,warnings:[],summary:{approvedHc:1,onPostCount:1,occupiedHc:1,reservedHc:0,pendingHc:0,overHc:0,budgetOverHc:0},positions:[],nodes:units.map(unit=>({...unit,orgType:unit.type,treeDepth:unit.level,departmentDepth:unit.type==='DEPARTMENT'?1:null,departmentBandDepth:unit.id==='company'?0:1,hierarchyLabel:unit.type==='COMPANY'?'公司':unit.type==='TEAM'?'团队':'一级部门',hasChildren:units.some(child=>child.parentId===unit.id),contextOnly:state.scoped&&unit.id==='company',approvedHc:state.scoped&&unit.id==='company'?null:unit.id==='child'?0:1,onPostCount:state.scoped&&unit.id==='company'?null:unit.id==='owned'?1:0,occupiedHc:state.scoped&&unit.id==='company'?null:unit.id==='owned'?1:0,reservedHc:state.scoped&&unit.id==='company'?null:0,pendingHc:state.scoped&&unit.id==='company'?null:0,overHc:state.scoped&&unit.id==='company'?null:0,budgetOverHc:state.scoped&&unit.id==='company'?null:0,gradeSummary:[],ungradedPositionCount:0}))};
}
async function installMocks(context,state) {
 await context.route('**/api/**', async route => {
  const request=route.request(),url=new URL(request.url()),endpoint=url.pathname.replace('/api/v1',''),method=request.method();
  state.requests.push({endpoint,method,query:Object.fromEntries(url.searchParams)});
  let status=200,data=[];
  const body = method==='GET'||method==='HEAD'?null:request.postDataJSON();
  if(method!=='GET'&&method!=='HEAD'&&endpoint!=='/auth/login')state.writes.push({endpoint,method,body});
  if(endpoint==='/auth/login')data={accessToken:'isolated-ui-fixture'};
  else if(endpoint==='/me'){const codes=state.scoped?['organization.read']:permissions;data={user:{id:'reviewer',displayName:'浏览器隔离管理员',employeeId:null,orgUnitId:'owned',roleCodes:['ADMIN']},permissionCodes:codes,dataScopes:[state.scoped?'ORG_SUBTREE':'TENANT'],grants:[{roleCode:'ADMIN',source:'DIRECT',sourceId:'fixture',dataScope:state.scoped?'ORG_SUBTREE':'TENANT',permissionCodes:codes,orgUnitIds:state.scoped?['owned']:[]}]};}
  else if(endpoint==='/organization/snapshot')data={asOf,historyStartsAt:'2026-01-01T00:00:00Z',units:allUnits.filter(unit=>!state.scoped||unit.id!=='outside'),positions:allPositions,migrationIssues:[]};
  else if(endpoint==='/organization/chart')data=chart(state,url);
  else if(endpoint==='/organization/catalog')data=catalog;
  else if(endpoint==='/org-units')data=allUnits.filter(unit=>!state.scoped||unit.id!=='outside');
  else if(endpoint==='/positions')data=allPositions;
  else if(endpoint==='/jobs'||endpoint==='/cost-centers'||endpoint==='/hc-budgets')data=[];
  else if(endpoint==='/hc-requests')data={items:[],total:0};
  else if(endpoint==='/roles'&&method==='GET')data=[state.role];
  else if(endpoint==='/permissions')data=permissions.map(code=>({code,module:code.split('.')[0],description:code}));
  else if(endpoint==='/roles/role1/impact')data=impact(state);
  else if(endpoint==='/roles/role1/state'&&method==='POST'){
   assert.equal(body.expectedVersion,state.role.version);assert.equal(body.impactToken,`role-${state.role.version}-current`);assert.ok(body.reason.trim());
   state.role={...state.role,active:body.active,version:state.role.version+1};state.forceImpactChange=false;data=state.role;
  }
  else if(endpoint==='/employees'&&method==='GET')data={items:state.employees,total:state.employees.length,page:1,pageSize:20};
  else if(endpoint==='/employee-change-requests'&&method==='GET'){state.listReads++;data=state.changes;}
  else if(endpoint==='/employees/employee1/change-requests'&&method==='POST'){
   const employee=structuredClone(state.employees[0]);
   data={id:`change${state.nextId++}`,employeeId:employee.id,employee,type:body.type,separationType:body.separationType||null,reason:body.reason,effectiveOn:null,before:{positionTitle:employee.position.title,positionId:employee.positionId,orgUnitName:'授权研发部门',workloadFte:1,hcUnits:1,status:employee.status,salary:999999},after:{...body,targetPositionTitle:body.type==='TRANSFER'?'目标研发岗位':null,status:'PENDING',salary:888888},workflowId:'wf',workflow:{status:'PENDING',submittedAt:asOf},targetPosition:body.type==='TRANSFER'?{id:'target',title:'目标研发岗位',orgUnitId:'owned'}:null};
   state.changes.push(data);
  }
  else if(endpoint==='/workflow-tasks'&&method==='GET')data=state.changes.filter(change=>change.workflow.status===(url.searchParams.get('status')||'PENDING')).map(task);
  else if(/^\/workflow-tasks\/task-change\d+$/.test(endpoint)&&method==='GET'){
   const change=state.changes.find(change=>`task-${change.id}`===endpoint.split('/').pop());data={task:task(change),requesterName:'异动申请人',business:change};
  }
  else if(/^\/workflow-tasks\/task-change\d+\/decision$/.test(endpoint)&&method==='POST'){
   const change=state.changes.find(change=>`task-${change.id}`===endpoint.split('/')[2]);change.workflow.status=body.decision;change.after.status=body.decision;
   if(body.decision==='APPROVED'){const employee=state.employees[0];if(change.type==='TRANSFER'){employee.positionId='target';employee.position={id:'target',title:'目标研发岗位'};}else employee.status='SEPARATED';change.effectiveOn=asOf;}
   data={task:task(change),business:change};
  }
  else {status=404;data={message:`Unexpected mocked API: ${method} ${endpoint}`};}
  await route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
 });
}
const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function login(page){await page.getByLabel('工号 / 账号').fill('isolated-enterprise-test');await page.getByLabel('密码',{exact:true}).fill('isolated-password');await button(page,'登录').click();await button(page,'退出登录').waitFor();await page.waitForLoadState('networkidle');}
async function navigate(page,name,path){const navigation=page.getByRole('navigation',{name:'工作空间导航'});const item=navigation.getByRole('menuitem',{name:new RegExp(name+'$')});if(path.startsWith('/org/')&&!await item.isVisible())await navigation.locator('.ant-menu-submenu-title').filter({hasText:'组织架构'}).click();await item.click();await page.waitForURL(`**${path}`);await page.waitForLoadState('networkidle');assert.equal(await page.getByRole('heading',{name:'登录工作台',exact:true}).count(),0,'client navigation must preserve the in-memory login');}
async function run(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 const state=createState(),context=await browser.newContext({viewport:{width:1440,height:1050}}),page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));await installMocks(context,state);
 try {
  await page.goto(`${origin}/roles`);await page.waitForLoadState('networkidle');await login(page);
  const roleRow=()=>page.getByRole('row').filter({hasText:'HR_SCOPE_TEST'});
  await roleRow().getByRole('button',{name:'停用',exact:true}).click();
  let dialog=page.getByRole('dialog',{name:'停用角色“浏览器测试角色”',exact:true});await dialog.waitFor();
  await dialog.getByText('直接授权测试人',{exact:true}).waitFor();await dialog.getByText('职位授权测试人 / P001',{exact:true}).waitFor();
  assert.ok((await dialog.innerText()).includes('affected-task'));assert.ok(await dialog.getByRole('button',{name:'确认停用',exact:true}).isDisabled());
  await dialog.getByLabel('操作原因',{exact:true}).fill('浏览器隔离停用验证');await dialog.getByRole('checkbox',{name:'已查看全部影响，确认停用此角色',exact:true}).check();
  await dialog.getByRole('button',{name:'确认停用',exact:true}).click();await page.getByText('影响已变化，请查看刷新后的完整清单并重新确认',{exact:true}).waitFor();
  assert.equal(state.writes.length,0,'changed impact cannot toggle a role');
  dialog=page.getByRole('dialog',{name:'停用角色“浏览器测试角色”',exact:true});await dialog.getByRole('checkbox',{name:'已查看全部影响，确认停用此角色',exact:true}).check();await dialog.getByRole('button',{name:'确认停用',exact:true}).click();
  await roleRow().getByText('已停用',{exact:true}).waitFor();assert.equal(state.role.active,false);assert.equal(state.writes.length,1);
  await roleRow().getByRole('button',{name:'启用',exact:true}).click();dialog=page.getByRole('dialog',{name:'启用角色“浏览器测试角色”',exact:true});await dialog.getByText('直接授权测试人',{exact:true}).waitFor();
  await dialog.getByLabel('操作原因',{exact:true}).fill('浏览器隔离恢复验证');await dialog.getByRole('checkbox',{name:'已查看全部影响，确认启用此角色',exact:true}).check();await dialog.getByRole('button',{name:'确认启用',exact:true}).click();
  await roleRow().getByText('启用中',{exact:true}).waitFor();assert.equal(state.role.active,true);assert.deepEqual(state.writes.slice(0,2).map(write=>write.body.active),[false,true]);console.log('PASS isolated role impact recheck and disable/enable confirmations');
  await navigate(page,'审批中心','/approvals');await page.getByRole('heading',{name:'人事异动申请',exact:true}).waitFor();
  const apply=async(type)=>{
   await page.getByLabel('异动员工',{exact:true}).selectOption('employee1');await page.getByLabel('异动类型',{exact:true}).selectOption(type);
   if(type==='TRANSFER'){await page.getByLabel('目标岗位',{exact:true}).selectOption('target');await page.getByLabel('工作量 FTE（留空沿用）',{exact:true}).fill('0.5');await page.locator('select[name=hcUnits]').selectOption('1');}
   else await page.locator('select[name=separationType]').selectOption('VOLUNTARY');
   await page.locator('textarea[name=reason]').fill(type==='TRANSFER'?'浏览器转岗审批验证':'浏览器离职驳回验证');await button(page,'提交异动审批').click();await page.waitForLoadState('networkidle');await page.getByText('已保存，数据已刷新。',{exact:true}).waitFor();
  };
  const before=structuredClone(state.employees[0]);await apply('TRANSFER');assert.deepEqual(state.employees[0],before,'submitting cannot mutate employment');
  const first=state.writes.find(write=>write.endpoint==='/employees/employee1/change-requests');assert.deepEqual(first.body,{type:'TRANSFER',reason:'浏览器转岗审批验证',targetPositionId:'target',workloadFte:0.5,hcUnits:1});
  await page.locator('article.budget-card').getByText(/变更前：.*原任职岗位/).first().waitFor();assert.doesNotMatch(await page.locator('body').innerText(),/999999|888888|\[object Object\]/);
  // Re-enter via the existing navigation to fetch newly assigned tasks, preserving login.
  await navigate(page,'角色与授权','/roles');await navigate(page,'审批中心','/approvals');
  const readsBefore=state.listReads;await button(page,'查看详情').click();await button(page,'驳回申请').waitFor();await page.getByLabel('审批意见',{exact:true}).fill('保留原任职');await button(page,'驳回申请').click();await page.waitForLoadState('networkidle');
  await page.getByText('已驳回',{exact:true}).first().waitFor();assert.deepEqual(state.employees[0],before,'rejection cannot mutate employment');assert.ok(state.listReads>readsBefore,'decisions must refresh the request record');
  await apply('TRANSFER');await navigate(page,'角色与授权','/roles');await navigate(page,'审批中心','/approvals');await button(page,'查看详情').click();await button(page,'批准申请').waitFor();await button(page,'批准申请').click();await page.waitForLoadState('networkidle');await page.getByText('已批准并生效',{exact:true}).first().waitFor();assert.equal(state.employees[0].positionId,'target');
  await apply('SEPARATION');const separation=state.writes.filter(write=>write.endpoint==='/employees/employee1/change-requests').at(-1);assert.deepEqual(separation.body,{type:'SEPARATION',reason:'浏览器离职驳回验证',separationType:'VOLUNTARY'});assert.equal(state.employees[0].status,'ACTIVE');
  console.log('PASS isolated transfer/separation requests, exact payloads, rejection immutability and decision refresh');
  await navigate(page,'岗位与编制','/org/positions');await page.getByRole('tab',{name:'岗位定义、汇报与JD',exact:true}).click();
  const selector=page.getByLabel('选择岗位',{exact:false});await selector.selectOption('old');const details=()=>page.locator('section.panel').filter({has:page.getByRole('heading',{name:/职位明细$/})});
  let detailsText=await details().innerText();assert.match(detailsText,/2\s*实际人数/);assert.match(detailsText,/占用 HC \/ FTE：1 \/ 1/);assert.match(detailsText,/超编 0 HC/);assert.match(detailsText,/人数超额 1 人/);assert.match(detailsText,/预算超额 0 HC/);
  await selector.selectOption('unknown');detailsText=await details().innerText();assert.match(detailsText,/未核定/);assert.match(detailsText,/可用 未知 HC/);assert.doesNotMatch(detailsText,/满编/);
  await selector.selectOption('zero');detailsText=await details().innerText();assert.match(detailsText,/核定 HC \/ FTE：0 \/ 0/);assert.match(detailsText,/可用 0 HC/);console.log('PASS free secondary holder metrics and unknown versus explicit zero');
  assert.deepEqual(errors,[]);await page.screenshot({path:'/tmp/enterprise-foundation-admin.png',fullPage:true});
  const scoped=createState(true),scopedContext=await browser.newContext({viewport:{width:1440,height:1050}}),scopedPage=await scopedContext.newPage();await installMocks(scopedContext,scoped);
  scopedPage.on('pageerror',error=>errors.push(error.message));
  await scopedPage.goto(`${origin}/org/overview`);await scopedPage.waitForLoadState('networkidle');await login(scopedPage);await button(scopedPage,'查看组织全景图').click();
  const diagram=scopedPage.locator('[data-testid="organization-chart"]');await diagram.locator('svg').waitFor();const diagramText=await diagram.innerText();
  for(const name of ['公司路径','授权研发部门','授权平台小组'])assert.ok(diagramText.includes(name),name);assert.doesNotMatch(diagramText,/范围外销售部门/);
  assert.ok(scoped.requests.some(request=>request.endpoint==='/organization/chart'),'scoped organization.read can request the chart');assert.equal(await scopedPage.getByRole('navigation',{name:'工作空间导航'}).getByRole('menuitem',{name:'角色与授权',exact:true}).count(),0);assert.deepEqual(errors,[]);
  await scopedPage.screenshot({path:'/tmp/enterprise-foundation-scoped.png',fullPage:true});await scopedContext.close();console.log('PASS scoped chart contains only the authorized branch and ancestor path');
  assert.ok(state.writes.every(write=>/^\/roles\/role1\/state$|^\/employees\/employee1\/change-requests$|^\/workflow-tasks\/task-change\d+\/decision$/.test(write.endpoint)),'all writes stay inside isolated mock handlers');
  console.log(`PASS enterprise foundation browser regression at ${origin}; all API traffic mocked, no real records changed.`);
 }catch(error){await page.screenshot({path:'/tmp/enterprise-foundation-failure.png',fullPage:true});console.error((await page.locator('body').innerText()).slice(-12000));throw error;}finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
