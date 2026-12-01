'use client';
import {AuditLogs} from '../../components/AuditLogs';
import {useWorkspaceSession} from '../../components/layout/WorkspaceSession';
export default function AuditPage(){const {api,context}=useWorkspaceSession();const permitted=context.grants.some(grant=>grant.dataScope==='TENANT'&&grant.permissionCodes.includes('audit.read'));return <AuditLogs api={api} permitted={permitted}/>;}
