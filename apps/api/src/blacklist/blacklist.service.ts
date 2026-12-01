import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { blacklistEffective, normalizeEmail, normalizePhone, parseBlacklistExpiry } from '../platform/blacklist-policy';
import { PrismaService } from '../prisma.service';
import { BlacklistQuery, CreateBlacklistInput, RevokeBlacklistInput } from './blacklist.dto';
const select = { id: true, fullName: true, phone: true, email: true, subjectType: true, reason: true, status: true, expiresOn: true, createdAt: true, revokedAt: true, version: true } as const;
type Row = Prisma.BlacklistEntryGetPayload<{ select: typeof select }>;
const view = (row: Row, zone: string, at: Date) => ({ id: row.id, fullName: row.fullName, phone: row.phone, email: row.email, subjectType: row.subjectType, reason: row.reason, status: row.status, expiresOn: row.expiresOn?.toISOString().slice(0, 10) ?? null, createdAt: row.createdAt.toISOString(), revokedAt: row.revokedAt?.toISOString() ?? null, version: row.version, effective: blacklistEffective(row, zone, at) });
@Injectable()
export class BlacklistService {
  constructor(private readonly prisma: PrismaService) {}
  private authorize(actor: ActorContext, permission: string) {
    if (!rolesForPermission(actor.roles, permission).some(role => role.dataScope === 'TENANT')) throw new ForbiddenException(`Tenant-wide ${permission} is required`);
  }
  private async zone(tx: Prisma.TransactionClient, tenantId: string) {
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { businessTimeZone: true } });
    if (!tenant) throw new NotFoundException('Tenant not found');return tenant.businessTimeZone;
  }
  async list(actor: ActorContext, query: BlacklistQuery = {}) {
    this.authorize(actor, 'blacklist.read');
    const integer = (value: string | undefined, fallback: number) => value === undefined ? fallback : /^\d+$/.test(value) ? Number(value) : NaN;
    const page = integer(query.page, 1), pageSize = integer(query.pageSize, 20), skip = (page - 1) * pageSize;
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || !Number.isSafeInteger(skip) || skip > 2147483647) throw new BadRequestException('Invalid pagination');
    if (query.status !== undefined && !['ACTIVE', 'REVOKED'].includes(query.status)) throw new BadRequestException('Invalid blacklist status');
    const search = query.search?.trim();
    if (search && search.length > 100) throw new BadRequestException('Search is too long');
    const phoneSearch = search?.replace(/[\s().-]/g, '');
    const where: Prisma.BlacklistEntryWhereInput = { tenantId: actor.tenantId, ...(query.status ? { status: query.status } : {}), ...(search ? { OR: [
      { fullName: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } },
      ...(/^\+?\d+$/.test(phoneSearch ?? '') ? [{ phone: { contains: phoneSearch } }] : []),
    ] } : {}) };
    return this.prisma.$transaction(async tx => {
      const zone = await this.zone(tx, actor.tenantId), at = new Date();
      const [items, total] = await Promise.all([tx.blacklistEntry.findMany({ where, select, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }), tx.blacklistEntry.count({ where })]);
      return { items: items.map(row => view(row, zone, at)), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async create(actor: ActorContext, input: CreateBlacklistInput) {
    this.authorize(actor, 'blacklist.manage');
    const email = normalizeEmail(input.email), phone = normalizePhone(input.phone), fullName = input.fullName.trim(), reason = input.reason.trim();
    if (!email && !phone) throw new BadRequestException('At least one valid email or phone is required');
    if (!fullName || fullName.length > 120 || !reason || reason.length > 1000 || !['CANDIDATE', 'FORMER_EMPLOYEE', 'OTHER'].includes(input.subjectType)) throw new BadRequestException('Invalid blacklist details');
    const expiresOn = parseBlacklistExpiry(input.expiresOn);
    return this.prisma.$transaction(async tx => {
      const zone = await this.zone(tx, actor.tenantId);
      const row = await tx.blacklistEntry.create({ data: { tenantId: actor.tenantId, createdById: actor.userId, fullName, email, phone, subjectType: input.subjectType, reason, expiresOn }, select });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'blacklist.create', resourceType: 'blacklist_entry', resourceId: row.id, summary: 'Created explicit contact blacklist entry' } });
      return view(row, zone, new Date());
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async revoke(actor: ActorContext, id: string, input: RevokeBlacklistInput) {
    this.authorize(actor, 'blacklist.manage');
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw new BadRequestException('Invalid expected version');
    return this.prisma.$transaction(async tx => {
      const claimed = await tx.blacklistEntry.updateMany({ where: { id, tenantId: actor.tenantId, status: 'ACTIVE', version: input.expectedVersion }, data: { status: 'REVOKED', revokedAt: new Date(), version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Blacklist entry changed or is unavailable; refresh and retry');
      const row = await tx.blacklistEntry.findFirstOrThrow({ where: { id, tenantId: actor.tenantId }, select });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'blacklist.revoke', resourceType: 'blacklist_entry', resourceId: id, summary: 'Revoked explicit contact blacklist entry' } });
      return view(row, await this.zone(tx, actor.tenantId), new Date());
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
