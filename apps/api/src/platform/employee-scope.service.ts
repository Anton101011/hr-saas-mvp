import { effectiveAt } from './position-ledger.service';
import { Injectable } from '@nestjs/common';
import { DataScope, Prisma } from '@northstar/database';
import { PrismaService } from '../prisma.service';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from './authorization-policy';

const maxInlineEmployees = 2_000;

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
    if (selectedRoots.length) clauses.push(await this.primaryHolders(db, actor.tenantId, [...new Set(selectedRoots)]));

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
      clauses.push(await this.primaryHolders(db, actor.tenantId, [...visible]));
    }

    return { tenantId: actor.tenantId, OR: clauses };
  }

  /** Small scopes become a plain id list (indexable inside OR); large ones stay relational to respect the bind-parameter limit. */
  private async primaryHolders(db: Prisma.TransactionClient | PrismaService, tenantId: string, orgUnitIds: string[]): Promise<Prisma.EmployeeWhereInput> {
    const at = new Date();
    const positions = await db.positionVersion.findMany({ where: { tenantId, orgUnitId: { in: orgUnitIds }, active: true, ...effectiveAt(at) }, select: { positionId: true } });
    const primary = { kind: 'PRIMARY' as const, cancelledAt: null, ...effectiveAt(at), positionId: { in: positions.map(position => position.positionId) } };
    const holders = await db.employmentAssignment.findMany({ where: { tenantId, ...primary }, select: { employeeId: true }, take: maxInlineEmployees + 1 });
    return holders.length > maxInlineEmployees ? { assignments: { some: primary } } : { id: { in: holders.map(holder => holder.employeeId) } };
  }
}
