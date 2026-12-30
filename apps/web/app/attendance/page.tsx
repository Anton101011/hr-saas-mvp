'use client';
import { Attendance } from '../../components/Attendance';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';
export default function AttendancePage() {
  const { api, file, context } = useWorkspaceSession();
  const canManageSettings = context.grants.some(grant => grant.dataScope === 'TENANT' && grant.permissionCodes.includes('organization.update'));
  return <Attendance api={api} file={file} permissionCodes={context.permissionCodes} employeeId={context.user.employeeId} canManageSettings={canManageSettings} />;
}
