'use client';
import { Services } from '../../components/Services';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';
export default function ServicesPage() {
  const { api, context } = useWorkspaceSession();
  const canManage = context.grants.some(grant => grant.dataScope === 'TENANT' && grant.permissionCodes.includes('services.manage'));
  return <Services api={api} userId={context.user.id} canReadSelf={context.permissionCodes.includes('services.read_self')} canCreate={context.permissionCodes.includes('services.create_self')} canManage={canManage} />;
}
