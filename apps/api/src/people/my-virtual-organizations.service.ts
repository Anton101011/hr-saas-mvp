import { Injectable } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import type { MyVirtualOrganizationsView } from '@northstar/contracts';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { effectiveAt } from '../platform/effective-period';
import { projectAllocationSummary } from '../platform/project-allocation-policy';

@Injectable()
export class MyVirtualOrganizationsService {
  constructor(private readonly prisma: PrismaService) {}
  async self(actor: ActorContext): Promise<MyVirtualOrganizationsView> {
    const at = new Date();
    const base = { evaluatedAt: at.toISOString(), catalogMetadataScope: 'CURRENT_CATALOG' as const, linked: !!actor.employeeId };
    const employeeId = actor.employeeId;
    if (!employeeId) return { ...base, items: [] };
    return this.prisma.$transaction(async tx => {
      const rows = await tx.virtualOrgMembership.findMany({
        where: { tenantId: actor.tenantId, employeeId, cancelledAt: null, ...effectiveAt(at), virtualOrg: { tenantId: actor.tenantId, active: true } },
        select: { id: true, memberRole: true, validFrom: true, validTo: true, plannedFte: true, virtualOrg: { select: { id: true, code: true, name: true, type: true } } },
        orderBy: [{ validFrom: 'desc' }, { id: 'asc' }],
      });
      const allocation = await projectAllocationSummary(tx, actor.tenantId, employeeId, at);
      return { ...base, allocation, items: rows.map(row => ({
        id: row.id, memberRole: row.memberRole, validFrom: row.validFrom.toISOString(), validTo: row.validTo?.toISOString() ?? null,
        plannedFte: row.plannedFte === null ? null : Number(row.plannedFte),
        organization: { id: row.virtualOrg.id, code: row.virtualOrg.code, name: row.virtualOrg.name, type: row.virtualOrg.type },
      })) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
