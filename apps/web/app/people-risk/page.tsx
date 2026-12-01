'use client';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';
import { PeopleRisk } from '../../components/PeopleRisk';
export default function PeopleRiskPage(){const{api,context}=useWorkspaceSession(),p=context.permissionCodes,tenant=(code:string)=>context.grants.some(g=>g.dataScope==='TENANT'&&g.permissionCodes.includes(code));return <PeopleRisk api={api} canWarningReadSelf={p.includes('warning.read_self')} canWarningRead={tenant('warning.read')} canWarningManage={tenant('warning.manage')} canReportSubmit={p.includes('report.submit')} canReportHandle={tenant('report.handle')} canReportIdentity={tenant('report.handle')&&tenant('report.identity')}/>;}
