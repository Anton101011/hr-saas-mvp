'use client';
import { CostAllocations } from './CostAllocations';
import { useState } from 'react';
import { Alert, App, Button, Skeleton, Tabs } from 'antd';
import type { CostCenter, Job } from '@northstar/contracts';
import { useWorkspaceSession } from '../layout/WorkspaceSession';
import { useWorkspaceData } from '../workspace-api';
import { OverviewPage } from './OverviewPage';
import { OrganizationTree } from './OrganizationTree';
import { useLocale } from '../i18n/LocaleProvider';
import { DepartmentsPage } from './DepartmentsPage';
import { PositionScreen } from '../PositionScreen';
import { OrganizationPosition } from '../organization/OrganizationPosition';
import { OrganizationCatalog } from '../organization/OrganizationCatalog';
import { OrganizationChanges } from '../organization/OrganizationChanges';
import { OrganizationIdentities } from './OrganizationIdentities';
import { OrganizationTypeRules } from './OrganizationTypeRules';
import { OrganizationUnitSettings } from './OrganizationUnitSettings';
import { JobStandards } from '../organization/JobStandards';
import { OrganizationPlanning } from './OrganizationPlanning';
import { OrganizationJobs } from '../organization/OrganizationJobs';
import type { Snapshot, Catalog } from '../organization/types';
export function OrganizationOverviewRoute() {
 const { api, can, context } = useWorkspaceSession();
 return <OverviewPage api={api} can={can} structure={refresh =>
  <DepartmentsPage api={api} can={can} tree onChanged={refresh}
   canReadIdentities={tenantPermission(context,'organization.read')}
   canCreate={tenantPermission(context,'organization.create')}
   canManage={tenantPermission(context,'organization.update')} />
 } />;
}
export function OrganizationPanoramaRoute() {
 const { api, can } = useWorkspaceSession();
 const { locale, t } = useLocale();
 const [revision, setRevision] = useState(0);
 const allowed = can('organization.read');
 const snapshot = useWorkspaceData<Snapshot>(api, allowed ? '/organization/snapshot' : null, revision);
 if (!allowed) return <Alert type="warning" message={locale === 'pt-BR' ? 'Sem permissão para consultar o organograma' : '暂无组织全景图查看权限'} />;
 return <section aria-label={t(locale, 'nav.org_panorama')} style={{ minWidth: 0 }}>
  <h2>{t(locale, 'nav.org_panorama')}</h2>
  {snapshot.error ? <Alert type="error" message={snapshot.error} action={<Button onClick={() => setRevision(value => value + 1)}>{locale === 'pt-BR' ? 'Tentar novamente' : '重试'}</Button>} />
   : snapshot.data ? <OrganizationTree api={api} snapshot={snapshot.data} /> : <Skeleton active />}
 </section>;
}
export function OrganizationDepartmentsRoute(){const {api,can,context}=useWorkspaceSession();return <DepartmentsPage api={api} can={can} canReadIdentities={tenantPermission(context,'organization.read')} canCreate={tenantPermission(context,'organization.create')} canManage={tenantPermission(context,'organization.update')}/>;}
function useOrganizationConfiguration(){
 const session=useWorkspaceSession(),[revision,setRevision]=useState(0),[busy,setBusy]=useState(false),{message}=App.useApp();
 const snapshot=useWorkspaceData<Snapshot>(session.api,'/organization/snapshot',revision),catalog=useWorkspaceData<Catalog>(session.api,'/organization/catalog',revision),costs=useWorkspaceData<CostCenter[]>(session.api,'/cost-centers',revision),jobs=useWorkspaceData<Job[]>(session.api,'/jobs',revision);
 const write=async(path:string,body:unknown,method='POST')=>{if(busy)return;setBusy(true);try{await session.api(path,method,body);setRevision(r=>r+1);if(!/^\/organization\/virtual-memberships\/[^/]+\/allocation$/.test(path))await session.refresh();message.success(path.includes('/changes')?'已保存变更，请提交独立审批。':'已保存。');}catch(error){message.error(error instanceof Error?error.message:'保存失败');}finally{setBusy(false);}};
 return {session,snapshot,catalog,costs,jobs,revision,busy,write};
}
export function OrganizationPositionsRoute(){
 const {session,snapshot,catalog,costs,jobs,revision,busy,write}=useOrganizationConfiguration(),[selected,setSelected]=useState('');
 const position=snapshot.data?.positions.find(p=>p.id===selected);
 return <Tabs items={[{key:'ledger',label:'岗位与编制台账',children:<div className="legacy-module"><PositionScreen api={session.api} mutate={session.mutate} units={session.units} busy={session.busy} can={session.can}/></div>},{key:'relations',label:'岗位定义、汇报与JD',children:<div className="legacy-module">{snapshot.error&&<Alert type="error" message={snapshot.error}/>}<label>选择岗位<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">请选择岗位</option>{snapshot.data?.positions.map(p=><option key={p.id} value={p.id}>{p.code} · {p.title}</option>)}</select></label>{position&&<OrganizationPosition position={position} positions={snapshot.data?.positions??[]} units={snapshot.data?.units??[]} catalog={catalog.data} jobs={jobs.data??[]} costs={costs.data??[]} api={session.api} write={write} busy={busy} canUpdate={session.can('organization.update')} revision={revision}/>}</div>} ]}/>;
}
export function OrganizationSettingsRoute(){
 const {session,snapshot,catalog,costs,jobs,revision,busy,write}=useOrganizationConfiguration();
 return <><Alert type="info" showIcon message="全局字典、职务分类与变更审批由本系统维护。组织名称与负责人调整通过部门管理发起。" style={{marginBottom:20}}/><div className="legacy-module"><Tabs defaultActiveKey="catalog" items={[{key:'cost-allocations',label:'成本分配',children:tenantPermission(session.context,'organization.read')?<CostAllocations api={session.api} userId={session.context.user.id} canReadEmployees={session.can('employees.read')} canManage={tenantPermission(session.context,'organization.update')} canApprove={tenantPermission(session.context,'organization.changes.approve')}/>:<Alert type="info" message="成本分配由总部组织角色查看和维护。"/>},{key:'identities',label:'法人和经营单元',children:<OrganizationIdentities api={session.api} userId={session.context.user.id} canReadIdentities={tenantPermission(session.context,'organization.read')} canCreate={tenantPermission(session.context,'organization.create')} canManage={tenantPermission(session.context,'organization.update')} canApprove={tenantPermission(session.context,'organization.changes.approve')}/>},{key:'type-rules',label:'组织类型规则',children:<OrganizationTypeRules api={session.api} canAudit={tenantPermission(session.context,'organization.read')}/>},{key:'catalog',label:'全局字典与虚拟组织',children:<><OrganizationCatalog canManageAllocations={tenantPermission(session.context,'organization.update')} error={catalog.error} canReadEmployees={session.can('employees.read')} api={session.api} catalog={catalog.data} revision={revision} write={write} busy={busy} canCreate={session.can('organization.create')} canUpdate={session.can('organization.update')}/><OrganizationJobs jobs={jobs.data??[]} catalog={catalog.data} api={session.api} revision={revision} write={write} busy={busy} canUpdate={session.can('organization.update')}/></>},{key:'history',label:'组织历史与编制',children:<OrganizationUnitSettings snapshot={snapshot.data} costs={costs.data??[]} api={session.api} revision={revision} write={write} busy={busy} canUpdate={session.can('organization.update')}/>},{key:'changes',label:'组织变更审批',children:<OrganizationChanges api={session.api} write={write} revision={revision} busy={busy} canUpdate={session.can('organization.update')} canApprove={session.can('organization.changes.approve')} userId={session.context.user.id} units={snapshot.data?.units??[]} positions={snapshot.data?.positions??[]} catalog={catalog.data} costs={costs.data??[]} jobs={jobs.data??[]}/>}]}/></div></>;
}

function tenantPermission(context: ReturnType<typeof useWorkspaceSession>['context'], action: string) {
 return context.grants.some(grant=>grant.dataScope==='TENANT'&&grant.permissionCodes.includes(action));
}
export function OrganizationStandardsRoute(){
 const {session,snapshot,catalog,jobs}=useOrganizationConfiguration();
 const manage=tenantPermission(session.context,'organization.update'),privateRead=tenantPermission(session.context,'employees.read_private');
 return <JobStandards api={session.api} can={session.can} userId={session.context.user.id} canManageStandards={manage} canReadAssessments={privateRead} canAssessEmployees={manage&&privateRead} positions={snapshot.data?.positions??[]} jobs={jobs.data??[]} catalog={catalog.data}/>;
}
export function OrganizationPlanningRoute(){
 const session=useWorkspaceSession();
 if(!tenantPermission(session.context,'organization.read'))return <Alert type="info" showIcon message="组织与编制规划由总部规划角色管理；你可以在架构总览查看授权组织。"/>;
 return <OrganizationPlanning api={session.api} userId={session.context.user.id} canManage={tenantPermission(session.context,'organization.update')} canApprove={tenantPermission(session.context,'organization.changes.approve')} canCreate={tenantPermission(session.context,'organization.create')} canReadIdentities={tenantPermission(session.context,'organization.read')} canManageIdentities={tenantPermission(session.context,'organization.update')}/>;
}
