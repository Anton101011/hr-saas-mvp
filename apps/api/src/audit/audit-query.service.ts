import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { isUUID } from 'class-validator';
import { ActorContext } from '../auth/auth.types';
import { parseTimestamp } from '../attendance/attendance-time';
import { rolesForPermission } from '../platform/authorization-policy';
import { PrismaService } from '../prisma.service';
import { AuditQueryDto } from './audit-query.dto';
const select = { id: true, actor: { select: { id: true, displayName: true } }, action: true, resourceType: true, resourceId: true, createdAt: true } as const;
@Injectable()
export class AuditQueryService {
  constructor(private readonly prisma: PrismaService) {}
  async list(actor: ActorContext, query: AuditQueryDto = {}) {
    if (!rolesForPermission(actor.roles, 'audit.read').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide audit.read is required');
    const integer = (value: string | undefined, fallback: number) => value === undefined ? fallback : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
    const page = integer(query.page, 1), pageSize = integer(query.pageSize, 20), skip = (page - 1) * pageSize;
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || !Number.isSafeInteger(skip) || skip > 2147483647) throw new BadRequestException('Invalid pagination');
    for (const value of [query.actorUserId, query.resourceId]) if (value !== undefined && !isUUID(value, '4')) throw new BadRequestException('Audit identifiers must be UUIDv4');
    for (const value of [query.action, query.resourceType]) if (value !== undefined && (typeof value !== 'string' || value.length > 100)) throw new BadRequestException('Audit filters must be strings of at most 100 characters');
    const from = query.from === undefined ? undefined : parseTimestamp(query.from), to = query.to === undefined ? undefined : parseTimestamp(query.to);
    if (from && to && from >= to) throw new BadRequestException('Audit range must have from before to');
    const where: Prisma.AuditLogWhereInput = { tenantId: actor.tenantId,
      ...(query.actorUserId !== undefined ? { actorUserId: query.actorUserId } : {}),
      ...(query.resourceType !== undefined ? { resourceType: query.resourceType } : {}),
      ...(query.resourceId !== undefined ? { resourceId: query.resourceId } : {}),
      ...(query.action !== undefined ? { action: query.action } : {}),
      ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {}),
    };
    return this.prisma.$transaction(async tx => {
      const [rows, total] = await Promise.all([
        tx.auditLog.findMany({ where, select, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }),
        tx.auditLog.count({ where }),
      ]);
      return { items: rows.map(row => ({ id: row.id, actor: { id: row.actor.id, displayName: row.actor.displayName }, action: row.action, resourceType: row.resourceType, resourceId: row.resourceId, createdAt: row.createdAt.toISOString() })), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
