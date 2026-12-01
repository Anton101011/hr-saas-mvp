'use client';
import { Recruiting } from '../../components/Recruiting';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';
export default function RecruitingPage() {
  const { api, context } = useWorkspaceSession();
  const hq = (permission: string) => context.grants.some(grant => grant.dataScope === 'TENANT' && grant.permissionCodes.includes(permission));
  return <Recruiting api={api} canRead={hq('recruiting.read')} canCreate={hq('recruiting.create')} canUpdate={hq('recruiting.update')} canOffer={hq('recruiting.offer')} />;
}
