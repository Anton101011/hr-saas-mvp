'use client';
import { Learning } from '../../components/Learning';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';
export default function LearningPage() {
  const { api, file, context } = useWorkspaceSession();
  const tenantPermissionCodes = context.grants.filter(grant => grant.dataScope === 'TENANT').flatMap(grant => grant.permissionCodes);
  return <Learning api={api} file={file} permissionCodes={context.permissionCodes} tenantPermissionCodes={tenantPermissionCodes} employeeId={context.user.employeeId} />;
}
