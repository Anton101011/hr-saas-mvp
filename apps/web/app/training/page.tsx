'use client';
import { Training } from '../../components/Training';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';
export default function TrainingPage() {
  const { api, context } = useWorkspaceSession();
  const hasTenantPermission = (permission: string) => context.grants.some(grant => grant.dataScope === 'TENANT' && grant.permissionCodes.includes(permission));
  return <Training api={api} canRead={context.permissionCodes.includes('training.read')} canEnroll={context.permissionCodes.includes('training.enroll_self')} canFeedback={context.permissionCodes.includes('training.feedback_self')} canManage={hasTenantPermission('training.manage')} canAttendance={hasTenantPermission('training.attendance_manage')} />;
}
