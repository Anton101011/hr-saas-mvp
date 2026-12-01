'use client';
import { Payroll } from '../../components/Payroll';
import { useWorkspaceSession } from '../../components/layout/WorkspaceSession';

export default function PayrollPage() {
  const { api, context } = useWorkspaceSession();
  const tenantGrant = (permission: string) => context.grants.some(grant => grant.dataScope === 'TENANT' && grant.permissionCodes.includes(permission));
  return <Payroll api={api} userId={context.user.id} canImport={tenantGrant('payroll.import')} canPublish={tenantGrant('payroll.publish')} canReadSelf={context.permissionCodes.includes('payroll.read_self')} canSalaryChange={context.permissionCodes.includes('payroll.salary_change')} />;
}
