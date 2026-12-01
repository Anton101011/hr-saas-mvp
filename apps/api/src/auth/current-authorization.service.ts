import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { PrismaService } from '../prisma.service';
import { ActorContext } from './auth.types';
import { authorizationAvailability, CurrentAuthorizationResolver } from './current-authorization.resolver';

const userActions = ['user.roles.assign'];
const roleActions = ['role.create', 'role.update', 'role.enable', 'role.disable', 'role.delete'];
const mappingActions = ['position.role.map', 'mapping.end'];
const assignmentActions = ['assignment.create', 'assignment.end'];
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
const uuidStrings = (value: unknown): value is string[] => strings(value) && value.every(item => isUUID(item));
function payload(summary: string): Record<string, unknown> | null {
  try { const value = JSON.parse(summary); return value && typeof value === 'object' && !Array.isArray(value) ? value : null; } catch { return null; }
}
function roleView(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.version !== 'number' || !strings(row.permissionCodes) || typeof row.dataScope !== 'string' || !strings(row.orgUnitIds)) return null;
  return { version: row.version, permissionCodes: row.permissionCodes, dataScope: row.dataScope, orgUnitIds: row.orgUnitIds,
    ...(Array.isArray(row.fieldPolicies) ? { fieldPolicies: row.fieldPolicies.flatMap(value => {
      if (!value || typeof value !== 'object') return [];
      const field = value as Record<string, unknown>;
      if (field.resource !== 'employee' || !['email', 'phone'].includes(String(field.field)) || !['HIDDEN', 'MASKED', 'FULL'].includes(String(field.readMode)) || typeof field.editable !== 'boolean') return [];
      return [{ resource: field.resource, field: field.field, readMode: field.readMode, editable: field.editable }];
    }) } : {}), ...(typeof row.active === 'boolean' ? { active: row.active } : {}) };
}
function eventDetails(action: string, row: Record<string, unknown> | null) {
  if (!row) return null;
  if (action === 'user.roles.assign' && uuidStrings(row.before) && uuidStrings(row.after) && typeof row.version === 'number') return { beforeRoleIds: row.before, afterRoleIds: row.after, version: row.version };
  if (roleActions.includes(action)) {
    const before = roleView(row.before), after = roleView(row.after);
    if (before || after) return { before, after };
    if (action === 'role.delete' && typeof row.version === 'number') return { version: row.version };
  }
  if (mappingActions.includes(action) || assignmentActions.includes(action)) {
    const source = row.after && typeof row.after === 'object' ? row.after as Record<string, unknown> : row;
    if (typeof source.validFrom === 'string' && (source.validTo === null || typeof source.validTo === 'string')) return {
      ...(typeof source.roleId === 'string' ? { roleId: source.roleId } : {}),
      ...(typeof source.positionId === 'string' ? { positionId: source.positionId } : {}),
      validFrom: source.validFrom, validTo: source.validTo,
      ...(strings(source.assignmentKinds) ? { assignmentKinds: source.assignmentKinds } : {}),
      ...(typeof source.kind === 'string' ? { assignmentKind: source.kind } : {}),
    };
  }
  return null;
}

@Injectable()
export class CurrentAuthorizationService {
  constructor(private readonly prisma: PrismaService, private readonly resolver: CurrentAuthorizationResolver) {}

  private authorize(actor: ActorContext, userId: string) {
    if (userId !== actor.userId && !actor.roles.some(role => role.dataScope === 'TENANT' && role.permissionCodes.includes('rbac.users.read'))) throw new ForbiddenException('A tenant-wide account-read grant is required');
  }

  async current(actor: ActorContext, userId = actor.userId) {
    this.authorize(actor, userId);
    const user = await this.prisma.user.findFirst({ where: { tenantId: actor.tenantId, id: userId }, select: { id: true, displayName: true, status: true, employee: { select: { id: true, orgUnitId: true, status: true } } } });
    if (!user) throw new NotFoundException('User not found');
    const now = new Date();
    const availability = authorizationAvailability(user);
    const resolved: ActorContext = availability.available ? await this.resolver.resolve(actor.tenantId, userId, now) : { userId: user.id, tenantId: actor.tenantId, displayName: user.displayName, employeeId: user.employee?.id ?? null, orgUnitId: user.employee?.orgUnitId ?? null, roles: [], permissionCodes: [] };
    return {
      user: { id: resolved.userId, displayName: resolved.displayName, employeeId: resolved.employeeId, orgUnitId: resolved.orgUnitId },
      evaluatedAt: now.toISOString(), historicalReconstruction: false, availability,
      permissionCodes: resolved.permissionCodes,
      grants: resolved.roles.map(({ code, ...grant }) => ({ roleCode: code, ...grant, fieldPolicies: grant.fieldPolicies ?? [] })),
      approvalEligibility: 'DETERMINED_BY_WORKFLOW_ROUTING_AND_TASK',
    };
  }

  async events(actor: ActorContext, userId = actor.userId, page = 1, pageSize = 20) {
    this.authorize(actor, userId);
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 || !Number.isSafeInteger((page - 1) * pageSize)) throw new BadRequestException('Invalid pagination');
    const user = await this.prisma.user.findFirst({ where: { tenantId: actor.tenantId, id: userId }, select: { id: true, status: true, employee: { select: { status: true } }, roleAssignments: { select: { roleId: true } } } });
    if (!user) throw new NotFoundException('User not found');
    const current = authorizationAvailability(user).available ? await this.resolver.resolve(actor.tenantId, userId) : { roles: [] as ActorContext['roles'] };
    // A bounded history lookup also associates roles removed from this account.
    // Coverage remains UNKNOWN; these events are not historical grant snapshots.
    const history = await this.prisma.auditLog.findMany({ where: { tenantId: actor.tenantId, resourceType: 'user', resourceId: userId, action: 'user.roles.assign' }, select: { summary: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1000 });
    const roleIds = new Set([...user.roleAssignments.map(item => item.roleId), ...current.roles.flatMap(role => role.roleId ? [role.roleId] : [])]);
    for (const event of history) {
      const row = payload(event.summary);
      if (row && uuidStrings(row.before) && uuidStrings(row.after) && typeof row.version === 'number') for (const id of [...row.before, ...row.after]) roleIds.add(id);
    }
    const mappingIds = new Set(current.roles.flatMap(role => role.mappingId ? [role.mappingId] : []));
    const assignmentIds = new Set(current.roles.flatMap(role => role.assignmentId ? [role.assignmentId] : []));
    const related = (row: { action: string; resourceType: string; resourceId: string }) =>
      (row.resourceType === 'user' && row.resourceId === userId && userActions.includes(row.action)) ||
      (row.resourceType === 'role' && roleIds.has(row.resourceId) && roleActions.includes(row.action)) ||
      (['position_role_mapping', 'mapping'].includes(row.resourceType) && mappingIds.has(row.resourceId) && mappingActions.includes(row.action)) ||
      (['employment_assignment', 'assignment'].includes(row.resourceType) && assignmentIds.has(row.resourceId) && assignmentActions.includes(row.action));
    const rows = await this.prisma.auditLog.findMany({
      where: { tenantId: actor.tenantId, OR: [
        { resourceType: 'user', resourceId: userId, action: { in: userActions } },
        { resourceType: 'role', resourceId: { in: [...roleIds] }, action: { in: roleActions } },
        { resourceType: { in: ['position_role_mapping', 'mapping'] }, resourceId: { in: [...mappingIds] }, action: { in: mappingActions } },
        { resourceType: { in: ['employment_assignment', 'assignment'] }, resourceId: { in: [...assignmentIds] }, action: { in: assignmentActions } },
      ] },
      select: { id: true, action: true, resourceType: true, resourceId: true, createdAt: true, summary: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize + 1,
    });
    return { userId, page, pageSize, hasMore: rows.length > pageSize, historicalReconstruction: false, coverage: 'UNKNOWN',
      items: rows.slice(0, pageSize).filter(related).map(row => {
        const details = eventDetails(row.action, payload(row.summary));
        return { id: row.id, action: row.action, resourceType: row.resourceType, resourceId: row.resourceId, createdAt: row.createdAt,
          verification: details ? 'STRUCTURED_EVENT' : 'LEGACY_UNVERIFIED', ...(details ? { details } : {}) };
      }),
    };
  }
}
