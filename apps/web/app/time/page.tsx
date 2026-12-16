'use client';
import { TimeClock } from '../../components/TimeClock';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';

export default function TimeClockPage() {
  const { api, file, context } = useWorkspaceSession();
  const tenantManage = context.grants.some(grant => grant.dataScope === 'TENANT' && grant.permissionCodes.includes('attendance.manage'));
  return <TimeClock api={api} file={file} permissionCodes={context.permissionCodes} employeeId={context.user.employeeId} tenantManage={tenantManage} />;
}
