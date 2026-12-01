import { effectiveAt } from './position-ledger.service';
import { Injectable } from '@nestjs/common';
import { DataScope, Prisma } from '@northstar/database';
import { PrismaService } from '../prisma.service';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from './authorization-policy';

@Injectable()
export class EmployeeScopeService {
  constructor(private readonly prisma: PrismaService) {}

  async where(actor: ActorContext, permission: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<Prisma.EmployeeWhereInput> {
    const roles = rolesForPermission(actor.roles, permission);
    if (roles.some(({ dataScope }) => dataScope === DataScope.TENANT)) {
      return { tenantId: actor.tenantId };
    }

    const clauses: Prisma.EmployeeWhereInput[] = [];
    if (roles.some(({ dataScope }) => dataScope === DataScope.SELF) && actor.employeeId) {
      clauses.push({ id: actor.employeeId });
    }

    const selectedRoots = roles
      .filter(({ dataScope }) => dataScope === DataScope.SELECTED_ORGS)
      .flatMap(({ orgUnitIds }) => orgUnitIds);
    if (selectedRoots.length) clauses.push({ assignments: { some: { kind: 'PRIMARY', cancelledAt: null, ...effectiveAt(new Date()), position: { versions: { some: { orgUnitId: { in: [...new Set(selectedRoots)] }, active: true, ...effectiveAt(new Date()) } } } } } });

    const subtreeRoots = [...new Set(roles
      .filter(({ dataScope }) => dataScope === DataScope.ORG_SUBTREE)
      .flatMap(({ orgUnitIds }) => orgUnitIds))];
    if (subtreeRoots.length) {
      const units = await db.orgUnitVersion.findMany({ where: { tenantId: actor.tenantId, recordedTo: null, active: true, ...effectiveAt(new Date()) }, select: { orgUnitId: true, parentOrgUnitId: true } }).then(rows => rows.map(row => ({ id: row.orgUnitId, parentId: row.parentOrgUnitId })));
      const children = new Map<string, string[]>();
      for (const unit of units) {
        if (unit.parentId) children.set(unit.parentId, [...(children.get(unit.parentId) ?? []), unit.id]);
      }
      const visible = new Set<string>();
      const pending = [...subtreeRoots];
      while (pending.length) {
        const id = pending.pop()!;
        if (visible.has(id)) continue;
        visible.add(id);
        pending.push(...(children.get(id) ?? []));
      }
      clauses.push({ assignments: { some: { kind: 'PRIMARY', cancelledAt: null, ...effectiveAt(new Date()), position: { versions: { some: { orgUnitId: { in: [...visible] }, active: true, ...effectiveAt(new Date()) } } } } } });
    }

    return { tenantId: actor.tenantId, OR: clauses };
  }
}
