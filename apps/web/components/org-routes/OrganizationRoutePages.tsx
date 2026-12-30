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
 const session=useWorkspaceSession(),[revision,setRevision]=useState(0),[busy,setBusy]=useState(false),{message}=App.useApp(),{locale}=useLocale(),l=(zh:string,pt:string)=>locale==='pt-BR'?pt:zh;
 const snapshot=useWorkspaceData<Snapshot>(session.api,'/organization/snapshot',revision),catalog=useWorkspaceData<Catalog>(session.api,'/organization/catalog',revision),costs=useWorkspaceData<CostCenter[]>(session.api,'/cost-centers',revision),jobs=useWorkspaceData<Job[]>(session.api,'/jobs',revision);
 const write=async(path:string,body:unknown,method='POST')=>{if(busy)return;setBusy(true);try{await session.api(path,method,body);setRevision(r=>r+1);if(!/^\/organization\/virtual-memberships\/[^/]+\/allocation$/.test(path))await session.refresh();message.success(path.includes('/changes')?l('已保存变更，请提交独立审批。','Alteração salva; envie-a para aprovação independente.'):l('已保存。','Salvo.'));}catch(error){message.error(error instanceof Error?error.message:l('保存失败','Não foi possível salvar'));}finally{setBusy(false);}};
 return {session,snapshot,catalog,costs,jobs,revision,busy,write};
}
export function OrganizationPositionsRoute(){
 const {session,snapshot,catalog,costs,jobs,revision,busy,write}=useOrganizationConfiguration(),[selected,setSelected]=useState(''),{locale}=useLocale(),l=(zh:string,pt:string)=>locale==='pt-BR'?pt:zh;
 const position=snapshot.data?.positions.find(p=>p.id===selected);
 return <Tabs items={[{key:'ledger',label:l('岗位与编制台账','Cargos e quadro'),children:<div className="legacy-module"><PositionScreen api={session.api} mutate={session.mutate} units={session.units} busy={session.busy} can={session.can}/></div>},{key:'relations',label:l('岗位定义、汇报与JD','Definição de cargos, reporte e JD'),children:<div className="legacy-module">{snapshot.error&&<Alert type="error" message={snapshot.error}/>}<label>{l('选择岗位','Selecione o cargo')}<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">{l('请选择岗位','Selecione um cargo')}</option>{snapshot.data?.positions.map(p=><option key={p.id} value={p.id}>{p.code} · {p.title}</option>)}</select></label>{position&&<OrganizationPosition position={position} positions={snapshot.data?.positions??[]} units={snapshot.data?.units??[]} catalog={catalog.data} jobs={jobs.data??[]} costs={costs.data??[]} api={session.api} write={write} busy={busy} canUpdate={session.can('organization.update')} revision={revision}/>}</div>} ]}/>;
}
export function OrganizationSettingsRoute(){
 const {session,snapshot,catalog,costs,jobs,revision,busy,write}=useOrganizationConfiguration(),{locale}=useLocale(),l=(zh:string,pt:string)=>locale==='pt-BR'?pt:zh;
 return <><Alert type="info" showIcon message={l('全局字典、职务分类与变更审批由本系统维护。组织名称与负责人调整通过部门管理发起。','Dicionários globais, classificação de funções e aprovação de alterações ficam aqui. Mudanças de nome e liderança das unidades são feitas na gestão de departamentos.')} style={{marginBottom:20}}/><div className="legacy-module"><Tabs defaultActiveKey="catalog" items={[{key:'cost-allocations',label:l('成本分配','Rateio de custos'),children:tenantPermission(session.context,'organization.read')?<CostAllocations api={session.api} userId={session.context.user.id} canReadEmployees={session.can('employees.read')} canManage={tenantPermission(session.context,'organization.update')} canApprove={tenantPermission(session.context,'organization.changes.approve')}/>:<Alert type="info" message={l('成本分配由总部组织角色查看和维护。','O rateio de custos é consultado e mantido pelos perfis organizacionais da matriz.')}/>},{key:'identities',label:l('法人和经营单元','Pessoas jurídicas e unidades operacionais'),children:<OrganizationIdentities api={session.api} userId={session.context.user.id} canReadIdentities={tenantPermission(session.context,'organization.read')} canCreate={tenantPermission(session.context,'organization.create')} canManage={tenantPermission(session.context,'organization.update')} canApprove={tenantPermission(session.context,'organization.changes.approve')}/>},{key:'type-rules',label:l('组织类型规则','Regras de tipos'),children:<OrganizationTypeRules api={session.api} canAudit={tenantPermission(session.context,'organization.read')}/>},{key:'catalog',label:l('全局字典与虚拟组织','Dicionários e grupos virtuais'),children:<><OrganizationCatalog canManageAllocations={tenantPermission(session.context,'organization.update')} error={catalog.error} canReadEmployees={session.can('employees.read')} api={session.api} catalog={catalog.data} revision={revision} write={write} busy={busy} canCreate={session.can('organization.create')} canUpdate={session.can('organization.update')}/><OrganizationJobs jobs={jobs.data??[]} catalog={catalog.data} api={session.api} revision={revision} write={write} busy={busy} canUpdate={session.can('organization.update')}/></>},{key:'history',label:l('组织历史与编制','Histórico e quadro'),children:<OrganizationUnitSettings snapshot={snapshot.data} costs={costs.data??[]} api={session.api} revision={revision} write={write} busy={busy} canUpdate={session.can('organization.update')}/>},{key:'changes',label:l('组织变更审批','Aprovação de alterações'),children:<OrganizationChanges api={session.api} write={write} revision={revision} busy={busy} canUpdate={session.can('organization.update')} canApprove={session.can('organization.changes.approve')} userId={session.context.user.id} units={snapshot.data?.units??[]} positions={snapshot.data?.positions??[]} catalog={catalog.data} costs={costs.data??[]} jobs={jobs.data??[]}/>}]}/></div></>;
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
 const session=useWorkspaceSession(),{locale}=useLocale(),l=(zh:string,pt:string)=>locale==='pt-BR'?pt:zh;
 if(!tenantPermission(session.context,'organization.read'))return <Alert type="info" showIcon message={l('组织与编制规划由总部规划角色管理；你可以在架构总览查看授权组织。','O planejamento de estrutura e quadro é feito pelos perfis de planejamento da matriz; você pode ver as unidades autorizadas na visão geral.')}/>;
 return <OrganizationPlanning api={session.api} userId={session.context.user.id} canManage={tenantPermission(session.context,'organization.update')} canApprove={tenantPermission(session.context,'organization.changes.approve')} canCreate={tenantPermission(session.context,'organization.create')} canReadIdentities={tenantPermission(session.context,'organization.read')} canManageIdentities={tenantPermission(session.context,'organization.update')}/>;
}
