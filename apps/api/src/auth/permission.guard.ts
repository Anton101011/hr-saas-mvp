import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AUTHENTICATED_ONLY, IS_PUBLIC, REQUIRED_PERMISSIONS } from './auth.decorators';
import { ActorContext } from './auth.types';
import { rolesForPermission } from '../platform/authorization-policy';

// These existing handlers still query the whole tenant. Until their scoped
// variants exist, a narrow position grant must not unlock a tenant-wide query.
const tenantOnlyActions = new Set([
  'organization.read', 'organization.create', 'organization.update', 'organization.changes.approve', 'employees.create',
  'recruiting.read', 'recruiting.create', 'recruiting.update', 'recruiting.offer',
  'workflows.templates.read', 'workflows.templates.manage',
]);

// Only handlers with an explicit safe projection may accept a scoped read grant.
const scopedOrganizationReads = new Set([
  'OrganizationTypeRulesController.list',
  'JobProfileController.list', 'JobProfileController.versions', 'JobProfileController.bindings', 'JdDraftController.list', 'CompetencyController.list',
  'PeopleController.listOrgUnits', 'PeopleController.listPositions', 'OrganizationWorkspaceController.list', 'EmploymentController.listJobs',
  'OrgChartController.chart', 'OrganizationTemporalController.snapshot', 'OrganizationTemporalController.changes', 'OrganizationTemporalController.history', 'OrganizationTemporalController.events',
  'OrganizationCatalogController.catalog', 'OrganizationCatalogController.jdVersions', 'OrganizationCatalogController.leaders',
]);

const scopedOrganizationWrites = new Set([
  'OrganizationCatalogController.bindLeader', 'OrganizationCatalogController.addMember',
  'OrganizationCatalogController.assignJD', 'OrganizationCatalogController.endJD',
  'OrganizationCatalogController.endLeader', 'OrganizationCatalogController.endMember',
  'PeopleController.createOrgUnit', 'PeopleController.createPosition', 'PeopleController.updatePosition',
  'DepartmentManagementController.create', 'DepartmentManagementController.import',
  'OrganizationTemporalController.create', 'OrganizationTemporalController.update',
  'OrganizationTemporalController.submit', 'OrganizationTemporalController.withdraw',
  'OrganizationTemporalController.approve', 'OrganizationTemporalController.reject',
]);

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const authenticatedOnly = this.reflector.getAllAndOverride<boolean>(AUTHENTICATED_ONLY, [context.getHandler(), context.getClass()]);
    if (authenticatedOnly) return true;

    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS, [context.getHandler(), context.getClass()]);
    if (!required?.length) throw new ForbiddenException('Route is missing an explicit permission declaration');

    const request = context.switchToHttp().getRequest<{ actor?: ActorContext }>();
    const granted = new Set(request.actor?.permissionCodes ?? []);
    if (!required.every((permission) => granted.has(permission))) throw new ForbiddenException('Required permission is missing');
    for (const permission of required) {
      const scopedRead = permission === 'organization.read' && scopedOrganizationReads.has(`${context.getClass()?.name}.${context.getHandler()?.name}`);
      const scopedWrite = ['organization.create','organization.update','organization.changes.approve'].includes(permission) && scopedOrganizationWrites.has(`${context.getClass()?.name}.${context.getHandler()?.name}`);
      if (((tenantOnlyActions.has(permission) && !scopedRead && !scopedWrite) || permission.startsWith('rbac.')) &&
          !rolesForPermission(request.actor?.roles ?? [], permission).some(role => role.dataScope === 'TENANT')) {
        throw new ForbiddenException('This endpoint currently requires a tenant-wide grant for this action');
      }
    }
    return true;
  }
}
