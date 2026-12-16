'use client';
import { WorkspacePasswordChange } from '../WorkspacePasswordChange';
import { MyProfile } from '../MyProfile';
import { MyCostAllocations } from '../MyCostAllocations';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Alert, Avatar, Breadcrumb, Button, Drawer, Flex, Layout, Menu, Result, Select, Tabs, Tag, Typography, message as antdMessage } from 'antd';
import { ApartmentOutlined, AuditOutlined, BankOutlined, CheckSquareOutlined, MenuFoldOutlined, MenuUnfoldOutlined, SafetyCertificateOutlined, TeamOutlined, PieChartOutlined, MessageOutlined, CalendarOutlined, FieldTimeOutlined, ReadOutlined, StopOutlined, CustomerServiceOutlined, FileSearchOutlined, DollarOutlined } from '@ant-design/icons';
import { useWorkspaceSession } from './WorkspaceSession';
import { MyVirtualOrganizations } from '../MyVirtualOrganizations';
import { AuthorizationDetails } from '../AuthorizationDetails';
import { organizationRoutes, routeMetadata, sidebarSelection, workspaceRoutes, defaultWorkspacePath } from './navigation';
import { useLocale } from '../i18n/LocaleProvider';
const icons=[<TeamOutlined key="people"/>,<TeamOutlined key="recruiting"/>,<BankOutlined key="hc"/>,<BankOutlined key="cost"/>,<CheckSquareOutlined key="approve"/>,<AuditOutlined key="workflow"/>,<SafetyCertificateOutlined key="roles"/>,<CalendarOutlined key="attendance"/>,<FieldTimeOutlined key="time"/>,<DollarOutlined key="payroll"/>,<SafetyCertificateOutlined key="certificates"/>,<ReadOutlined key="learning"/>,<ReadOutlined key="training"/>,<CheckSquareOutlined key="performance"/>,<TeamOutlined key="talent"/>,<FileSearchOutlined key="risk"/>,<StopOutlined key="blacklist"/>,<CustomerServiceOutlined key="services"/>,<FileSearchOutlined key="audit"/>,<MessageOutlined key="notifications"/>];
const routeTitleKey:Record<string,string>={'/org/overview':'nav.org_overview','/org/panorama':'nav.org_panorama','/org/departments':'nav.org_departments','/org/positions':'nav.org_positions','/org/settings':'nav.org_settings','/org/standards':'nav.org_standards','/org/planning':'nav.org_planning','/people':'nav.people','/recruiting':'nav.recruiting','/hc':'nav.hc','/cost-centers':'nav.cost_centers','/approvals':'nav.approvals','/approval-settings':'nav.approval_settings','/roles':'nav.roles','/attendance':'nav.attendance','/time':'nav.time_clock','/payroll':'nav.payroll','/certificates':'nav.certificates','/learning':'nav.learning','/training':'nav.training','/performance':'nav.performance','/talent':'nav.talent','/people-risk':'nav.people_risk','/blacklist':'nav.blacklist','/services':'nav.services','/audit':'nav.audit','/notifications':'nav.notifications'};
export function AdminLayout({children}:{children:React.ReactNode}){
 const {revision,context,api,can,logout,changePassword,refresh,busy,message}=useWorkspaceSession(),path=usePathname(),router=useRouter();
 const {locale,setLocale,t}=useLocale();
 const changeLocale=async(value:'pt-BR'|'zh-CN')=>{const previous=locale;setLocale(value);try{await api('/me/preferences','PUT',{uiLocale:value});}catch(error){setLocale(previous);antdMessage.error(error instanceof Error?error.message:'Could not save language preference');}};
 const [showPassword,setShowPassword]=useState(false);
 const [showProfile,setShowProfile]=useState(false);
 const [narrow,setNarrow]=useState(false),[showAuthorization,setShowAuthorization]=useState(false),[showProjects,setShowProjects]=useState(false),[showCosts,setShowCosts]=useState(false);
 const [collapsed,setCollapsed]=useState(false),[openKeys,setOpenKeys]=useState<string[]>(sidebarSelection(path).openKeys);
 const metadata=routeMetadata(path),isOrg=path.startsWith('/org/');
 const titleFor=(route:{path:string;title:string})=>t(locale,routeTitleKey[route.path]??route.title);
 const pageTitle=metadata?titleFor(metadata):t(locale,path==='/'?'nav.workspace':'nav.not_found');
 useEffect(()=>{if(isOrg&&!collapsed)setOpenKeys(keys=>keys.includes('organization')?keys:[...keys,'organization']);},[path,collapsed,isOrg]);
 const permitted=path==='/'?true:isOrg?can('organization.read'):workspaceRoutes.find(r=>r.path===path)?.permissions.some(p=>can(p))??false;
 const [openPages, setOpenPages] = useState<string[]>([]);
 const [closedCurrent, setClosedCurrent] = useState<string | null>(null);
 const pageAllowed = (key: string) => {
  const route = routeMetadata(key);
  return !!route && ('permission' in route ? can(route.permission) : route.permissions.some(can));
 };
 useEffect(() => {
  if (metadata && permitted) {
   setClosedCurrent(null);
   setOpenPages(pages => pages.includes(path) ? pages : [...pages, path]);
  }
 }, [path, metadata, permitted]);
 const visiblePages = openPages.filter(pageAllowed);
 const openPage = (key: string) => {
  if (!pageAllowed(key)) return;
  setClosedCurrent(null);
  setOpenPages(pages => pages.includes(key) ? pages : [...pages, key]);
  if (key !== path) router.push(key);
 };
 const closePage = (key: string) => {
  const index = visiblePages.indexOf(key);
  setOpenPages(pages => pages.filter(page => page !== key));
  if (key !== path) return;
  const next = visiblePages[index + 1] ?? visiblePages[index - 1];
  setClosedCurrent(key);
  if (next) router.replace(next);
 };
 const items=[...(can('organization.read')?[{key:'organization',icon:<ApartmentOutlined/>,label:t(locale,'nav.organization'),children:organizationRoutes.map(r=>({key:r.path,label:titleFor(r)}))}]:[]),...workspaceRoutes.flatMap((r,i)=>r.permissions.some(p=>can(p))?[{key:r.path,icon:icons[i],label:titleFor(r)}]:[])];
 return <Layout className="admin-layout" data-mobile-open={narrow&&!collapsed?'true':undefined}>{narrow&&!collapsed&&<button type="button" className="admin-nav-mask" aria-label="关闭导航遮罩" onClick={()=>setCollapsed(true)}/>}<Layout.Sider theme="light" width={232} collapsedWidth={76} collapsible trigger={null} collapsed={collapsed} breakpoint="lg" onBreakpoint={broken=>{setNarrow(broken);setCollapsed(broken);}} className="admin-sider">
  <Link href={defaultWorkspacePath(can)??'/'} className="admin-brand" aria-label="Northstar 工作空间"><span>N</span>{!collapsed&&<strong>Northstar<small>PEOPLE WORKSPACE</small></strong>}</Link>
  <nav aria-label={t(locale,'nav.workspace_navigation')}><Menu mode="inline" selectedKeys={sidebarSelection(path).selectedKeys} openKeys={collapsed?undefined:openKeys} onOpenChange={setOpenKeys} items={items} onClick={({key})=>{openPage(key);if(narrow)setCollapsed(true);}}/></nav>
  <div className="admin-profile"><Avatar size={32}>{context.user.displayName.slice(0,1)}</Avatar>{!collapsed&&<div><strong>{context.user.displayName}</strong><small>{t(locale,'nav.account_management')}</small></div>}</div>
 </Layout.Sider><Layout className="admin-main"><Layout.Header className="admin-header"><Flex align="center" gap={16}><Button type="text" aria-label={collapsed?t(locale,'nav.expand_sidebar'):t(locale,'nav.collapse_sidebar')} icon={collapsed?<MenuUnfoldOutlined/>:<MenuFoldOutlined/>} onClick={()=>setCollapsed(value=>!value)}/><Breadcrumb items={[{title:t(locale,'nav.workspace')},...(isOrg?[{title:t(locale,'nav.organization')}]:[]),{title:pageTitle}]}/></Flex><Flex className="admin-header-actions" align="center" gap={12} wrap><Select aria-label={t(locale,'nav.interface_language')} value={locale} onChange={value=>void changeLocale(value)} options={[{value:'pt-BR',label:'Português (Brasil)'},{value:'zh-CN',label:'简体中文'}]} style={{minWidth:150}}/><Tag color="success">{t(locale,'nav.logged_in')}</Tag><Button aria-label={t(locale,'nav.my_profile')} title={t(locale,'nav.my_profile')} icon={<TeamOutlined/>} onClick={()=>setShowProfile(true)}/><Button aria-label={t(locale,'nav.my_cost_allocations')} title={t(locale,'nav.my_cost_allocations')} icon={<PieChartOutlined/>} onClick={()=>setShowCosts(true)}/><Button aria-label={t(locale,'nav.my_projects')} title={t(locale,'nav.my_projects')} icon={<TeamOutlined/>} onClick={()=>setShowProjects(true)}/><Button aria-label={t(locale,'nav.my_permissions')} icon={<SafetyCertificateOutlined/>} onClick={()=>setShowAuthorization(true)} title={t(locale,'nav.my_permissions')}/><Button onClick={()=>setShowPassword(true)}>{t(locale,'nav.change_password')}</Button><Button onClick={logout}>{t(locale,'nav.logout')}</Button></Flex></Layout.Header>
  <Drawer title={t(locale,'nav.change_password')} open={showPassword} onClose={()=>setShowPassword(false)} destroyOnClose width={600}>{showPassword&&<WorkspacePasswordChange force={false} changePassword={changePassword} cancel={()=>setShowPassword(false)}/>}</Drawer>
  <Drawer title={t(locale,'nav.my_profile')} open={showProfile} onClose={()=>setShowProfile(false)} destroyOnClose width={600}>{showProfile&&<MyProfile api={api}/>}</Drawer>
  <Drawer title={t(locale,'nav.my_cost_allocations')} open={showCosts} onClose={()=>setShowCosts(false)} destroyOnClose width={600}>{showCosts&&<MyCostAllocations api={api}/>}</Drawer>
  <Drawer title={t(locale,'nav.my_projects')} open={showProjects} onClose={()=>setShowProjects(false)} destroyOnClose width={600}>{showProjects&&<MyVirtualOrganizations api={api}/>}</Drawer>
  <Drawer title={t(locale,'nav.my_permissions')} open={showAuthorization} onClose={()=>setShowAuthorization(false)} destroyOnClose width={760}>{showAuthorization&&<AuthorizationDetails api={api} revision={revision}/>}</Drawer>
  <Layout.Content className="admin-content">
  {visiblePages.length > 0 && <nav aria-label={locale === 'zh-CN' ? '已打开的页面' : 'Páginas abertas'}>
   <Tabs type="editable-card" hideAdd activeKey={closedCurrent === path ? '' : path}
    items={visiblePages.map(key => ({ key, label: titleFor(routeMetadata(key)!) }))}
    onChange={openPage}
    onEdit={(key, action) => { if (action === 'remove' && typeof key === 'string') closePage(key); }} />
  </nav>}
  {closedCurrent !== path && <><Flex justify="space-between" align="start" gap={16} className="admin-page-heading"><div><Typography.Text type="secondary">PEOPLE OPERATIONS</Typography.Text><Typography.Title level={2}>{pageTitle}</Typography.Title></div><Button loading={busy} onClick={()=>void refresh()}>{t(locale,'nav.refresh')}</Button></Flex>
  {message&&<Alert message={message} type="info" showIcon className="admin-feedback"/>}
  {permitted?<div key={revision}>{children}</div>:<Result status="403" title="暂无此页面权限" subTitle="请联系系统管理员分配相应权限。" extra={items.length?<Button onClick={()=>router.push(defaultWorkspacePath(can)??'/')}>进入可访问页面</Button>:undefined}/>}
  </>}
  {closedCurrent === path && <Result title={locale === 'zh-CN' ? '请选择菜单打开页面' : 'Selecione uma página no menu'} />}
  <footer className="admin-footer">Northstar HR · {t(locale,'nav.footer')}</footer></Layout.Content>
 </Layout></Layout>;
}
