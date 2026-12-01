'use client';
import { People } from '../../components/People';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';
export default function PeoplePage() {
  const { api, context } = useWorkspaceSession();
  return <People api={api} permissionCodes={context.permissionCodes} />;
}
