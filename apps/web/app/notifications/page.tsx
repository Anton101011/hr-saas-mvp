'use client';
import { Notifications } from '../../components/Notifications';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';
export default function NotificationsPage() {
  const { api } = useWorkspaceSession();
  return <Notifications api={api} />;
}
