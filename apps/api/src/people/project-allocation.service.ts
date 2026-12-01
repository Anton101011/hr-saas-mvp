import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { parseSnapshotTime } from '../platform/position-ledger.service';
import { assertProjectAllocationCapacity } from '../platform/project-allocation-policy';
import { ProjectAllocationDto } from './project-allocation.dto';

@Injectable()
export class ProjectAllocationService {
  constructor(private readonly prisma: PrismaService) {}

  async update(actor: ActorContext, membershipId: string, input: ProjectAllocationDto) {
    if (!actor.roles.some(role => role.dataScope === 'TENANT' && role.permissionCodes.includes('organization.update'))) {
      throw new ForbiddenException('Tenant-wide organization.update is required');
    }
    return this.prisma.$transaction(async tx => {
      const now = new Date();
      const source = await tx.virtualOrgMembership.findFirst({
        where: { tenantId: actor.tenantId, id: membershipId },
        include: { virtualOrg: { select: { type: true, active: true } }, employee: { select: { status: true } } },
      });
      if (!source) throw new NotFoundException('Membership not found');
      if (source.version !== input.expectedVersion) throw new ConflictException('Membership changed; refresh and retry');
      if (source.cancelledAt || (source.validTo && source.validTo <= now)) throw new ConflictException('Membership has ended');
      if (!source.virtualOrg.active || ['SEPARATED', 'CANCELLED'].includes(source.employee.status)) {
        throw new ConflictException('Active project and available employment are required');
      }
      if (source.virtualOrg.type !== 'PROJECT') throw new BadRequestException('Planned FTE is supported only for projects');
      const at = input.effectiveAt ? parseSnapshotTime(input.effectiveAt) : new Date(Math.max(now.getTime(), source.validFrom.getTime()));
      if (at < now || at < source.validFrom || (source.validTo && at >= source.validTo)) {
        throw new BadRequestException('Effective time must be current/future and within the membership period');
      }
      const sameStart = at.getTime() === source.validFrom.getTime();
      const claimed = await tx.virtualOrgMembership.updateMany({
        where: { tenantId: actor.tenantId, id: source.id, version: input.expectedVersion, cancelledAt: null },
        data: { version: { increment: 1 }, ...(sameStart ? { plannedFte: input.plannedFte, reason: input.reason.trim() } : { validTo: at }) },
      });
      if (!claimed.count) throw new ConflictException('Membership changed; refresh and retry');
      const updated = sameStart
        ? await tx.virtualOrgMembership.findUniqueOrThrow({ where: { id: source.id } })
        : await tx.virtualOrgMembership.create({ data: {
          tenantId: actor.tenantId, virtualOrgId: source.virtualOrgId, employeeId: source.employeeId,
          seriesId: source.seriesId ?? source.id, memberRole: source.memberRole, validFrom: at, validTo: source.validTo,
          plannedFte: input.plannedFte, reason: input.reason.trim(),
        } });
      await assertProjectAllocationCapacity(tx, actor.tenantId, source.employeeId, at, source.validTo);
      await tx.auditLog.create({ data: {
        tenantId: actor.tenantId, actorUserId: actor.userId, action: 'virtual-organization.allocation.change',
        resourceType: 'virtual_membership', resourceId: updated.id,
        summary: JSON.stringify({ sourceId: source.id, sourceVersion: source.version, beforeFte: source.plannedFte, afterFte: input.plannedFte, effectiveAt: at, reason: input.reason.trim(), membershipId: updated.id }),
      } });
      return { ...updated, plannedFte: updated.plannedFte === null ? null : Number(updated.plannedFte) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
