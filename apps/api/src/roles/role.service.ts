import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isEffectiveAt, mappingAllowsAssignment } from '../platform/authorization-policy';
import { effectiveAt } from '../platform/position-ledger.service';
import { DataScope, Prisma } from '@northstar/database';
import { PrismaService } from '../prisma.service';
import { ActorContext } from '../auth/auth.types';
import { AccountLookupQuery, AssignRolesDto, CreateRoleDto, DeleteRoleDto, UpdateRoleDto, RoleStateDto } from './role.dto';
import { initialEmployeeFieldPolicies } from '../platform/employee-field-policy';
const definitionInclude = { permissions: true, orgScopes: true, fieldPolicies: true, _count: { select: { assignments: true, positionMappings: true, workflowSteps: true } } } as const;
type RoleDefinition = Prisma.RoleGetPayload<{ include: typeof definitionInclude }>;
@Injectable()
export class RoleService {
  constructor(private readonly prisma: PrismaService) {}
  private async requireOtherAdministrator(tx: Prisma.TransactionClient, tenantId: string, excluded: { roleId?: string; userId?: string }) {
    const count = await tx.user.count({ where: { tenantId, status: 'ACTIVE', ...(excluded.userId ? { id: { not: excluded.userId } } : {}),
      OR: [{ employee: null }, { employee: { status: { notIn: ['SUSPENDED', 'SEPARATED', 'CANCELLED'] } } }],
      roleAssignments: { some: { ...(excluded.roleId ? { roleId: { not: excluded.roleId } } : {}), role: { active: true, dataScope: 'TENANT', permissions: { some: { permissionCode: 'rbac.users.assign_roles' } } } } },
    } });
    if (!count) throw new ConflictException('The last available workspace administrator cannot be removed');
  }
  private view(role: RoleDefinition) {
    return { id: role.id, code: role.code, name: role.name, version: role.version, isSystem: role.isSystem, active: role.active !== false, dataScope: role.dataScope,
      permissionCodes: role.permissions.map(item => item.permissionCode), orgUnitIds: role.orgScopes.map(item => item.orgUnitId), references: role._count,
      fieldPolicies: (role.fieldPolicies ?? []).map(({ resource, field, readMode, editable }) => ({ resource, field, readMode, editable })) };
  }
  async list(tenantId: string) {
    return (await this.prisma.role.findMany({ where: { tenantId }, include: definitionInclude, orderBy: [{ isSystem: 'desc' }, { name: 'asc' }] })).map(role => this.view(role));
  }
  async get(tenantId: string, id: string) {
    const role = await this.prisma.role.findFirst({ where: { tenantId, id }, include: definitionInclude });
    if (!role) throw new NotFoundException('Role not found');
    return this.view(role);
  }
  async impact(tenantId: string, id: string) {
    return this.prisma.$transaction(tx => this.preview(tx, tenantId, id), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  private async preview(tx: Prisma.TransactionClient, tenantId: string, id: string) {
    const role = await tx.role.findFirst({ where: { tenantId, id }, include: definitionInclude });
    if (!role) throw new NotFoundException('Role not found');
    const now = new Date();
    const [users, assignments, organizations, steps] = await Promise.all([
      tx.user.findMany({ where: { tenantId, roleAssignments: { some: { roleId: id } } }, select: { id: true, displayName: true, status: true, employee: { select: { employeeNo: true, status: true } } }, orderBy: { id: 'asc' } }),
      tx.employmentAssignment.findMany({ where: { tenantId, cancelledAt: null, validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }], employee: { status: { in: ['ACTIVE', 'PENDING_EXIT'] }, user: { status: 'ACTIVE' } }, position: { roleMappings: { some: { roleId: id, cancelledAt: null } }, versions: { some: { active: true, ...effectiveAt(now) } } } }, include: { employee: { select: { employeeNo: true, user: { select: { id: true, displayName: true } } } }, position: { include: { roleMappings: { where: { roleId: id } }, versions: { where: { active: true, ...effectiveAt(now) } } } } }, orderBy: { id: 'asc' } }),
      tx.orgUnitVersion.findMany({ where: { tenantId, recordedTo: null, active: true, ...effectiveAt(now) }, select: { orgUnitId: true } }),
      tx.workflowTemplateStep.findMany({ where: { approverRoleId: id, template: { tenantId } }, include: { template: true }, orderBy: { id: 'asc' } }),
    ]);
    const orgIds = new Set(organizations.map(item => item.orgUnitId));
    const directUsers = users.map(user => ({ userId: user.id, displayName: user.displayName, employeeNo: user.employee?.employeeNo ?? null, status: user.status }));
    const derivedUsers = assignments.filter(item => item.employee.user && item.position.versions[0] && orgIds.has(item.position.versions[0].orgUnitId) && ['SELF', 'ORG_SUBTREE'].includes(role.dataScope) && !role.permissions.some(permission => permission.permissionCode.startsWith('rbac.') || permission.permissionCode === 'workflows.templates.manage') && item.position.roleMappings.some(mapping => !mapping.cancelledAt && isEffectiveAt(mapping.validFrom, mapping.validTo, now) && mappingAllowsAssignment(mapping.assignmentKinds, item.kind))).map(item => ({ userId: item.employee.user!.id, displayName: item.employee.user!.displayName, employeeNo: item.employee.employeeNo, assignmentId: item.id, positionId: item.positionId, orgUnitId: item.position.versions[0].orgUnitId, kind: item.kind }));
    const workflowReferences = steps.map(step => ({ stepId: step.id, templateId: step.templateId, name: step.template.name, active: step.template.active, version: step.template.version, stepOrder: step.stepOrder }));
    const userIds = [...new Set([...directUsers, ...derivedUsers].map(user => user.userId))].sort();
    const pendingTasks = await tx.workflowTask.findMany({ where: { tenantId, status: 'PENDING', OR: [{ assigneeUserId: { in: userIds } }, ...steps.map(step => ({ stepOrder: step.stepOrder, instance: { templateId: step.templateId } }))] }, select: { id: true, instanceId: true, assigneeUserId: true, stepOrder: true }, orderBy: { id: 'asc' } });
    const impact = { roleId: id, version: role.version, active: role.active !== false, permissionCodes: role.permissions.map(item => item.permissionCode).sort(), dataScope: role.dataScope, orgUnitIds: role.orgScopes.map(item => item.orgUnitId).sort(), directUsers, derivedUsers, workflowReferences, pendingTasks };
    return { ...impact, impactToken: createHash('sha256').update(JSON.stringify({ impact, directEmployment: users.map(user => ({ id: user.id, employeeStatus: user.employee?.status ?? null })), assignmentSources: assignments.map(item => ({ id: item.id, validFrom: item.validFrom, validTo: item.validTo, mappings: item.position.roleMappings.map(mapping => ({ id: mapping.id, assignmentKinds: mapping.assignmentKinds, validFrom: mapping.validFrom, validTo: mapping.validTo, cancelledAt: mapping.cancelledAt })).sort((a, b) => a.id.localeCompare(b.id)) })) })).digest('hex') };
  }
  async setState(actor: ActorContext, id: string, input: RoleStateDto) {
    return this.prisma.$transaction(async tx => {
      const before = await tx.role.findFirst({ where: { tenantId: actor.tenantId, id }, include: definitionInclude });
      if (!before) throw new NotFoundException('Role not found');
      if (!input.active && before.isSystem) throw new ConflictException('System roles cannot be disabled');
      if (before.version !== input.expectedVersion) throw new ConflictException('Role changed; reload impact before changing state');
      if (!input.reason?.trim()) throw new BadRequestException('A reason is required');
      const impact = await this.preview(tx, actor.tenantId, id);
      if (!input.impactToken || impact.impactToken !== input.impactToken) throw new ConflictException('Role impact changed; refresh the impact preview and confirm again');
      if (input.active) await this.validate(tx, actor.tenantId, { dataScope: before.dataScope, permissionCodes: impact.permissionCodes, orgUnitIds: impact.orgUnitIds });
      if (!input.active && before.dataScope === 'TENANT' && before.permissions.some(permission => permission.permissionCode === 'rbac.users.assign_roles')) {
        await this.requireOtherAdministrator(tx, actor.tenantId, { roleId: id });
      }
      const claimed = await tx.role.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion }, data: { active: input.active, version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Role changed; reload impact before changing state');
      const after = await tx.role.findUniqueOrThrow({ where: { id }, include: definitionInclude });
      await this.audit(tx, actor, input.active ? 'role.enable' : 'role.disable', id, { before: this.view(before), after: this.view(after), reason: input.reason.trim(), impact });
      return this.view(after);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  listAccounts(tenantId: string, query: AccountLookupQuery) {
    const search = query.q?.trim();
    return this.prisma.user.findMany({
      where: { tenantId, status: 'ACTIVE', AND: [
        { OR: [{ employee: null }, { employee: { status: { notIn: ['SUSPENDED', 'SEPARATED', 'CANCELLED'] } } }] },
        ...(search ? [{ OR: [{ displayName: { contains: search, mode: 'insensitive' as const } }, { email: { contains: search, mode: 'insensitive' as const } }] }] : []),
      ] }, select: { id: true, displayName: true, email: true }, orderBy: [{ displayName: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize,
    });
  }
  permissionCatalog() { return this.prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { code: 'asc' }] }); }
  private async validate(tx: Prisma.TransactionClient, tenantId: string, input: Pick<CreateRoleDto, 'dataScope' | 'permissionCodes' | 'orgUnitIds' | 'fieldPolicies'>) {
    if (input.fieldPolicies !== undefined) {
      if (!Array.isArray(input.fieldPolicies) || input.fieldPolicies.length !== 2) throw new BadRequestException('Field policies must contain email and phone exactly once');
      const keys = new Set<string>();
      for (const policy of input.fieldPolicies) {
        if (!policy || (policy.resource !== undefined && policy.resource !== 'employee') || !['email', 'phone'].includes(policy.field) || !['HIDDEN', 'MASKED', 'FULL'].includes(policy.readMode) || typeof policy.editable !== 'boolean') throw new BadRequestException('Unknown or invalid employee field policy');
        const key = `employee:${policy.field}`;
        if (keys.has(key)) throw new BadRequestException('Duplicate employee field policy');
        keys.add(key);
      }
    }
    const ids = input.orgUnitIds ?? [];
    if (input.dataScope === DataScope.SELECTED_ORGS && !ids.length) throw new BadRequestException('Selected organization scope requires an organization');
    if (![DataScope.SELECTED_ORGS, DataScope.ORG_SUBTREE].includes(input.dataScope as 'SELECTED_ORGS' | 'ORG_SUBTREE') && ids.length) throw new BadRequestException('Organization roots only apply to selected/subtree scope');
    const [permissions, units] = await Promise.all([
      tx.permission.count({ where: { code: { in: input.permissionCodes } } }),
      tx.orgUnit.count({ where: { tenantId, id: { in: ids } } }),
    ]);
    if (permissions !== input.permissionCodes.length) throw new BadRequestException('Unknown permission code');
    if (units !== ids.length) throw new BadRequestException('Unknown organization in role scope');
  }
  async create(actor: ActorContext, input: CreateRoleDto) {
    return this.prisma.$transaction(async tx => {
      await this.validate(tx, actor.tenantId, input);
      const role = await tx.role.create({ data: { tenantId: actor.tenantId, code: input.code.trim().toLowerCase(), name: input.name.trim(), dataScope: input.dataScope,
        permissions: { create: input.permissionCodes.map(permissionCode => ({ permissionCode })) },
        fieldPolicies: { create: (input.fieldPolicies ?? initialEmployeeFieldPolicies(input.permissionCodes)).map(policy => ({ resource: 'employee', field: policy.field, readMode: policy.readMode, editable: policy.editable })) },
        orgScopes: { create: (input.orgUnitIds ?? []).map(orgUnitId => ({ orgUnitId })) } }, include: definitionInclude });
      await this.audit(tx, actor, 'role.create', role.id, { after: this.view(role) });
      return this.view(role);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async update(actor: ActorContext, id: string, input: UpdateRoleDto) {
    return this.prisma.$transaction(async tx => {
      const before = await tx.role.findFirst({ where: { tenantId: actor.tenantId, id }, include: definitionInclude });
      if (!before) throw new NotFoundException('Role not found');
      if (before.isSystem) throw new ConflictException('System roles are protected; create a custom role');
      if (before.version !== input.expectedVersion) throw new ConflictException('Role changed; reload before saving');
      await this.validate(tx, actor.tenantId, input);
      if (before.active !== false && before.dataScope === 'TENANT' && before.permissions.some(p => p.permissionCode === 'rbac.users.assign_roles') &&
          (input.dataScope !== 'TENANT' || !input.permissionCodes.includes('rbac.users.assign_roles'))) {
        await this.requireOtherAdministrator(tx, actor.tenantId, { roleId: id });
      }
      const mapped = await tx.positionRoleMapping.count({ where: { tenantId: actor.tenantId, roleId: id, cancelledAt: null, OR: [{ validTo: null }, { validTo: { gt: new Date() } }] } });
      if (mapped && (!['SELF', 'ORG_SUBTREE'].includes(input.dataScope) || input.permissionCodes.some(code => code.startsWith('rbac.') || code === 'workflows.templates.manage'))) throw new ConflictException('Position-mapped roles cannot grant tenant or security administration access');
      const claimed = await tx.role.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion }, data: { name: input.name.trim(), dataScope: input.dataScope, version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Role changed; reload before saving');
      await tx.rolePermission.deleteMany({ where: { tenantId: actor.tenantId, roleId: id } });
      await tx.roleOrgScope.deleteMany({ where: { tenantId: actor.tenantId, roleId: id } });
      if (input.permissionCodes.length) await tx.rolePermission.createMany({ data: input.permissionCodes.map(permissionCode => ({ tenantId: actor.tenantId, roleId: id, permissionCode })) });
      if (input.orgUnitIds?.length) await tx.roleOrgScope.createMany({ data: input.orgUnitIds.map(orgUnitId => ({ tenantId: actor.tenantId, roleId: id, orgUnitId })) });
      if (input.fieldPolicies !== undefined || !(before.fieldPolicies?.length)) {
        const policies = input.fieldPolicies ?? initialEmployeeFieldPolicies(input.permissionCodes);
        await tx.roleFieldPolicy.deleteMany({ where: { tenantId: actor.tenantId, roleId: id } });
        await tx.roleFieldPolicy.createMany({ data: policies.map(policy => ({ tenantId: actor.tenantId, roleId: id, resource: 'employee', field: policy.field, readMode: policy.readMode, editable: policy.editable })) });
      }
      const after = await tx.role.findUniqueOrThrow({ where: { id }, include: definitionInclude });
      await this.audit(tx, actor, 'role.update', id, { before: this.view(before), after: this.view(after) });
      return this.view(after);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async remove(actor: ActorContext, id: string, input: DeleteRoleDto) {
    return this.prisma.$transaction(async tx => {
      const role = await tx.role.findFirst({ where: { tenantId: actor.tenantId, id }, include: { _count: { select: { assignments: true, positionMappings: true, workflowSteps: true } } } });
      if (!role) throw new NotFoundException('Role not found');
      if (role.isSystem) throw new ConflictException('System roles cannot be deleted');
      if (role.version !== input.expectedVersion) throw new ConflictException('Role changed; reload before deleting');
      if (Object.values(role._count).some(count => count > 0)) throw new ConflictException('Role is referenced by users, positions or workflow history; remove live assignments or clear permissions instead');
      await tx.rolePermission.deleteMany({ where: { tenantId: actor.tenantId, roleId: id } });
      await tx.roleOrgScope.deleteMany({ where: { tenantId: actor.tenantId, roleId: id } });
      await tx.roleFieldPolicy.deleteMany({ where: { tenantId: actor.tenantId, roleId: id } });
      const deleted = await tx.role.deleteMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion } });
      if (!deleted.count) throw new ConflictException('Role changed; reload before deleting');
      await this.audit(tx, actor, 'role.delete', id, { code: role.code, name: role.name, version: role.version });
      return { roleId: id, deleted: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async directRoles(tenantId: string, userId: string) {
    const user = await this.prisma.user.findFirst({ where: { tenantId, id: userId }, select: { id: true, accessVersion: true, roleAssignments: { select: { roleId: true } } } });
    if (!user) throw new NotFoundException('User not found');
    return { userId, version: user.accessVersion, roleIds: user.roleAssignments.map(item => item.roleId) };
  }
  async assign(actor: ActorContext, userId: string, input: AssignRolesDto) {
    return this.prisma.$transaction(async tx => {
      const user = await tx.user.findFirst({ where: { id: userId, tenantId: actor.tenantId }, select: { id: true, accessVersion: true } });
      if (!user) throw new NotFoundException('User not found');
      if (input.expectedVersion !== undefined && input.expectedVersion !== user.accessVersion) throw new ConflictException('Account grants changed; reload before saving');
      const roles = await tx.role.count({ where: { id: { in: input.roleIds }, tenantId: actor.tenantId, active: true } });
      if (roles !== input.roleIds.length) throw new BadRequestException('Role assignment contains an unknown or inactive role');
      const adminRole = { active: true, dataScope: DataScope.TENANT, permissions: { some: { permissionCode: 'rbac.users.assign_roles' } } };
      const currentAdmin = await tx.userRole.count({ where: { tenantId: actor.tenantId, userId, role: adminRole } });
      if (currentAdmin && !await tx.role.count({ where: { tenantId: actor.tenantId, id: { in: input.roleIds }, ...adminRole } })) {
        await this.requireOtherAdministrator(tx, actor.tenantId, { userId });
      }
      const claimed = await tx.user.updateMany({ where: { id: userId, tenantId: actor.tenantId, accessVersion: user.accessVersion }, data: { accessVersion: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Account grants changed; reload before saving');
      const before = await tx.userRole.findMany({ where: { tenantId: actor.tenantId, userId }, select: { roleId: true } });
      await tx.userRole.deleteMany({ where: { tenantId: actor.tenantId, userId } });
      if (input.roleIds.length) await tx.userRole.createMany({ data: input.roleIds.map(roleId => ({ tenantId: actor.tenantId, userId, roleId })) });
      await this.audit(tx, actor, 'user.roles.assign', userId, { before: before.map(item => item.roleId), after: input.roleIds, version: user.accessVersion + 1 });
      return { userId, roleIds: input.roleIds, version: user.accessVersion + 1 };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  private audit(tx: Prisma.TransactionClient, actor: ActorContext, action: string, id: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: action.startsWith('user.') ? 'user' : 'role', resourceId: id, summary: JSON.stringify(summary) } });
  }
}
