'use client';
import { Talent } from '../../components/Talent';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';
export default function TalentPage(){const{api,context}=useWorkspaceSession();return <Talent api={api} canRead={context.permissionCodes.includes('talent.read_self')} canManage={context.permissionCodes.includes('talent.manage')} canNominate={context.permissionCodes.includes('talent.nominate')} canReview={context.grants.some(g=>g.dataScope==='TENANT'&&g.permissionCodes.includes('talent.review'))}/>;}
