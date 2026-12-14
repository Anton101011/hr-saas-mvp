import { Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { PrismaService } from '../prisma.service';
import { ActorContext, ActorRole } from './auth.types';
import { isEffectiveAt, mappingAllowsAssignment } from '../platform/authorization-policy';

export function authorizationAvailability(user: { status?: string; employee?: { status: string } | null }) {
  if (user.status !== undefined && user.status !== 'ACTIVE') return { available: false, reason: 'ACCOUNT_INACTIVE' };
  if (user.employee && ['SEPARATED', 'CANCELLED', 'SUSPENDED'].includes(user.employee.status)) return { available: false, reason: 'EMPLOYMENT_UNAVAILABLE' };
  return { available: true, reason: null };
}

type FieldPolicy = { resource: string; field: string; readMode: string; editable: boolean };
type SourceRole = { id: string; code: string; name: string; version: number; active: boolean; dataScope: string; permissionCodes: string[]; orgUnitIds: string[]; fieldPolicies: FieldPolicy[] };
type SourceMapping = { id: string; assignmentKinds: string[]; validFrom: string; validTo: string | null; cancelledAt: string | null; role: SourceRole };
type SourceAssignment = { id: string; kind: string; positionId: string; orgUnitId: string; validFrom: string; validTo: string | null; mappings: SourceMapping[] };
type AuthorizationSource = { id: string; displayName: string; employeeId: string | null; orgUnitId: string | null; employeeStatus: string | null; roles: SourceRole[]; assignments: SourceAssignment[] };

function roleContext(role: SourceRole): Pick<ActorRole, 'code' | 'dataScope' | 'permissionCodes' | 'roleId' | 'roleName' | 'roleVersion' | 'fieldPolicies'> {
  return { code: role.code, dataScope: role.dataScope, permissionCodes: role.permissionCodes, roleId: role.id, roleName: role.name, roleVersion: role.version, fieldPolicies: role.fieldPolicies ?? [] };
}

@Injectable()
export class CurrentAuthorizationResolver {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(tenantId: string, userId: string, now = new Date()): Promise<ActorContext> {
    const user = await this.load(tenantId, userId, now);
    if (!user) throw new UnauthorizedException('User is inactive or no longer exists');
    if (!authorizationAvailability({ employee: user.employeeStatus ? { status: user.employeeStatus } : null }).available) throw new UnauthorizedException('Employment is unavailable for sign-in');

    const roles: ActorRole[] = user.roles.filter(role => role.active !== false).map(role => ({ ...roleContext(role), orgUnitIds: role.orgUnitIds, source: 'DIRECT', sourceId: role.id }));
    for (const assignment of user.assignments) {
      for (const mapping of assignment.mappings) {
        const { role } = mapping, mappedFrom = new Date(mapping.validFrom), mappedTo = mapping.validTo ? new Date(mapping.validTo) : null;
        if (role.active === false || !mappingAllowsAssignment(mapping.assignmentKinds, assignment.kind)) continue;
        // Default position roles cannot introduce global or unrelated org scopes.
        if (mapping.cancelledAt || !isEffectiveAt(mappedFrom, mappedTo, now) || !['SELF', 'ORG_SUBTREE'].includes(role.dataScope)) continue;
        if (role.permissionCodes.some(code => code.startsWith('rbac.') || code === 'workflows.templates.manage')) continue;
        const ends = [assignment.validTo, mapping.validTo].flatMap(end => end ? [new Date(end).getTime()] : []);
        roles.push({
          ...roleContext(role),
          orgUnitIds: role.dataScope === 'ORG_SUBTREE' ? [assignment.orgUnitId] : [],
          mappingId: mapping.id, positionId: assignment.positionId, assignmentId: assignment.id,
          validFrom: new Date(Math.max(new Date(assignment.validFrom).getTime(), mappedFrom.getTime())).toISOString(),
          validTo: ends.length ? new Date(Math.min(...ends)).toISOString() : null,
          source: 'POSITION',
          sourceId: assignment.id,
        });
      }
    }
    const permissionCodes = [...new Set(roles.flatMap(({ permissionCodes }) => permissionCodes))];
    return {
      userId: user.id,
      tenantId,
      displayName: user.displayName,
      employeeId: user.employeeId,
      orgUnitId: user.assignments.find(({ kind }) => kind === 'PRIMARY')?.orgUnitId ?? user.orgUnitId,
      permissionCodes,
      roles,
    };
  }

  /** Account, direct roles and effective assignments with their mapped roles, read as one consistent statement. */
  private async load(tenantId: string, userId: string, now: Date): Promise<AuthorizationSource | undefined> {
    const role = Prisma.sql`json_build_object('id', r.id, 'code', r.code, 'name', r.name, 'version', r.version, 'active', r.active, 'dataScope', r."dataScope",
      'permissionCodes', (SELECT COALESCE(json_agg(p."permissionCode" ORDER BY p."permissionCode"), '[]') FROM "RolePermission" p WHERE p."tenantId" = r."tenantId" AND p."roleId" = r.id),
      'orgUnitIds', (SELECT COALESCE(json_agg(s."orgUnitId"), '[]') FROM "RoleOrgScope" s WHERE s."tenantId" = r."tenantId" AND s."roleId" = r.id),
      'fieldPolicies', (SELECT COALESCE(json_agg(json_build_object('resource', f.resource, 'field', f.field, 'readMode', f."readMode", 'editable', f.editable)), '[]') FROM "RoleFieldPolicy" f WHERE f."tenantId" = r."tenantId" AND f."roleId" = r.id))`;
    const effective = (table: string): Prisma.Sql => Prisma.sql`${Prisma.raw(table)}."validFrom" <= ${now}::timestamptz AND (${Prisma.raw(table)}."validTo" IS NULL OR ${Prisma.raw(table)}."validTo" > ${now}::timestamptz)`;
    const [source] = await this.prisma.$queryRaw<AuthorizationSource[]>`
      SELECT u.id, u."displayName", e.id AS "employeeId", e."orgUnitId", e.status::text AS "employeeStatus",
        (SELECT COALESCE(json_agg(${role} ORDER BY r.id), '[]') FROM "UserRole" ur JOIN "Role" r ON r."tenantId" = ur."tenantId" AND r.id = ur."roleId" WHERE ur."tenantId" = u."tenantId" AND ur."userId" = u.id) AS roles,
        (SELECT COALESCE(json_agg(json_build_object('id', a.id, 'kind', a.kind, 'positionId', a."positionId", 'orgUnitId', v."orgUnitId", 'validFrom', a."validFrom", 'validTo', a."validTo",
            'mappings', (SELECT COALESCE(json_agg(json_build_object('id', m.id, 'assignmentKinds', m."assignmentKinds", 'validFrom', m."validFrom", 'validTo', m."validTo", 'cancelledAt', m."cancelledAt", 'role', ${role}) ORDER BY m.id), '[]')
              FROM "PositionRoleMapping" m JOIN "Role" r ON r."tenantId" = m."tenantId" AND r.id = m."roleId" WHERE m."tenantId" = a."tenantId" AND m."positionId" = a."positionId")) ORDER BY a.id), '[]')
          FROM "EmploymentAssignment" a
          JOIN "PositionVersion" v ON v."tenantId" = a."tenantId" AND v."positionId" = a."positionId" AND v.active AND ${effective('v')}
          JOIN "OrgUnitVersion" o ON o."tenantId" = v."tenantId" AND o."orgUnitId" = v."orgUnitId" AND o."recordedTo" IS NULL AND o.active AND ${effective('o')}
          WHERE a."tenantId" = e."tenantId" AND a."employeeId" = e.id AND a."cancelledAt" IS NULL AND e.status IN ('ACTIVE', 'PENDING_EXIT') AND ${effective('a')}) AS assignments
      FROM "User" u LEFT JOIN "Employee" e ON e."tenantId" = u."tenantId" AND e."userId" = u.id
      WHERE u."tenantId" = ${tenantId}::uuid AND u.id = ${userId}::uuid AND u.status = 'ACTIVE'`;
    return source;
  }
}
