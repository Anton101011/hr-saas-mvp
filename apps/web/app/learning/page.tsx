'use client';
import { Learning } from '../../components/Learning';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';
export default function LearningPage() {
  const { api, context } = useWorkspaceSession();
  return <Learning api={api} permissionCodes={context.permissionCodes} employeeId={context.user.employeeId} />;
}
