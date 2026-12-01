import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { ActorContext, ActorRole } from './auth.types';
import { isEffectiveAt, mappingAllowsAssignment } from '../platform/authorization-policy';
import { effectiveAt } from '../platform/position-ledger.service';

export function authorizationAvailability(user: { status?: string; employee?: { status: string } | null }) {
  if (user.status !== undefined && user.status !== 'ACTIVE') return { available: false, reason: 'ACCOUNT_INACTIVE' };
  if (user.employee && ['SEPARATED', 'CANCELLED', 'SUSPENDED'].includes(user.employee.status)) return { available: false, reason: 'EMPLOYMENT_UNAVAILABLE' };
  return { available: true, reason: null };
}

@Injectable()
export class CurrentAuthorizationResolver {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(tenantId: string, userId: string, now = new Date()): Promise<ActorContext> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId: tenantId, status: 'ACTIVE' },
      include: {
        employee: { select: { id: true, orgUnitId: true, status: true } },
        roleAssignments: {
          include: {
            role: {
              include: {
                permissions: { include: { permission: true } },
                fieldPolicies: true,
                orgScopes: { select: { orgUnitId: true } },
              },
            },
          },
        },
      },
    });
    if (!user) throw new UnauthorizedException('User is inactive or no longer exists');
    if (!authorizationAvailability(user).available) throw new UnauthorizedException('Employment is unavailable for sign-in');

    const assignments = user.employee ? await this.prisma.employmentAssignment.findMany({
      where: {
        tenantId: user.tenantId,
        employeeId: user.employee.id,
        cancelledAt: null,
        employee: { status: { in: ['ACTIVE', 'PENDING_EXIT'] } },
        validFrom: { lte: now },
        OR: [{ validTo: null }, { validTo: { gt: now } }],
        position: { versions: { some: { active: true, ...effectiveAt(now) } } },
      },
      include: { position: { include: { versions: { where: { active: true, ...effectiveAt(now) } }, roleMappings: { include: { role: { include: { permissions: true, fieldPolicies: true } } } } } } },
    }) : [];
    const activeOrganizations = assignments.length ? await this.prisma.orgUnitVersion.findMany({ where: { tenantId: user.tenantId, recordedTo: null, active: true, ...effectiveAt(now) }, select: { orgUnitId: true } }) : [];
    const orgIds = new Set(activeOrganizations.map(o => o.orgUnitId));
    const effectiveAssignments = assignments.filter(a => a.position.versions.length && orgIds.has(a.position.versions[0].orgUnitId));
    const roles: ActorRole[] = user.roleAssignments.filter(({ role }) => role.active !== false).map(({ role }) => ({
      code: role.code,
      dataScope: role.dataScope,
      orgUnitIds: role.orgScopes.map(({ orgUnitId }) => orgUnitId),
      permissionCodes: role.permissions.map(({ permissionCode }) => permissionCode),
      roleId: role.id, roleName: role.name, roleVersion: role.version,
      fieldPolicies: (role.fieldPolicies ?? []).map(({ resource, field, readMode, editable }) => ({ resource, field, readMode, editable })),
      source: 'DIRECT',
      sourceId: role.id,
    }));
    for (const assignment of effectiveAssignments) {
      for (const mapping of assignment.position.roleMappings) {
        if (mapping.role.active === false) continue;
        if (!mappingAllowsAssignment(mapping.assignmentKinds, assignment.kind)) continue;
        // Default position roles cannot introduce global or unrelated org scopes.
        if (mapping.cancelledAt || !isEffectiveAt(mapping.validFrom, mapping.validTo, now) || !['SELF', 'ORG_SUBTREE'].includes(mapping.role.dataScope)) continue;
        if (mapping.role.permissions.some(({ permissionCode }) => permissionCode.startsWith('rbac.') || permissionCode === 'workflows.templates.manage')) continue;
        roles.push({
          code: mapping.role.code,
          dataScope: mapping.role.dataScope,
          orgUnitIds: mapping.role.dataScope === 'ORG_SUBTREE' ? [assignment.position.versions[0].orgUnitId] : [],
          permissionCodes: mapping.role.permissions.map(({ permissionCode }) => permissionCode),
          roleId: mapping.role.id, roleName: mapping.role.name, roleVersion: mapping.role.version,
          mappingId: mapping.id, positionId: assignment.positionId, assignmentId: assignment.id,
          validFrom: new Date(Math.max(assignment.validFrom.getTime(), mapping.validFrom.getTime())).toISOString(),
          validTo: assignment.validTo || mapping.validTo ? new Date(Math.min(assignment.validTo?.getTime() ?? Infinity, mapping.validTo?.getTime() ?? Infinity)).toISOString() : null,
          fieldPolicies: (mapping.role.fieldPolicies ?? []).map(({ resource, field, readMode, editable }) => ({ resource, field, readMode, editable })),
          source: 'POSITION',
          sourceId: assignment.id,
        });
      }
    }
    const permissionCodes = [...new Set(roles.flatMap(({ permissionCodes }) => permissionCodes))];
    return {
      userId: user.id,
      tenantId: user.tenantId,
      displayName: user.displayName,
      employeeId: user.employee?.id ?? null,
      orgUnitId: effectiveAssignments.find(({ kind }) => kind === 'PRIMARY')?.position.versions[0].orgUnitId ?? user.employee?.orgUnitId ?? null,
      permissionCodes,
      roles,
    };
  }
}
