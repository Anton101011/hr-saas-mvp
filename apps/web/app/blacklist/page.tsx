'use client';
import { Blacklist } from '../../components/Blacklist';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';
export default function BlacklistPage(){
 const {api,context}=useWorkspaceSession();
 const hq=(permission:string)=>context.grants.some(grant=>grant.dataScope==='TENANT'&&grant.permissionCodes.includes(permission));
 return <Blacklist api={api} canRead={hq('blacklist.read')} canManage={hq('blacklist.manage')}/>;
}
