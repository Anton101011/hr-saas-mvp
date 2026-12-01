'use client';
import { Performance } from '../../components/Performance';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';
export default function PerformancePage() {
  const { api, context } = useWorkspaceSession();
  return <Performance api={api} canSelf={context.permissionCodes.includes('performance.read_self') || context.permissionCodes.includes('performance.self_assess') || context.permissionCodes.includes('performance.respond_self')} canManage={context.grants.some(grant => grant.dataScope === 'TENANT' && grant.permissionCodes.includes('performance.manage'))} canReview={context.permissionCodes.includes('performance.review')} />;
}
