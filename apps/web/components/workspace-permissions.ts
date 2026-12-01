type PermissionContext = { permissionCodes: string[]; grants: { dataScope: string; permissionCodes: string[]; orgUnitIds?: string[] }[] };
// Global configuration stays tenant-only. Organization handlers additionally
// enforce action-specific row scopes and reference checks on the server.
const tenantActions = new Set(['organization.read', 'organization.create', 'organization.update', 'organization.changes.approve', 'workflows.templates.read', 'workflows.templates.manage']);
const scopedOrganizationActions = new Set(['organization.read', 'organization.create', 'organization.update', 'organization.changes.approve']);
export function hasWorkspacePermission(context: PermissionContext | null, permission: string) {
  if (!context?.permissionCodes.includes(permission)) return false;
  if (!permission.startsWith('rbac.') && !tenantActions.has(permission)) return true;
  return context.grants.some(grant => grant.permissionCodes.includes(permission) &&
    (grant.dataScope === 'TENANT' || scopedOrganizationActions.has(permission) &&
      ['ORG_SUBTREE', 'SELECTED_ORGS'].includes(grant.dataScope) && Boolean(grant.orgUnitIds?.length)));
}
