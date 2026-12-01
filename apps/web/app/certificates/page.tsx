'use client';
import { Certificates } from '../../components/Certificates';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';

export default function CertificatesPage() {
  const { api, context } = useWorkspaceSession();
  const canManage = context.grants.some(grant => grant.dataScope === 'TENANT' && grant.permissionCodes.includes('certificates.manage'));
  return <Certificates api={api} canRead={context.permissionCodes.includes('certificates.read_self')} canRequest={context.permissionCodes.includes('certificates.request_self')} canManage={canManage} />;
}
